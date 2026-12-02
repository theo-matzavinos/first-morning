import { BAYS, DECK } from "../sim";

// The fixed camera the deck is seen through: south of the deck, above it, and
// pitched down toward it (top-down with a 3/4 tilt). This is the one place that
// maps deck tile coordinates (x east, y south, z up from the floor) to scene
// units; everything drawn on the deck goes through it.

const TILE = 40;
// The camera's angle from straight down: 0 is flat top-down.
const PITCH = (40 * Math.PI) / 180;
// How far the camera is from the deck's centre, in tiles: close enough that the
// far side looks smaller and side faces show (a mild perspective).
const CAMERA_DISTANCE = 32;

const COS = Math.cos(PITCH);
const SIN = Math.sin(PITCH);

export type ScenePoint = { x: number; y: number };

// A box standing on the deck, in tiles: `x`, `y` is its north-west corner on
// the floor, `z` the height of its bottom.
export type DeckBox = {
  x: number;
  y: number;
  z?: number;
  width: number;
  depth: number;
  height: number;
};

// Each visible face of a box, as flat [x0, y0, x1, y1, …] polygons for Pixi.
// The camera looks north, so the top and south faces always show; a side face
// shows when the box is wholly off to one side of the camera.
export type ProjectedBox = {
  top: number[];
  south: number[];
  side: number[] | null;
  // Everything the box covers on screen, for hit areas.
  outline: number[];
};

export const DECK_EXTENT = deckExtent();

const CENTER = {
  x: DECK_EXTENT.x + DECK_EXTENT.width / 2,
  y: DECK_EXTENT.y + DECK_EXTENT.depth / 2,
};

export function project(x: number, y: number, z = 0): ScenePoint {
  const scale = scaleAt(y, z);
  const south = y - CENTER.y;

  return {
    x: (x - CENTER.x) * TILE * scale,
    y: (south * COS - z * SIN) * TILE * scale,
  };
}

// How much bigger than at the deck's centre a thing at this depth and height
// is drawn: 1 everywhere for an orthographic camera.
export function scaleAt(y: number, z = 0): number {
  const towardCamera = (y - CENTER.y) * SIN + z * COS;

  return 1 / (1 - towardCamera / CAMERA_DISTANCE);
}

export function projectBox(box: DeckBox): ProjectedBox {
  const { x, y, z = 0, width, depth, height } = box;
  const west = x;
  const east = x + width;
  const north = y;
  const south = y + depth;
  const bottom = z;
  const top = z + height;

  const corners = {
    topNorthWest: project(west, north, top),
    topNorthEast: project(east, north, top),
    topSouthEast: project(east, south, top),
    topSouthWest: project(west, south, top),
    bottomNorthWest: project(west, north, bottom),
    bottomNorthEast: project(east, north, bottom),
    bottomSouthEast: project(east, south, bottom),
    bottomSouthWest: project(west, south, bottom),
  };

  let side: number[] | null = null;
  const isEastOfCamera = west > CENTER.x;
  const isWestOfCamera = east < CENTER.x;

  // The camera sees the west face of a box east of it, and the other way round.
  if (isEastOfCamera) {
    side = flat([
      corners.topNorthWest,
      corners.topSouthWest,
      corners.bottomSouthWest,
      corners.bottomNorthWest,
    ]);
  }

  if (isWestOfCamera) {
    side = flat([
      corners.topNorthEast,
      corners.topSouthEast,
      corners.bottomSouthEast,
      corners.bottomNorthEast,
    ]);
  }

  return {
    top: flat([
      corners.topNorthWest,
      corners.topNorthEast,
      corners.topSouthEast,
      corners.topSouthWest,
    ]),
    south: flat([
      corners.topSouthWest,
      corners.topSouthEast,
      corners.bottomSouthEast,
      corners.bottomSouthWest,
    ]),
    side,
    outline: flat(convexHull(Object.values(corners))),
  };
}

// The rectangle every room and bay fits in, in tiles.
function deckExtent(): { x: number; y: number; width: number; depth: number } {
  let west = Infinity;
  let north = Infinity;
  let east = -Infinity;
  let south = -Infinity;

  for (const area of [...Object.values(DECK.rooms), ...Object.values(BAYS)]) {
    west = Math.min(west, area.x);
    north = Math.min(north, area.y);
    east = Math.max(east, area.x + area.width);
    south = Math.max(south, area.y + area.height);
  }

  return { x: west, y: north, width: east - west, depth: south - north };
}

function flat(points: ScenePoint[]): number[] {
  const values: number[] = [];

  for (const point of points) {
    values.push(point.x, point.y);
  }

  return values;
}

// Andrew's monotone chain; the hull runs counter-clockwise from the leftmost point.
function convexHull(points: ScenePoint[]): ScenePoint[] {
  const sorted = [...points].sort((first, second) => first.x - second.x || first.y - second.y);
  const lower = halfHull(sorted);
  const upper = halfHull(sorted.reverse());

  lower.pop();
  upper.pop();

  return [...lower, ...upper];
}

// Keeps only the points where the chain turns counter-clockwise.
function halfHull(sorted: ScenePoint[]): ScenePoint[] {
  const chain: ScenePoint[] = [];

  for (const point of sorted) {
    while (chain.length >= 2) {
      const before = chain[chain.length - 2];
      const last = chain[chain.length - 1];
      const isConvex = before !== undefined && last !== undefined && cross(before, last, point) > 0;

      if (isConvex) {
        break;
      }

      chain.pop();
    }

    chain.push(point);
  }

  return chain;
}

function cross(origin: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  return (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
}
