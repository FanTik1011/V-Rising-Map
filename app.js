const DATA_URL = "data/mapgenie-vardoran.json";
const TILE_HOST = "https://tiles.mapgenie.io/games/";
const CATEGORY_FALLBACK_COLORS = ["#b73535", "#4b9b9a", "#c8a854", "#6f9e5f", "#8b78c6", "#d67645"];
const DEFAULT_CATEGORY_IDS = new Set([
  6048, // Area
  6117, // Castle Plot
  6049, // Cave
  6057, // Stronghold
  6047, // Waygate
  6060, // Chest
  6110, // Gold Chest
  6115, // Horse
  6064, // Elite Enemy
  6065, // Boss
  6066, // V Blood
  6114, // Merchant
  6111, // Other
]);

const state = {
  data: null,
  map: null,
  spriteLayer: null,
  labelLayer: null,
  activeCategories: new Set(),
  activeRegionKey: null,
  regionOptions: [],
  search: "",
  markers: [],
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
  state.data.categoriesById = Object.fromEntries(state.data.categories.map((category) => [category.id, category]));
  state.data.groupsById = Object.fromEntries(state.data.groups.map((group) => [group.id, group]));
  state.data.regionsById = Object.fromEntries(state.data.regions.map((region) => [region.id, region]));
  state.regionOptions = buildRegionOptions(state.data.regions);
  state.activeCategories = new Set(
    state.data.categories
      .filter((category) => DEFAULT_CATEGORY_IDS.has(category.id))
      .map((category) => category.id),
  );

  initMap();
  renderRegionLabels();
  renderRegions();
  renderGroups();
  bindControls();
  renderMarkers();
}

function initMap() {
  const config = state.data.mapConfig;
  const tileSet = config.tile_sets[0];
  const tileUrl = `${TILE_HOST}${tileSet.pattern}`;

  state.map = L.map("map", {
    center: [Number(config.start_lat), Number(config.start_lng)],
    zoom: config.initial_zoom - 1,
    minZoom: tileSet.min_zoom - 1,
    maxZoom: tileSet.max_zoom - 1,
    fadeAnimation: true,
    markerZoomAnimation: false,
    preferCanvas: true,
    zoomControl: false,
    zoomAnimation: false,
    zoomSnap: 0.5,
    wheelDebounceTime: 24,
    wheelPxPerZoomLevel: 110,
    attributionControl: false,
    worldCopyJump: false,
  });

  L.control.zoom({ position: "bottomright" }).addTo(state.map);
  L.tileLayer(tileUrl, {
    minZoom: tileSet.min_zoom - 1,
    maxZoom: tileSet.max_zoom - 1,
    tileSize: 256,
    noWrap: true,
    bounds: [[0, -1.4], [1.4, 0]],
  }).addTo(state.map);

  state.spriteLayer = new SpriteMarkerLayer({
    data: state.data,
    popupHtml,
  }).addTo(state.map);
}

class SpriteMarkerLayer extends L.Layer {
  constructor(options) {
    super();
    this.options = options;
    this.locations = [];
    this.hitboxes = [];
    this.iconCache = {};
    this.markerScale = 0.9;
    this.padding = 700;
    this.redrawFrame = null;
    this.image = new Image();
    this.image.onload = () => {
      this.buildIconCache();
      this.scheduleRedraw();
    };
    this.image.src = options.data.markerSprite.localUrl;
  }

