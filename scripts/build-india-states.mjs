// Builds public/exam-countdown/maps/india-states.geojson from DataMeet's
// States/Admin2 shapefile (see public/exam-countdown/maps/README.md):
// - one MultiLineString of the borders shared by two states (inner lines
//   only, so coasts and the national boundary come from the country layer);
// - one Point per state at a well-inside label position, with its area.
// Usage: node scripts/build-india-states.mjs <path/to/Admin2> <out.geojson>
import { readFileSync, writeFileSync } from "node:fs";

const [base, out] = process.argv.slice(2);
const TOLERANCE = Number(process.env.TOLERANCE ?? 0.006); // degrees, ~600 m
const KEY = 1e6; // vertex matching precision, ~0.1 m

function readDbf(path) {
  const buffer = readFileSync(path);
  const count = buffer.readUInt32LE(4);
  const headerLength = buffer.readUInt16LE(8);
  const recordLength = buffer.readUInt16LE(10);
  const fields = [];
  for (let offset = 32; buffer[offset] !== 0x0d; offset += 32) {
    const name = buffer
      .toString("latin1", offset, offset + 11)
      .replace(/\0.*$/, "");
    fields.push({ name, length: buffer[offset + 16] });
  }
  const records = [];
  for (let index = 0; index < count; index++) {
    let offset = headerLength + index * recordLength + 1;
    const record = {};
    for (const field of fields) {
      record[field.name] = buffer
        .toString("utf8", offset, offset + field.length)
        .trim();
      offset += field.length;
    }
    records.push(record);
  }
  return records;
}

function readShp(path) {
  const buffer = readFileSync(path);
  const shapes = [];
  let offset = 100;
  while (offset < buffer.length) {
    const contentLength = buffer.readInt32BE(offset + 4) * 2;
    const content = offset + 8;
    const type = buffer.readInt32LE(content);
    if (type !== 5 && type !== 15) throw new Error(`Unexpected shape ${type}`);
    const parts = buffer.readInt32LE(content + 36);
    const points = buffer.readInt32LE(content + 40);
    const starts = [];
    for (let part = 0; part < parts; part++)
      starts.push(buffer.readInt32LE(content + 44 + part * 4));
    const coordinates = content + 44 + parts * 4;
    const rings = starts.map((start, part) => {
      const end = part + 1 < parts ? starts[part + 1] : points;
      const ring = [];
      for (let point = start; point < end; point++)
        ring.push([
          buffer.readDoubleLE(coordinates + point * 16),
          buffer.readDoubleLE(coordinates + point * 16 + 8),
        ]);
      return ring;
    });
    shapes.push(rings);
    offset = content + contentLength;
  }
  return shapes;
}

const key = ([x, y]) => `${Math.round(x * KEY)},${Math.round(y * KEY)}`;

// Signed area in degrees²; shapefile outer rings are clockwise (negative).
function signedArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return sum / 2;
}

function squareKm(ring) {
  const latitude =
    ring.reduce((total, point) => total + point[1], 0) / ring.length;
  return (
    Math.abs(signedArea(ring)) *
    111.32 *
    110.57 *
    Math.cos((latitude * Math.PI) / 180)
  );
}

function segmentDistance([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length
    ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length))
    : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inside([x, y], ring) {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      result = !result;
  }
  return result;
}

// Pole of inaccessibility by iterative grid refinement: the inside point
// farthest from every edge, so labels sit well within the state.
function labelPoint(ring) {
  const scale = Math.cos(
    ((ring.reduce((total, point) => total + point[1], 0) / ring.length) *
      Math.PI) /
      180,
  );
  const scaled = ring.map(([x, y]) => [x * scale, y]);
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of scaled) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  let best = { point: null, distance: -Infinity };
  let box = [minX, minY, maxX, maxY];
  for (let round = 0; round < 6; round++) {
    const [x0, y0, x1, y1] = box;
    const steps = 30;
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps; j++) {
        const point = [
          x0 + ((x1 - x0) * i) / steps,
          y0 + ((y1 - y0) * j) / steps,
        ];
        if (!inside(point, scaled)) continue;
        let distance = Infinity;
        for (let k = 0, l = scaled.length - 1; k < scaled.length; l = k++)
          distance = Math.min(
            distance,
            segmentDistance(point, scaled[l], scaled[k]),
          );
        if (distance > best.distance) best = { point, distance };
      }
    const w = (box[2] - box[0]) / 6;
    const h = (box[3] - box[1]) / 6;
    box = [
      best.point[0] - w,
      best.point[1] - h,
      best.point[0] + w,
      best.point[1] + h,
    ];
  }
  return [best.point[0] / scale, best.point[1]];
}

