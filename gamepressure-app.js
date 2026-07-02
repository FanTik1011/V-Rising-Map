const DATA_URL = "data/gamepressure-vrising.json";
const TILE_SIZE = 256;

const state = {
  data: null,
  map: null,
  imageZoom: 0,
  bounds: null,
  markerLayer: null,
  labelLayer: null,
  activeIcons: new Set(),
  search: "",
};

const els = {
  body: document.body,
  groups: document.getElementById("groups"),
  regions: document.getElementById("regions"),
  visibleCount: document.getElementById("visibleCount"),
  activeSummary: document.getElementById("activeSummary"),
  searchInput: document.getElementById("searchInput"),
  clearSearch: document.getElementById("clearSearch"),
  showAll: document.getElementById("showAll"),
  hideAll: document.getElementById("hideAll"),
  clearRegion: document.getElementById("clearRegion"),
  collapseSidebar: document.getElementById("collapseSidebar"),
  mobileMenu: document.getElementById("mobileMenu"),
};

async function boot() {
  const response = await fetch(DATA_URL);
  if (!response.ok) throw new Error(`Unable to load ${DATA_URL}`);
  state.data = await response.json();
  state.data.iconsById = Object.fromEntries(state.data.icons.map((icon) => [icon.id, icon]));
  state.imageZoom = Math.ceil(Math.log(Math.max(state.data.map.width, state.data.map.height) / TILE_SIZE) / Math.log(2));
  state.activeIcons = new Set(state.data.icons.filter((icon) => icon.defaultVisible).map((icon) => icon.id));

  initMap();
  window.__vrisingMap = state.map;
  renderRegionLabels();
  renderRegions();
  renderGroups();
  bindControls();
  renderMarkers();
}

function initMap() {
  const { map } = state.data;

  state.map = L.map("map", {
    crs: L.CRS.Simple,
    zoom: map.zoomMin,
    minZoom: map.zoomMin,
    maxZoom: map.zoomMax,
    zoomSnap: 0.1,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 95,
    fadeAnimation: false,
    markerZoomAnimation: false,
    zoomAnimation: false,
    preferCanvas: true,
    zoomControl: false,
    attributionControl: false,
    maxBoundsViscosity: 1,
  });

  const southWest = unproject([0, map.height]);
  const northEast = unproject([map.width, 0]);
  state.bounds = L.latLngBounds(southWest, northEast);
  state.map.setMaxBounds(state.bounds.pad(0.2));

  L.control.zoom({ position: "bottomright" }).addTo(state.map);
  L.tileLayer(map.tileUrl, {
    minZoom: map.zoomMin,
    maxZoom: map.zoomMax,
    tileSize: TILE_SIZE,
    noWrap: true,
    bounds: state.bounds,
    attribution: `${escapeHtml(map.name)} by <a href="https://www.gamepressure.com/">gamepressure.com</a>`,
  }).addTo(state.map);

  state.map.fitBounds([
    unproject([0, Math.min(map.height / 4, map.width)]),
    unproject([map.width, 0]),
  ]);
  state.map.setView(unproject([Math.floor(map.width / 2), Math.floor(map.height / 2)]));

  state.markerLayer = new GamePressureMarkerLayer({
    data: state.data,
    popupHtml,
    projectPoint,
  }).addTo(state.map);
}

class GamePressureMarkerLayer extends L.Layer {
  constructor(options) {
    super();
    this.options = options;
    this.markers = [];
    this.hitboxes = [];
    this.iconCache = {};
    this.redrawFrame = null;
    this.padding = 350;
  }

  onAdd(map) {
    this.map = map;
    this.canvas = L.DomUtil.create("canvas", "leaflet-layer sprite-marker-layer");
    this.context = this.canvas.getContext("2d");
    map.getPanes().overlayPane.appendChild(this.canvas);
    map.on("moveend zoomend resize viewreset", this.scheduleRedraw, this);
    map.on("click", this.onClick, this);
    map.on("mousemove", this.onMouseMove, this);
    this.loadIcons();
    this.scheduleRedraw();
  }

  onRemove(map) {
    map.off("moveend zoomend resize viewreset", this.scheduleRedraw, this);
    map.off("click", this.onClick, this);
    map.off("mousemove", this.onMouseMove, this);
    if (this.redrawFrame) cancelAnimationFrame(this.redrawFrame);
    this.clearTooltip();
    this.canvas.remove();
  }

  setMarkers(markers) {
    this.markers = markers;
    this.scheduleRedraw();
  }

  loadIcons() {
    this.options.data.icons.forEach((icon) => {
      const image = new Image();
      image.onload = () => {
        this.iconCache[icon.id] = image;
        this.scheduleRedraw();
      };
      image.src = icon.localUrl;
    });
  }

