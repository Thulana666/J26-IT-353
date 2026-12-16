// Builds src/lib/geo/sri-lanka-districts.json from the geoBoundaries TopoJSON.
//
//   node scripts/build-district-geojson.mjs path/to/geoBoundaries-LKA-ADM2.topojson
//
// Source: geoBoundaries gbOpen LKA ADM2 (boundary data from OpenStreetMap,
// Open Database License 1.0), https://www.geoboundaries.org/api/current/gbOpen/LKA/ADM2/
// Neighbouring districts share their border arcs in TopoJSON. Each arc is
// simplified once, so shared borders stay identical and no gaps appear.

import { readFileSync, writeFileSync } from "node:fs";

const TOLERANCE = 0.0025; // degrees, about 280 m
const MIN_RING_AREA = 0.00002; // square degrees; drops specks, keeps the Jaffna islands

const input = process.argv[2];
if (!input) throw new Error("Pass the path of the geoBoundaries TopoJSON file.");
const topology = JSON.parse(readFileSync(input, "utf8"));
const { scale, translate } = topology.transform;

function decode(arc) {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
}

function distanceToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// Douglas-Peucker, keeping both end points.
function simplify(points) {
  if (points.length < 3) return points;
  const first = points[0];
  const last = points[points.length - 1];
  let index = 0;
  let max = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], first, last);
    if (d > max) [index, max] = [i, d];
  }
  if (max <= TOLERANCE) return [first, last];
  return [...simplify(points.slice(0, index + 1)).slice(0, -1), ...simplify(points.slice(index))];
}

const round = ([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))];
const arcs = topology.arcs.map((arc) => simplify(decode(arc)).map(round));

const toRing = (indexes) =>
  indexes.flatMap((i, n) => {
    const points = i < 0 ? [...arcs[~i]].reverse() : arcs[i];
    return n === 0 ? points : points.slice(1);
  });
const area = (ring) =>
  Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0)) / 2;

const [object] = Object.values(topology.objects);
const features = object.geometries
  .map((geometry) => ({
    type: "Feature",
    properties: { name: geometry.properties.shapeName.replace(/ District$/, ""), iso: geometry.properties.shapeISO },
    geometry: {
      type: "MultiPolygon",
      coordinates: (geometry.type === "Polygon" ? [geometry.arcs] : geometry.arcs)
        .map((polygon) => polygon.map(toRing))
        .filter((polygon) => area(polygon[0]) >= MIN_RING_AREA),
    },
  }))
  .sort((a, b) => a.properties.name.localeCompare(b.properties.name));

const output = {
  type: "FeatureCollection",
  attribution: "Boundaries: geoBoundaries gbOpen LKA ADM2, from OpenStreetMap contributors (ODbL 1.0)",
  features,
};
writeFileSync(new URL("../src/lib/geo/sri-lanka-districts.json", import.meta.url), `${JSON.stringify(output)}\n`);
console.log(`${features.length} districts, ${features.reduce((n, f) => n + f.geometry.coordinates.flat(2).length, 0)} points`);
