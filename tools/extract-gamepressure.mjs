import fs from "node:fs";
import path from "node:path";

const input = process.argv[2] || "source/gamepressure-map-59.json";
const outDir = process.argv[3] || "data";
const source = JSON.parse(fs.readFileSync(input, "utf8"));

const visibleIconOrder = [1178, 1179, 1180, 1181, 1183, 1190, 1184, 1185, 1187, 1188];
const visibleIconIds = new Set(visibleIconOrder);
const counts = source.markers.reduce((acc, marker) => {
  acc[marker.icon] = (acc[marker.icon] || 0) + 1;
  return acc;
}, {});

const icons = Object.values(source.icons)
  .filter((icon) => visibleIconIds.has(icon.id))
  .sort((a, b) => visibleIconOrder.indexOf(a.id) - visibleIconOrder.indexOf(b.id))
  .map((icon) => {
    const filename = path.basename(icon.gfx);
    return {
      id: icon.id,
      name: icon.name,
      sourceUrl: `https://www.gamepressure.com${icon.gfx}`,
      localUrl: `assets/gamepressure-icons/${filename}`,
      width: icon.width,
      height: icon.height,
      count: counts[icon.id] || 0,
      defaultVisible: true,
    };
  });

const output = {
  sourceUrl: "https://www.gamepressure.com/v-rising/interactive-map/z811402",
  map: {
    id: source.id,
    name: source.name,
    dir: source.dir,
    width: source.width,
    height: source.height,
    zoomMin: source["zoom-min"],
    zoomMax: source["zoom-max"],
    tileUrl: `https://www.gamepressure.com/gfx/maps/${source.dir}/{z}/{x}/{y}.png`,
  },
  icons,
  markers: source.markers
    .filter((marker) => visibleIconIds.has(marker.icon))
    .map((marker) => ({
      id: marker.id,
      name: marker.name,
      x: marker.x,
      y: marker.y,
      icon: marker.icon,
      done: marker.done,
    })),
  labels: source.labels.map((label) => ({
    id: label.id,
    name: label.name,
    type: label.type,
    x: label.x,
    y: label.y,
  })),
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "gamepressure-vrising.json"), `${JSON.stringify(output, null, 2)}\n`);

console.log(JSON.stringify({
  icons: output.icons.map((icon) => `${icon.name}:${icon.count}`),
  markers: output.markers.length,
  labels: output.labels.length,
  zoomMin: output.map.zoomMin,
  zoomMax: output.map.zoomMax,
}, null, 2));