  scheduleRedraw() {
    if (this.redrawFrame) return;
    this.redrawFrame = requestAnimationFrame(() => {
      this.redrawFrame = null;
      this.redraw();
    });
  }

  redraw() {
    if (!this.map || !this.context) return;
    const size = this.map.getSize();
    const ratio = window.devicePixelRatio || 1;
    const padding = Math.max(this.padding, Math.ceil(Math.max(size.x, size.y) * 0.25));
    const topLeft = this.map.containerPointToLayerPoint([0, 0]);
    const origin = topLeft.subtract([padding, padding]);
    const canvasWidth = size.x + padding * 2;
    const canvasHeight = size.y + padding * 2;

    this.canvas.width = canvasWidth * ratio;
    this.canvas.height = canvasHeight * ratio;
    this.canvas.style.width = `${canvasWidth}px`;
    this.canvas.style.height = `${canvasHeight}px`;
    L.DomUtil.setPosition(this.canvas, origin);

    const ctx = this.context;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    this.hitboxes = [];

    const pixelBounds = this.expandedPixelBounds();
    const zoom = this.map.getZoom();
    const markerScale = zoom < 3 ? 0.82 : zoom < 4 ? 0.92 : 1;

    for (const marker of this.markers) {
      if (!pixelBounds.contains(L.point(marker.x, marker.y))) continue;
      const icon = this.options.data.iconsById[marker.icon];
      if (!icon) continue;

      const image = this.iconCache[marker.icon];
      const layerPoint = projectPoint(marker.x, marker.y);
      const point = layerPoint.subtract(origin);
      const width = Math.round(icon.width * markerScale);
      const height = Math.round(icon.height * markerScale);
      const x = Math.round(point.x - width / 2);
      const y = Math.round(point.y - height / 2);

      if (image) {
        ctx.drawImage(image, x, y, width, height);
      } else {
        ctx.beginPath();
        ctx.arc(point.x, point.y, width / 2, 0, Math.PI * 2);
        ctx.fillStyle = "#b73535";
        ctx.fill();
      }

      this.hitboxes.push({
        x: layerPoint.x - width / 2,
        y: layerPoint.y - height / 2,
        width,
        height,
        marker,
      });
    }
  }

  expandedPixelBounds() {
    const bounds = this.map.getBounds().pad(0.25);
    const nw = projectLatLng(bounds.getNorthWest());
    const se = projectLatLng(bounds.getSouthEast());
    return L.bounds(
      [Math.min(nw.x, se.x), Math.min(nw.y, se.y)],
      [Math.max(nw.x, se.x), Math.max(nw.y, se.y)],
    );
  }

  onClick(event) {
    const point = this.map.mouseEventToLayerPoint(event.originalEvent);
    const hit = findHitbox(this.hitboxes, point);
    if (!hit) return;
    const marker = hit.marker;
    const icon = this.options.data.iconsById[marker.icon];
    L.popup({ closeButton: true, autoPanPadding: [24, 24] })
      .setLatLng(unproject([marker.x, marker.y]))
      .setContent(this.options.popupHtml(marker, icon))
      .openOn(this.map);
  }

  onMouseMove(event) {
    const point = this.map.mouseEventToLayerPoint(event.originalEvent);
    const hit = findHitbox(this.hitboxes, point);
    this.map.getContainer().style.cursor = hit ? "pointer" : "";

    if (!hit) {
      this.clearTooltip();
      return;
    }

    if (this.hoveredMarkerId === hit.marker.id) return;
    this.clearTooltip();
    this.hoveredMarkerId = hit.marker.id;
    this.tooltip = L.tooltip({
      className: "marker-hover-tooltip",
      direction: "right",
      offset: [16, 0],
      opacity: 1,
    })
      .setLatLng(unproject([hit.marker.x, hit.marker.y]))
      .setContent(`<b>${escapeHtml(hit.marker.name || "Location")}</b>`)
      .addTo(this.map);
  }

  clearTooltip() {
    this.hoveredMarkerId = null;
    if (this.tooltip) {
      this.tooltip.remove();
      this.tooltip = null;
    }
  }
}

function renderRegions() {
  const fragment = document.createDocumentFragment();
  state.data.labels.forEach((label) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "region-button";
    button.textContent = label.name;
    button.addEventListener("click", () => {
      state.map.setView(unproject([label.x, label.y]), Math.min(4.2, state.data.map.zoomMax));
    });
    fragment.append(button);
  });
  els.regions.replaceChildren(fragment);
}

function renderGroups() {
  const details = document.createElement("details");
  details.className = "group";
  details.open = true;
  details.innerHTML = `
    <summary>
      <span class="group-dot" style="background:#b73535"></span>
      <span class="group-title">V Rising 1.0</span>
    </summary>
  `;

  const list = document.createElement("div");
  list.className = "category-list";
  state.data.icons.forEach((icon) => list.append(createCategoryRow(icon)));
  details.append(list);
  els.groups.replaceChildren(details);
}

