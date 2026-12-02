import { Polygon } from "pixi.js";
import { describe, expect, it } from "vitest";

import { DECK_EXTENT, project, projectBox, scaleAt } from "./projection";

const center = {
  x: DECK_EXTENT.x + DECK_EXTENT.width / 2,
  y: DECK_EXTENT.y + DECK_EXTENT.depth / 2,
};

describe("DECK_EXTENT", () => {
  it("takes in the rooms and the bays along the south wall", () => {
    expect(DECK_EXTENT).toEqual({ x: 0, y: 0, width: 24, depth: 14 });
  });
});

describe("project", () => {
  it("puts the deck's centre at the scene origin", () => {
    const origin = project(center.x, center.y);

    expect(origin.x).toBeCloseTo(0);
    expect(origin.y).toBeCloseTo(0);
  });

  it("draws higher things further up the screen", () => {
    const floor = project(4, 4, 0);
    const wallTop = project(4, 4, 1);

    expect(wallTop.y).toBeLessThan(floor.y);
  });

  it("draws the south of the deck lower and larger than the north", () => {
    const north = project(center.x + 4, DECK_EXTENT.y);
    const south = project(center.x + 4, DECK_EXTENT.y + DECK_EXTENT.depth);

    expect(south.y).toBeGreaterThan(north.y);
    expect(south.x).toBeGreaterThan(north.x);
    expect(scaleAt(DECK_EXTENT.y + DECK_EXTENT.depth)).toBeGreaterThan(scaleAt(DECK_EXTENT.y));
  });
});

describe("projectBox", () => {
  it("outlines every corner of the box it projects", () => {
    const box = { x: 16, y: 6, width: 8, depth: 4, height: 0.8 };
    const outline = new Polygon(projectBox(box).outline);

    for (const x of [box.x, box.x + box.width]) {
      for (const y of [box.y, box.y + box.depth]) {
        for (const z of [0, box.height]) {
          const corner = project(x, y, z);
          // Nudged toward the box's centre, so a corner on the outline counts.
          const inside = project(
            x + Math.sign(box.x + box.width / 2 - x) * 0.01,
            y + Math.sign(box.y + box.depth / 2 - y) * 0.01,
            z + Math.sign(box.height / 2 - z) * 0.01,
          );

          expect(outline.contains(inside.x, inside.y), `corner ${x},${y},${z}`).toBe(true);
          expect(Number.isFinite(corner.x)).toBe(true);
        }
      }
    }
  });

  it("covers no more than the box: a corner of its bounding rectangle stays outside", () => {
    // Off to the east, so perspective slants the box's west edges.
    const outline = new Polygon(
      projectBox({ x: 16, y: 0, width: 8, depth: 4, height: 0.8 }).outline,
    );
    const bounds = outline.getBounds();

    expect(outline.contains(bounds.left + 1, bounds.top + 1)).toBe(false);
  });

  it("shows the side face that looks toward the camera", () => {
    const east = { x: center.x + 2, y: 0, width: 1, depth: 1, height: 1 };
    const west = { x: center.x - 3, y: 0, width: 1, depth: 1, height: 1 };
    const across = { x: center.x - 1, y: 0, width: 2, depth: 1, height: 1 };

    // A box east of the camera shows its west face, and the other way round.
    expect(projectBox(east).side).toEqual(sideFace(east.x, east));
    expect(projectBox(west).side).toEqual(sideFace(west.x + west.width, west));
    expect(projectBox(across).side).toBeNull();
  });
});

function sideFace(x: number, box: { y: number; depth: number; height: number }): number[] {
  const corners = [
    project(x, box.y, box.height),
    project(x, box.y + box.depth, box.height),
    project(x, box.y + box.depth, 0),
    project(x, box.y, 0),
  ];
  const values: number[] = [];

  for (const corner of corners) {
    values.push(corner.x, corner.y);
  }

  return values;
}
