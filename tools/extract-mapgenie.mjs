import fs from "node:fs";
import path from "node:path";

const input = process.argv[2] || "source/mapgenie-vardoran.html";
const outDir = process.argv[3] || "data";
const html = fs.readFileSync(input, "utf8");

const mapDataMatch = html.match(/window\.mapData = (.*?);window\.specialData/s);
const gameMatch = html.match(/window\.game = (.*?);window\.config/s);
const markerPositionsMatch = html.match(/const MARKER_SPRITE_POSITIONS_V3 = (.*?);/s);
const markerWidthMatch = html.match(/const MARKER_IMAGES_WIDTH = (\d+);/);
const markerHeightMatch = html.match(/const MARKER_IMAGES_HEIGHT = (\d+);/);
const markerUrlMatch = html.match(/const MARKER_IMAGES_URL = '([^']+)';/);

if (!mapDataMatch) {
  throw new Error("Could not find window.mapData in MapGenie HTML.");
}

fs.mkdirSync(outDir, { recursive: true });

const mapData = JSON.parse(mapDataMatch[1]);
const game = gameMatch ? JSON.parse(gameMatch[1]) : null;
const remoteDataPath = path.join(path.dirname(input), "mapgenie-vardoran-data.json");
const remoteData = fs.existsSync(remoteDataPath)
  ? JSON.parse(fs.readFileSync(remoteDataPath, "utf8"))
  : {};

const categories = Object.values(mapData.categories || {});
const groups = (mapData.groups || []).map((group) => ({
  id: group.id,
  title: group.title,
  color: group.color,
  order: group.order,
  categories: (group.categories || []).map((category) => category.id),
}));

const output = {
  sourceUrl: "https://mapgenie.io/v-rising/maps/vardoran",
  map: mapData.map,
  mapConfig: mapData.mapConfig,
  game,
  groups,
  categories,
  locations: remoteData.locations || [],
  regions: remoteData.regions || [],
  maps: remoteData.maps || [],
  tags: remoteData.tags || [],
  styles: remoteData.styles || null,
  markerSprite: {
    localUrl: "assets/markers@2x.png",
    sourceUrl: markerUrlMatch ? `https://mapgenie.io${markerUrlMatch[1]}` : null,
    width: markerWidthMatch ? Number(markerWidthMatch[1]) : null,
    height: markerHeightMatch ? Number(markerHeightMatch[1]) : null,
    positions: markerPositionsMatch ? JSON.parse(markerPositionsMatch[1]) : {},
  },
};

fs.writeFileSync(
  path.join(outDir, "mapgenie-vardoran.json"),
  `${JSON.stringify(output, null, 2)}\n`,
);

console.log(
  JSON.stringify(
    {
      map: output.map,
      tileSets: output.mapConfig?.tile_sets?.length || 0,
      groups: groups.length,
      categories: categories.length,
      locations: output.locations.length,
      regions: output.regions.length,
      spritePositions: Object.keys(output.markerSprite.positions).length,
    },
    null,
    2,
  ),
);