  onAdd(map) {
    this.map = map;
    this.canvas = L.DomUtil.create("canvas", "leaflet-layer sprite-marker-layer");
    this.context = this.canvas.getContext("2d");
    map.getPanes().overlayPane.appendChild(this.canvas);
    map.on("moveend zoomend resize viewreset", this.scheduleRedraw, this);
    map.on("click", this.onClick, this);
    map.on("mousemove", this.onMouseMove, this);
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

  setLocations(locations) {
    this.locations = locations;
    this.scheduleRedraw();
  }

  buildIconCache() {
    const positions = this.options.data.markerSprite.positions || {};
    this.iconCache = {};

    Object.entries(positions).forEach(([categoryId, sprite]) => {
      const ratio = sprite.pixelRatio || 2;
      const width = Math.round((sprite.width / ratio) * this.markerScale);
      const height = Math.round((sprite.height / ratio) * this.markerScale);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(
        this.image,
        sprite.x,
        sprite.y,
        sprite.width,
        sprite.height,
        0,
        0,
        width,
        height,
      );
      this.iconCache[categoryId] = { canvas, width, height };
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
    const padding = Math.max(this.padding, Math.ceil(Math.max(size.x, size.y) * 0.35));
    const topLeft = this.map.containerPointToLayerPoint([0, 0]);
    const origin = topLeft.subtract([padding, padding]);
    const canvasWidth = size.x + padding * 2;
    const canvasHeight = size.y + padding * 2;

    const pixelWidth = Math.round(canvasWidth * ratio);
    const pixelHeight = Math.round(canvasHeight * ratio);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
      this.canvas.style.width = `${canvasWidth}px`;
      this.canvas.style.height = `${canvasHeight}px`;
    }
    L.DomUtil.setPosition(this.canvas, origin);

    const ctx = this.context;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    this.hitboxes = [];

    const bounds = this.map.getBounds().pad(0.5);
    const categories = this.options.data.categoriesById;

    for (const location of this.locations) {
      const lat = Number(location.latitude);
      const lng = Number(location.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (!bounds.contains([lat, lng])) continue;

      const layerPoint = this.map.latLngToLayerPoint([lat, lng]);
      const point = layerPoint.subtract(origin);
      const category = categories[location.category_id];
      const icon = this.iconCache[String(location.category_id)];

      if (icon) {
        const { canvas, width, height } = icon;
        const x = Math.round(point.x - width / 2);
        const y = Math.round(point.y - height);
        ctx.drawImage(canvas, x, y);
        this.hitboxes.push({
          x: layerPoint.x - width / 2,
          y: layerPoint.y - height,
          width,
          height,
          location,
        });
      } else {
        const color = categoryColor(category, "#b73535");
        ctx.beginPath();
        ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();
        this.hitboxes.push({ x: layerPoint.x - 6, y: layerPoint.y - 6, width: 12, height: 12, location });
      }
    }
  }

  onClick(event) {
    const point = this.map.mouseEventToLayerPoint(event.originalEvent);
    const hit = findHitbox(this.hitboxes, point);
    if (!hit) return;
    const location = hit.location;
    const lat = Number(location.latitude);
    const lng = Number(location.longitude);
    const category = this.options.data.categoriesById[location.category_id];
    const group = category ? this.options.data.groupsById[category.group_id] : null;
    L.popup({
      closeButton: true,
      autoPanPadding: [24, 24],
      maxHeight: Math.min(420, Math.max(240, window.innerHeight - 96)),
    })
      .setLatLng([lat, lng])
      .setContent(this.options.popupHtml(location, category, group))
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

    if (this.hoveredLocationId === hit.location.id) return;
    this.clearTooltip();
    this.hoveredLocationId = hit.location.id;
    this.tooltip = L.tooltip({
      className: "marker-hover-tooltip",
      direction: "top",
      offset: [0, -34],
      opacity: 1,
    })
      .setLatLng([Number(hit.location.latitude), Number(hit.location.longitude)])
      .setContent(escapeHtml(hit.location.title || "Location"))
      .addTo(this.map);
  }

  clearTooltip() {
    this.hoveredLocationId = null;
    if (this.tooltip) {
      this.tooltip.remove();
      this.tooltip = null;
    }
  }
}

function renderRegions() {
  const fragment = document.createDocumentFragment();
  state.regionOptions
    .forEach((region) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "region-button";
      button.textContent = region.title;
      button.dataset.regionKey = region.key;
      button.addEventListener("click", () => {
        state.activeRegionKey = state.activeRegionKey === region.key ? null : region.key;
        renderRegions();
        renderMarkers();
        fitRegion(region);
      });
      if (state.activeRegionKey === region.key) button.classList.add("active");
      fragment.append(button);
    });
  els.regions.replaceChildren(fragment);
}

function renderGroups() {
  const fragment = document.createDocumentFragment();
  state.data.groups
    .forEach((group, groupIndex) => {
      const details = document.createElement("details");
      details.className = "group";
      details.open = true;
      const color = groupColor(group, groupIndex);
      details.innerHTML = `
        <summary>
          <span class="group-dot" style="background:${color}"></span>
          <span class="group-title">${escapeHtml(group.title)}</span>
        </summary>
      `;
      const list = document.createElement("div");
      list.className = "category-list";
      group.categories
        .map((id) => state.data.categoriesById[id])
        .filter(Boolean)
        .forEach((category) => list.append(createCategoryRow(category, color)));
      details.append(list);
      fragment.append(details);
    });
  els.groups.replaceChildren(fragment);
}

function createCategoryRow(category, fallbackColor) {
  const label = document.createElement("label");
  label.className = "category-row";
  label.dataset.categoryId = category.id;
  const iconStyle = categoryIconStyle(category, 22);
  const checked = state.activeCategories.has(category.id) ? "checked" : "";
  label.innerHTML = `
    <input type="checkbox" ${checked}>
    <span class="category-icon" style="${iconStyle}"></span>
    <span class="category-title">${escapeHtml(category.title)}</span>
    <span class="category-count">${category.locations_count || 0}</span>
  `;
  label.querySelector("input").addEventListener("change", (event) => {
    if (event.target.checked) {
      state.activeCategories.add(category.id);
    } else {
      state.activeCategories.delete(category.id);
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
    state.activeRegionKey = null;
    renderRegions();
    renderMarkers();
  });
  els.collapseSidebar.addEventListener("click", toggleSidebar);
  els.mobileMenu.addEventListener("click", toggleSidebar);
  updateSidebarToggleState();
  window.addEventListener("resize", () => {
    updateSidebarToggleState();
    setTimeout(() => state.map.invalidateSize(), 260);
  });
}

function setAllCategories(visible) {
  state.activeCategories = new Set(visible ? state.data.categories.map((category) => category.id) : []);
  document.querySelectorAll(".category-row input").forEach((input) => {
    input.checked = visible;
  });
  renderMarkers();
}

function renderMarkers() {
  const visibleLocations = filteredLocations();
  state.spriteLayer.setLocations(visibleLocations);
  updateSummary(visibleLocations.length);
}

function filteredLocations() {
  return state.data.locations.filter((location) => {
    if (!state.activeCategories.has(location.category_id)) return false;
    const regionOption = state.activeRegionKey ? state.regionOptions.find((region) => region.key === state.activeRegionKey) : null;
    if (regionOption && !regionOption.ids.includes(location.region_id)) return false;
    if (!state.search) return true;
    const haystack = `${location.title || ""} ${location.description || ""}`.toLowerCase();
    return haystack.includes(state.search);
  });
}

function popupHtml(location, category, group) {
  const region = state.data.regionsById[location.region_id];
  return `
    <div class="popup-title">${escapeHtml(location.title || "Untitled")}</div>
    <div class="popup-meta">
      ${category ? `<span class="pill">${escapeHtml(category.title)}</span>` : ""}
      ${group ? `<span class="pill">${escapeHtml(group.title)}</span>` : ""}
      ${region ? `<span class="pill">${escapeHtml(region.title)}</span>` : ""}
    </div>
    <div class="popup-description">${formatDescription(location.description)}</div>
  `;
}

function formatDescription(markdown) {
  if (!markdown) return "";
  const lines = String(markdown).replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  let inList = false;

  const closeList = () => {
    if (!inList) return;
    html.push("</ul>");
    inList = false;
  };

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      if (html.length && html[html.length - 1] !== '<div class="popup-spacer"></div>') {
        html.push('<div class="popup-spacer"></div>');
      }
      return;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      closeList();
      html.push(`<h3 class="popup-section-title">${formatInline(heading[2])}</h3>`);
      return;
    }

    const listItem = line.match(/^[-*]\s+(.+)$/);
    if (listItem) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${formatInline(listItem[1])}</li>`);
      return;
    }

    closeList();
    html.push(`<p>${formatInline(line)}</p>`);
  });

  closeList();
  return html.join("");
}

function formatInline(value) {
  const placeholders = [];
  const withLinks = String(value).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label, url) => {
    const href = safeHref(url);
    if (!href) return escapeHtml(label);
    const index = placeholders.push(
      `<a class="popup-link-button" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
    ) - 1;
    return `\u0000${index}\u0000`;
  });

  let html = escapeHtml(withLinks)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

  placeholders.forEach((placeholder, index) => {
    html = html.replace(`\u0000${index}\u0000`, placeholder);
  });

  return html;
}