function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let index = -1;
    let farthest = tolerance;
    for (let i = first + 1; i < last; i++) {
      const distance = segmentDistance(points[i], points[first], points[last]);
      if (distance > farthest) {
        farthest = distance;
        index = i;
      }
    }
    if (index > -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const records = readDbf(`${base}.dbf`);
const shapes = readShp(`${base}.shp`);
if (records.length !== shapes.length) throw new Error("dbf/shp mismatch");

// Count the states each undirected segment belongs to.
const owners = new Map();
const coordinate = new Map();
shapes.forEach((rings, state) => {
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const a = key(ring[i - 1]);
      const b = key(ring[i]);
      if (a === b) continue;
      coordinate.set(a, ring[i - 1]);
      coordinate.set(b, ring[i]);
      const segment = a < b ? `${a}|${b}` : `${b}|${a}`;
      const set = owners.get(segment) ?? new Set();
      set.add(state);
      owners.set(segment, set);
    }
});
const shared = [...owners].filter(([, set]) => set.size > 1).map(([s]) => s);

// Chain shared segments into polylines, breaking at junctions.
const adjacency = new Map();
for (const segment of shared) {
  const [a, b] = segment.split("|");
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const list = adjacency.get(from) ?? [];
    list.push(to);
    adjacency.set(from, list);
  }
}
const used = new Set();
const edge = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const lines = [];
function walk(start, next) {
  const line = [start];
  let previous = start;
  let current = next;
  used.add(edge(previous, current));
  while (true) {
    line.push(current);
    const neighbours = adjacency.get(current);
    if (neighbours.length !== 2) break;
    const following = neighbours.find(
      (node) => node !== previous && !used.has(edge(current, node)),
    );
    if (!following) break;
    used.add(edge(current, following));
    previous = current;
    current = following;
  }
  return line;
}
for (const [node, neighbours] of adjacency)
  if (neighbours.length !== 2)
    for (const next of neighbours)
      if (!used.has(edge(node, next))) lines.push(walk(node, next));
for (const [node, neighbours] of adjacency)
  for (const next of neighbours)
    if (!used.has(edge(node, next))) lines.push(walk(node, next));

const round = (value) => Math.round(value * 1e4) / 1e4;
const borders = lines
  .map((line) =>
    simplify(
      line.map((node) => coordinate.get(node)),
      TOLERANCE,
    ),
  )
  .map((line) => line.map(([x, y]) => [round(x), round(y)]))
  .filter((line) => line.length > 1);

const labels = shapes.map((rings, state) => {
  const outers = rings.filter((ring) => signedArea(ring) < 0);
  const largest = (outers.length ? outers : rings).reduce((a, b) =>
    Math.abs(signedArea(a)) > Math.abs(signedArea(b)) ? a : b,
  );
  const [x, y] = labelPoint(largest);
  return {
    type: "Feature",
    properties: {
      name: records[state].ST_NM,
      area: Math.round(
        (outers.length ? outers : rings).reduce(
          (total, ring) => total + squareKm(ring),
          0,
        ),
      ),
    },
    geometry: { type: "Point", coordinates: [round(x), round(y)] },
  };
});

const collection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { kind: "borders" },
      geometry: { type: "MultiLineString", coordinates: borders },
    },
    ...labels,
  ],
};
writeFileSync(out, JSON.stringify(collection));
const vertices = borders.reduce((total, line) => total + line.length, 0);
console.log(
  JSON.stringify({
    states: shapes.length,
    segments: owners.size,
    shared: shared.length,
    lines: borders.length,
    vertices,
    bytes: JSON.stringify(collection).length,
  }),
);
for (const feature of labels)
  console.log(
    feature.properties.name,
    feature.properties.area,
    feature.geometry.coordinates.join(","),
  );