function createCategoryRow(icon) {
  const label = document.createElement("label");
  label.className = "category-row";
  label.dataset.iconId = icon.id;
  label.innerHTML = `
    <input type="checkbox" checked>
    <img class="category-svg-icon" src="${icon.localUrl}" width="24" height="24" alt="">
    <span class="category-title">${escapeHtml(icon.name)}</span>
    <span class="category-count">${icon.count}</span>
  `;
  label.querySelector("input").addEventListener("change", (event) => {
    if (event.target.checked) {
      state.activeIcons.add(icon.id);
    } else {
      state.activeIcons.delete(icon.id);
    }
    renderMarkers();
  });
  return label;
}

function bindControls() {
  els.searchInput.addEventListener("input", (event) => {
    state.search = event.target.value.trim().toLowerCase();
    renderMarkers();
  });
  els.clearSearch.addEventListener("click", () => {
    els.searchInput.value = "";
    state.search = "";
    renderMarkers();
  });
  els.showAll.addEventListener("click", () => setAllCategories(true));
  els.hideAll.addEventListener("click", () => setAllCategories(false));
  els.clearRegion.addEventListener("click", () => {
    state.map.fitBounds(state.bounds);
  });
  els.collapseSidebar.addEventListener("click", toggleSidebar);
  els.mobileMenu.addEventListener("click", toggleSidebar);
  state.map.on("zoomend", updateRegionLabelZoom);
}

function setAllCategories(visible) {
  state.activeIcons = new Set(visible ? state.data.icons.map((icon) => icon.id) : []);
  document.querySelectorAll(".category-row input").forEach((input) => {
    input.checked = visible;
  });
  renderMarkers();
}

function renderMarkers() {
  const visibleMarkers = filteredMarkers();
  state.markerLayer.setMarkers(visibleMarkers);
  updateSummary(visibleMarkers.length);
}

function filteredMarkers() {
  return state.data.markers.filter((marker) => {
    if (!state.activeIcons.has(marker.icon)) return false;
    if (!state.search) return true;
    return marker.name.toLowerCase().includes(state.search);
  });
}

function popupHtml(marker, icon) {
  return `
    <div class="popup-title">${escapeHtml(marker.name || "Untitled")}</div>
    <div class="popup-meta">
      ${icon ? `<span class="pill">${escapeHtml(icon.name)}</span>` : ""}
      <span class="pill">GamePressure</span>
    </div>
  `;
}

function renderRegionLabels() {
  state.labelLayer = L.layerGroup().addTo(state.map);
  state.data.labels.forEach((label) => {
    L.marker(unproject([label.x, label.y]), {
      interactive: false,
      icon: L.divIcon({
        className: "region-map-label",
        html: escapeHtml(label.name),
      }),
    }).addTo(state.labelLayer);
  });
  updateRegionLabelZoom();
}

function updateRegionLabelZoom() {
  const zoom = state.map.getZoom();
  const size = zoom < 3 ? 15 : zoom < 4 ? 18 : zoom < 5 ? 22 : 26;
  const opacity = zoom < 2.4 ? 0 : zoom < 3 ? 0.75 : 0.95;
  document.querySelectorAll(".region-map-label").forEach((label) => {
    label.style.fontSize = `${size}px`;
    label.style.opacity = opacity;
  });
}

function updateSummary(count) {
  const total = state.data.markers.length;
  els.visibleCount.textContent = `${count}/${total}`;
  els.activeSummary.textContent = `GamePressure defaults · ${count} locations visible`;
}

function toggleSidebar() {
  if (window.matchMedia("(max-width: 860px)").matches) {
    els.body.classList.toggle("sidebar-open");
  } else {
    els.body.classList.toggle("sidebar-collapsed");
    setTimeout(() => state.map.invalidateSize(), 210);
  }
}

function unproject(point) {
  return state.map.unproject(point, state.imageZoom);
}

function projectLatLng(latLng) {
  return state.map.project(latLng, state.imageZoom);
}

function projectPoint(x, y) {
  return state.map.latLngToLayerPoint(unproject([x, y]));
}

function findHitbox(hitboxes, point) {
  for (let i = hitboxes.length - 1; i >= 0; i -= 1) {
    const hitbox = hitboxes[i];
    if (
      point.x >= hitbox.x &&
      point.x <= hitbox.x + hitbox.width &&
      point.y >= hitbox.y &&
      point.y <= hitbox.y + hitbox.height
    ) {
      return hitbox;
    }
  }
  return null;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

boot().catch((error) => {
  console.error(error);
  els.activeSummary.textContent = "Map failed to load";
});