function safeHref(value) {
  try {
    const url = new URL(String(value), window.location.href);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function fitRegion(region) {
  const features = (region?.ids || [])
    .flatMap((id) => state.data.regionsById[id]?.features || []);
  if (!features.length) return;
  const bounds = L.geoJSON(features).getBounds();
  if (bounds.isValid()) {
    state.map.fitBounds(bounds.pad(.08), { maxZoom: 12 });
  }
}

function markerRadius(category) {
  if (!category) return 4;
  if (category.display_type === "circle") return 3;
  if (category.group_id === 1164) return 6;
  if (category.features_enabled) return 5;
  return 4;
}

function renderRegionLabels() {
  state.labelLayer = L.layerGroup().addTo(state.map);
  state.regionOptions.forEach((region) => {
    const center = getRegionCenter(region);
    if (!center) return;
    L.marker(center, {
      interactive: false,
      icon: L.divIcon({
        className: "region-map-label",
        html: escapeHtml(region.title),
      }),
    }).addTo(state.labelLayer);
  });
}

function getRegionCenter(region) {
  const features = (region?.ids || [])
    .flatMap((id) => state.data.regionsById[id]?.features || []);
  if (features.length) {
    const bounds = L.geoJSON(features).getBounds();
    if (bounds.isValid()) return bounds.getCenter();
  }

  const locations = state.data.locations.filter((location) => region.ids.includes(location.region_id));
  if (!locations.length) return null;
  const sums = locations.reduce((acc, location) => {
    acc.lat += Number(location.latitude) || 0;
    acc.lng += Number(location.longitude) || 0;
    return acc;
  }, { lat: 0, lng: 0 });
  return [sums.lat / locations.length, sums.lng / locations.length];
}

function updateSummary(count) {
  const total = state.data.locations.length;
  const region = state.activeRegionKey
    ? state.regionOptions.find((option) => option.key === state.activeRegionKey)?.title
    : "All regions";
  els.visibleCount.textContent = `${count}/${total}`;
  els.activeSummary.textContent = `${region} - ${count} locations visible`;
}

function buildRegionOptions(regions) {
  const byTitle = new Map();
  regions.forEach((region) => {
    const title = region.title || `Region ${region.id}`;
    if (!byTitle.has(title)) {
      byTitle.set(title, {
        key: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        title,
        ids: [],
      });
    }
    byTitle.get(title).ids.push(region.id);
  });
  return [...byTitle.values()].sort((a, b) => a.title.localeCompare(b.title));
}

function toggleSidebar() {
  if (window.matchMedia("(max-width: 860px)").matches) {
    els.body.classList.toggle("sidebar-open");
  } else {
    els.body.classList.toggle("sidebar-collapsed");
  }
  updateSidebarToggleState();
  setTimeout(() => state.map.invalidateSize(), 280);
}

function updateSidebarToggleState() {
  const mobile = window.matchMedia("(max-width: 860px)").matches;
  const visible = mobile ? els.body.classList.contains("sidebar-open") : !els.body.classList.contains("sidebar-collapsed");
  const label = visible ? "Hide panel" : "Show panel";
  [els.collapseSidebar, els.mobileMenu].forEach((button) => {
    button.setAttribute("aria-expanded", String(visible));
    button.setAttribute("title", label);
    button.setAttribute("aria-label", label);
  });
  els.mobileMenu.textContent = visible ? "<" : "\u2630";
  els.collapseSidebar.textContent = "<";
}

function categoryColor(category, fallback) {
  if (!category) return fallback;
  const group = state.data.groupsById[category.group_id];
  return group ? `#${group.color}` : fallback;
}

function groupColor(group, index) {
  return group?.color ? `#${group.color}` : CATEGORY_FALLBACK_COLORS[index % CATEGORY_FALLBACK_COLORS.length];
}

function categoryIconStyle(category, targetWidth) {
  const sprite = state.data.markerSprite.positions[String(category?.id)];
  if (!sprite) return `background:${categoryColor(category, "#b73535")}`;
  const sourceWidth = state.data.markerSprite.width / (sprite.pixelRatio || 2);
  const sourceHeight = state.data.markerSprite.height / (sprite.pixelRatio || 2);
  const displayWidth = sprite.width / (sprite.pixelRatio || 2);
  const scale = targetWidth / displayWidth;
  const backgroundWidth = sourceWidth * scale;
  const backgroundHeight = sourceHeight * scale;
  const x = (sprite.x / (sprite.pixelRatio || 2)) * scale;
  const y = (sprite.y / (sprite.pixelRatio || 2)) * scale;

  return [
    `background-image:url(${state.data.markerSprite.localUrl})`,
    `background-size:${backgroundWidth}px ${backgroundHeight}px`,
    `background-position:-${x}px -${y}px`,
  ].join(";");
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
