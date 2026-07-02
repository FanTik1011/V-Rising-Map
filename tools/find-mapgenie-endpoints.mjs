import fs from "node:fs";

const input = process.argv[2] || "source/mapgenie-map.js";
const js = fs.readFileSync(input, "utf8");

const strings = new Set();
const stringPattern = /(["'`])((?:\\.|(?!\1).)*?)\1/g;
let match;

while ((match = stringPattern.exec(js))) {
  const value = match[2];
  if (/api|locations|features|markers|maps|categories|pois|tiles/i.test(value)) {
    strings.add(value);
  }
}

console.log([...strings].sort().slice(0, 500).join("\n"));
