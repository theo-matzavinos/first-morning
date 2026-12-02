import {
  Container,
  Graphics,
  Polygon,
  Text,
  type Application,
  type FederatedPointerEvent,
} from "pixi.js";

import {
  BAYS,
  breachStatus,
  canSwitchModule,
  DECK,
  DRONE_PHASE_TICKS,
  isModulePowered,
  isRoomPowered,
  type BayId,
  type BayLayout,
  type Command,
  type CrewId,
  type CrewMember,
  type DoorLayout,
  type ModuleKind,
  type RoomLayout,
  type Watch,
} from "../sim";
import {
  DECK_EXTENT,
  project,
  projectBox,
  scaleAt,
  type DeckBox,
  type ProjectedBox,
} from "./projection";

// The deck in placeholder shapes, seen through the tilted camera in
// projection.ts. Floors lie flat; walls, doors, modules and crew stand on them
// and are drawn back to front, so whatever is nearer the camera covers what is
// behind.

// In tiles.
const WALL_HEIGHT = 0.8;
const WALL_THICKNESS = 0.25;
// A built module: a low box set back from the room wall behind its bay, so the
// wall's south face still shows above it.
const MODULE_HEIGHT = 0.4;
const MODULE_INSET = 0.4;
// Each side, so modules in neighbouring bays read as separate boxes.
const MODULE_SIDE_GAP = 0.15;
const DOOR_HALF_WIDTH = 0.6;
const MARKER_HEIGHT = 0.6;
// How far outside the hull an outbound drone appears.
const HULL_GAP = 0.7;
const DOOR_HIT_PADDING = 0.15;

// In scene units, before the view is scaled to fit.
const MARKER_RADIUS = 14;
const LABEL_PADDING = 3;
const MARGIN = 0.06;
const PRIMARY_BUTTON = 0;

const MODULE_COLORS: Record<ModuleKind, number> = {
  "hydroponics-bay": 0x518766,
  "air-scrubber": 0x3e8991,
  school: 0xc49951,
  "archive-vault": 0xa18cc8,
};

// Multiplies an unpowered module's colours; opaque, so nothing shows through.
const UNPOWERED_TINT = 0x6e6e6e;
const POWERED_TINT = 0xffffff;

const COLORS = {
  floorLit: 0x24414b,
  floorDark: 0x171c24,
  floorAirless: 0x5a2328,
  bayFloor: 0x12161c,
  bayEdge: 0x3a4a52,
  bayHatch: 0x3d474e,
  edge: 0x56747d,
  wallTop: 0x6f8790,
  wallSouth: 0x2e4049,
  wallSide: 0x23323a,
  label: 0xc3d1db,
  doorOpen: 0x82ddd0,
  doorClosed: 0xebad6d,
  doorClosedSouth: 0xb67f48,
  doorOutline: 0x09161c,
  breach: 0xd94a4f,
  breachRing: 0xffb3a5,
  breachMark: 0xffefeb,
  drone: 0x9fd4ff,
  crew: 0xe4eeed,
  crewOutline: 0x15232c,
  dead: 0x5d6873,
};

export type DeckScene = {
  draw(previous: Watch, current: Watch, alpha: number): void;
  destroy(): void;
};

export function createDeckScene(
  app: Application,
  handlers: { onCommand: (command: Command) => void },
): DeckScene {
  const view = new Container();
  const floorLayer = new Container();
  // Walls, doors, modules and crew, ordered by how far south they stand (zIndex).
  const standingLayer = new Container({ sortableChildren: true });
  const markerLayer = new Container();

  view.addChild(floorLayer, standingLayer, markerLayer);
  app.stage.addChild(view);

  // Pixi follows pointertap with every button, right-click included.
  function onPrimaryTap(command: Command) {
    return (event: FederatedPointerEvent) => {
      if (event.button === PRIMARY_BUTTON) {
        handlers.onCommand(command);
      }
    };
  }

  const sceneBounds = new Polygon(deckOutline()).getBounds();

  function fit() {
    const { width, height } = app.screen;
    const scale = Math.min(
      (width * (1 - MARGIN * 2)) / sceneBounds.width,
      (height * (1 - MARGIN * 2)) / sceneBounds.height,
    );

    view.scale.set(scale);
    view.position.set(
      width / 2 - (sceneBounds.x + sceneBounds.width / 2) * scale,
      height / 2 - (sceneBounds.y + sceneBounds.height / 2) * scale,
    );
  }

  fit();
  app.renderer.on("resize", fit);

  // A room is hit anywhere its box shows: its floor and the walls around it,
  // up to wall height and out to the walls' outer faces. Rooms are added from
  // the back row forward, so where a nearer room's back wall covers the floor
  // behind it, the nearer room takes the click.
  const backToFront = Object.values(DECK.rooms).sort(
    (first, second) => first.y + first.height - (second.y + second.height),
  );

  const rooms = backToFront.map((room) => {
    const floor = new Graphics({ eventMode: "static", cursor: "pointer" });
    const half = WALL_THICKNESS / 2;
    const box = projectBox({
      x: room.x - half,
      y: room.y - half,
      width: room.width + WALL_THICKNESS,
      depth: room.height + WALL_THICKNESS,
      height: WALL_HEIGHT,
    });

    const target = new Polygon(box.outline);

    floor.hitArea = target;
    floor.on("pointertap", onPrimaryTap({ type: "toggleRoomPower", roomId: room.id }));
    floorLayer.addChild(floor);

    return { room, floor, target, quad: projectBox({ ...roomRect(room), height: 0 }).top };
  });

  // The nearest room whose box shows at this point of the floor layer.
  function roomAt(x: number, y: number): RoomLayout | undefined {
    for (let index = rooms.length - 1; index >= 0; index -= 1) {
      const entry = rooms[index];

      if (entry !== undefined && entry.target.contains(x, y)) {
        return entry.room;
      }
    }

    return undefined;
  }

  // Labels over every floor, near its north edge, which no wall covers.
  for (const { room } of rooms) {
    const corner = project(room.x + 0.3, room.y + 0.3);
    const label = new Text({
      text: room.id,
      eventMode: "none",
      style: { fill: COLORS.label, fontFamily: "monospace", fontSize: 13, letterSpacing: 0.7 },
    });

    label.position.set(corner.x, corner.y);
    floorLayer.addChild(label);
  }

  // A wall hides whatever stands behind it, a door included, so it takes the
  // click itself and hands it to the room that owns that point, as if the wall
  // were part of the room's box.
  for (const wall of walls()) {
    const box = projectBox(wall.box);
    const graphics = new Graphics({ eventMode: "static", cursor: "pointer", zIndex: wall.depth });

    drawBox(graphics, box, { top: COLORS.wallTop, south: COLORS.wallSouth, side: COLORS.wallSide });
    graphics.hitArea = new Polygon(box.outline);
    graphics.on("pointertap", (event: FederatedPointerEvent) => {
      const at = event.getLocalPosition(floorLayer);
      const room = roomAt(at.x, at.y);

      if (event.button === PRIMARY_BUTTON && room !== undefined) {
        handlers.onCommand({ type: "toggleRoomPower", roomId: room.id });
      }
    });
    standingLayer.addChild(graphics);
  }

  const doors = Object.values(DECK.doors).map((door) => {
    const shape = doorBox(door);
    const box = projectBox(shape);
    const onTap = onPrimaryTap({ type: "toggleDoor", doorId: door.id });
    // Drawn just after the wall it sits in, and hit wherever it is painted:
    // a closed panel's faces, an open frame's stroke.
    const panel = new Graphics({
      eventMode: "static",
      cursor: "pointer",
      zIndex: door.y + WALL_THICKNESS / 2 + 0.002,
    });
    // The doorway and a short reach over the floor around it, above the floors
    // but under every wall, so a wall that shows keeps its own clicks.
    const reach = new Container({
      eventMode: "static",
      cursor: "pointer",
      hitArea: new Polygon(projectBox(doorReach(door, shape)).outline),
    });

    panel.on("pointertap", onTap);
    reach.on("pointertap", onTap);
    standingLayer.addChild(panel);
    floorLayer.addChild(reach);

    return { door, panel, box };
  });

  const breachMarker = new Graphics({ eventMode: "static", cursor: "pointer", visible: false });

  breachMarker
    .circle(0, 0, MARKER_RADIUS)
    .fill(COLORS.breach)
    .stroke({ color: COLORS.breachRing, width: 2 });
  breachMarker.rect(-1.5, -7, 3, 8).rect(-1.5, 4, 3, 3).fill(COLORS.breachMark);
  breachMarker.on("pointertap", onPrimaryTap({ type: "dispatchDrone" }));

  const droneMarker = new Graphics({ eventMode: "none", visible: false });

  droneMarker.poly([0, -8, 8, 0, 0, 8, -8, 0]).fill(COLORS.drone);
  markerLayer.addChild(breachMarker, droneMarker);

  const crewMarkers = new Map<CrewId, Graphics>();
  // The modules with a power switch, redrawn as it moves. What a bay holds is
  // fixed for the watch, so the bays are drawn once, from the first snapshot.
  const switchable = new Map<BayId, Graphics>();
  let areBaysDrawn = false;

  function addBays(current: Watch) {
    for (const layout of Object.values(BAYS)) {
      const bay = current.bays[layout.id];

      if (bay.status === "built") {
        addModule(layout, bay.module, canSwitchModule(current, layout.id));

        continue;
      }

      // Empty and refitting bays are floor the crew can't reach: they take no clicks.
      const floor = new Graphics({ eventMode: "none" });

      floor
        .poly(projectBox({ ...bayRect(layout), height: 0 }).top)
        .fill(COLORS.bayFloor)
        .stroke({ color: COLORS.bayEdge, width: 1.5 });

      let text = `${layout.id} · empty`;

      if (bay.status === "refitting") {
        text = `${bay.module} · ${Math.round(bay.progress * 100)}%`;
        hatch(floor, layout);
      }

      floorLayer.addChild(floor, bayLabel(text, project(layout.x + 0.3, layout.y + 0.3)));
    }
  }

  // Hit wherever the box is painted, its outline stroke and corners included:
  // the body takes the hit and the tap bubbles to the fitting. A module with a
  // switch toggles it; a school or vault takes the click and does nothing, so
  // it never falls to the wall behind.
  function addModule(layout: BayLayout, module: ModuleKind, hasSwitch: boolean) {
    const box = projectBox({
      x: layout.x + MODULE_SIDE_GAP,
      y: layout.y + MODULE_INSET,
      width: layout.width - MODULE_SIDE_GAP * 2,
      depth: layout.height - MODULE_INSET,
      height: MODULE_HEIGHT,
    });
    const fitting = new Container({ eventMode: "static", zIndex: layout.y + layout.height });
    const body = new Graphics({ eventMode: "static" });
    const color = MODULE_COLORS[module];

    drawBox(body, box, {
      top: color,
      south: mixColor(COLORS.floorDark, color, 0.5),
      side: mixColor(COLORS.floorDark, color, 0.65),
    });
    // Round joins: Pixi hit-tests a stroke as its distance to each segment, so a
    // miter corner would be painted beyond the hit and pass the tap to the wall.
    body.poly(box.outline).stroke({ color: COLORS.edge, width: 1.5, join: "round" });

    if (hasSwitch) {
      body.cursor = "pointer";
      fitting.on("pointertap", onPrimaryTap({ type: "toggleModulePower", bayId: layout.id }));
      switchable.set(layout.id, body);
    }

    const corner = project(
      layout.x + MODULE_SIDE_GAP + 0.3,
      layout.y + MODULE_INSET + 0.3,
      MODULE_HEIGHT,
    );

    const label = bayLabel(module, corner);

    fitting.addChild(body, labelPlate(label), label);
    standingLayer.addChild(fitting);
  }

  function drawBays(current: Watch) {
    if (!areBaysDrawn) {
      areBaysDrawn = true;
      addBays(current);
    }

    // One write per frame: Pixi skips a tint equal to the current one.
    for (const [bayId, body] of switchable) {
      let tint = UNPOWERED_TINT;

      if (isModulePowered(current, bayId)) {
        tint = POWERED_TINT;
      }

      body.tint = tint;
    }
  }

  function drawRooms(current: Watch) {
    for (const { room, floor, quad } of rooms) {
      const isPowered = isRoomPowered(current, room.id);
      const pressure = Math.min(1, current.rooms[room.id].air / (room.width * room.height));
      let floorColor = COLORS.floorDark;

      if (isPowered) {
        floorColor = COLORS.floorLit;
      }

      floor.clear();
      floor
        .poly(quad)
        .fill(mixColor(COLORS.floorAirless, floorColor, pressure))
        .stroke({ color: COLORS.edge, width: 1.5 });
    }
  }

  function drawDoors(current: Watch) {
    for (const { door, panel, box } of doors) {
      const isOpen = current.doors[door.id].open;

      panel.clear();

      // Open doors are an empty frame, closed ones a solid panel, so the state
      // reads without colour and crew show through an open doorway.
      if (isOpen) {
        panel.poly(box.outline).stroke({ color: COLORS.doorOpen, width: 2.5 });

        continue;
      }

      drawBox(panel, box, {
        top: COLORS.doorClosed,
        south: COLORS.doorClosedSouth,
        side: COLORS.doorClosedSouth,
      });
      panel.poly(box.outline).stroke({ color: COLORS.doorOutline, width: 1.5 });
    }
  }

  function drawBreach(current: Watch) {
    const status = breachStatus(current);
    const room = DECK.rooms[current.breach.roomId];
    const center = roomCenter(room);
    const isShown = status === "venting" || status === "sealed";
    const marker = project(center.x, center.y, MARKER_HEIGHT);

    breachMarker.visible = isShown;
    breachMarker.position.set(marker.x, marker.y);

    droneMarker.visible = false;

    for (const drone of current.drones) {
      const beside = { x: center.x + 1, y: center.y };

      if (drone.phase === "patching") {
        const at = project(beside.x, beside.y, MARKER_HEIGHT);

        droneMarker.visible = true;
        droneMarker.position.set(at.x, at.y);
      }

      // Drones work from outside the hull: they fly in from beyond the room's outer wall.
      if (drone.phase === "outbound") {
        const progress = 1 - drone.ticksLeft / DRONE_PHASE_TICKS.outbound;
        const outside = outsideHull(room);
        const at = project(
          outside.x + (beside.x - outside.x) * progress,
          outside.y + (beside.y - outside.y) * progress,
          MARKER_HEIGHT,
        );

        droneMarker.visible = true;
        droneMarker.position.set(at.x, at.y);
      }
    }
  }

  function drawCrew(previous: Watch, current: Watch, alpha: number) {
    const before = new Map<CrewId, CrewMember>();

    for (const member of previous.crew) {
      before.set(member.id, member);
    }

    for (const member of current.crew) {
      let marker = crewMarkers.get(member.id);

      if (marker === undefined) {
        marker = new Graphics({ eventMode: "none" });
        crewMarkers.set(member.id, marker);
        standingLayer.addChild(marker);
      }

      drawCrewMarker(marker, member.alive);

      const from = before.get(member.id) ?? member;
      const x = from.x + (member.x - from.x) * alpha;
      const y = from.y + (member.y - from.y) * alpha;
      const feet = project(x, y);

      marker.position.set(feet.x, feet.y);
      marker.scale.set(scaleAt(y));
      // In front of a wall whose centre line they stand on: routes run from
      // door to door, along the wall between them.
      marker.zIndex = y + WALL_THICKNESS / 2 + 0.001;
    }
  }

  return {
    draw(previous, current, alpha) {
      drawRooms(current);
      drawBays(current);
      drawDoors(current);
      drawBreach(current);
      drawCrew(previous, current, alpha);
    },
    destroy() {
      app.renderer.off("resize", fit);
      view.destroy({ children: true });
    },
  };
}

function drawCrewMarker(marker: Graphics, isAlive: boolean) {
  marker.clear();

  if (isAlive) {
    marker.ellipse(0, 0, 7, 3).fill({ color: 0x000000, alpha: 0.35 });
    marker
      .roundRect(-6, -24, 12, 24, 6)
      .fill(COLORS.crew)
      .stroke({ color: COLORS.crewOutline, width: 1.5 });

    return;
  }

  // Lying on the floor.
  marker.moveTo(-6, -3).lineTo(6, 3).moveTo(6, -3).lineTo(-6, 3);
  marker.stroke({ color: COLORS.dead, width: 2 });
}

function drawBox(
  graphics: Graphics,
  box: ProjectedBox,
  colors: { top: number; south: number; side: number },
) {
  if (box.side !== null) {
    graphics.poly(box.side).fill(colors.side);
  }

  graphics.poly(box.south).fill(colors.south);
  graphics.poly(box.top).fill(colors.top);
}

// A dark plate behind a module's name: the roof colours are too light, and a
// dimmed roof too dark, for the label alone. It takes no clicks; the body does.
function labelPlate(label: Text): Graphics {
  return new Graphics({ eventMode: "none" })
    .roundRect(
      label.x - LABEL_PADDING,
      label.y - LABEL_PADDING,
      label.width + LABEL_PADDING * 2,
      label.height + LABEL_PADDING * 2,
      3,
    )
    .fill(COLORS.bayFloor);
}

function bayLabel(text: string, at: { x: number; y: number }): Text {
  const label = new Text({
    text,
    eventMode: "none",
    style: { fill: COLORS.label, fontFamily: "monospace", fontSize: 13, letterSpacing: 0.7 },
  });

  label.position.set(at.x, at.y);

  return label;
}

// Diagonal lines across a bay being built, one a tile apart.
function hatch(graphics: Graphics, layout: BayLayout) {
  const { x, y, width, height: depth } = layout;

  for (let offset = 1 - depth; offset < width; offset += 1) {
    const start = project(x + Math.max(0, offset), y + Math.max(0, -offset));
    const end = project(x + Math.min(width, offset + depth), y + Math.min(depth, width - offset));

    graphics.moveTo(start.x, start.y).lineTo(end.x, end.y);
  }

  graphics.stroke({ color: COLORS.bayHatch, width: 1.5 });
}

function bayRect(bay: BayLayout): { x: number; y: number; width: number; depth: number } {
  return { x: bay.x, y: bay.y, width: bay.width, depth: bay.height };
}

function roomRect(room: RoomLayout): { x: number; y: number; width: number; depth: number } {
  return { x: room.x, y: room.y, width: room.width, depth: room.height };
}

function roomCenter(room: RoomLayout): { x: number; y: number } {
  return { x: room.x + room.width / 2, y: room.y + room.height / 2 };
}

// A point just beyond the room's outer wall (north of the north row, south of
// the south row), in tiles.
function outsideHull(room: RoomLayout): { x: number; y: number } {
  const center = roomCenter(room);
  const isNorthRow = room.y === DECK_EXTENT.y;

  if (isNorthRow) {
    return { x: center.x, y: DECK_EXTENT.y - HULL_GAP };
  }

  return { x: center.x, y: DECK_EXTENT.y + DECK_EXTENT.depth + HULL_GAP };
}

// A wall runs along every edge of every room; doors leave a gap in it. Walls
// on one line are merged into one run, so a wall two rooms share is drawn once
// and no seam shows where their walls meet. Walls come from the rooms alone,
// not from the deck's extent, so whatever else the frame takes in doesn't move
// them. `depth` orders a piece among the standing things.
function walls(): { box: DeckBox; depth: number }[] {
  const eastWestRuns = new Map<number, [number, number][]>();
  const northSouthRuns = new Map<number, [number, number][]>();
  const half = WALL_THICKNESS / 2;

  function addRun(runs: Map<number, [number, number][]>, line: number, from: number, to: number) {
    const spans = runs.get(line) ?? [];

    spans.push([from, to]);
    runs.set(line, spans);
  }

  for (const room of Object.values(DECK.rooms)) {
    const east = room.x + room.width;
    const south = room.y + room.height;

    addRun(eastWestRuns, room.y, room.x, east);
    addRun(eastWestRuns, south, room.x, east);
    addRun(northSouthRuns, room.x, room.y, south);
    addRun(northSouthRuns, east, room.y, south);
  }

  const pieces: { box: DeckBox; depth: number }[] = [];

  // East-west walls reach half their thickness past each end, to close the corners.
  for (const [y, spans] of eastWestRuns) {
    for (const [from, to] of mergeSpans(spans)) {
      for (const [start, end] of gapsForDoors(from - half, to + half, doorsAcross(y))) {
        pieces.push({
          box: {
            x: start,
            y: y - half,
            width: end - start,
            depth: WALL_THICKNESS,
            height: WALL_HEIGHT,
          },
          depth: y + half,
        });
      }
    }
  }

  // A north-south wall spans many depths; it goes behind whatever stands
  // south of its north end, so crew beside it stay in view.
  for (const [x, spans] of northSouthRuns) {
    for (const [from, to] of mergeSpans(spans)) {
      for (const [start, end] of gapsForDoors(from, to, doorsAlong(x))) {
        pieces.push({
          box: {
            x: x - half,
            y: start,
            width: WALL_THICKNESS,
            depth: end - start,
            height: WALL_HEIGHT,
          },
          depth: start,
        });
      }
    }
  }

  return pieces;
}

// Joins spans on one line that touch or overlap.
function mergeSpans(spans: [number, number][]): [number, number][] {
  const sorted = [...spans].sort((first, second) => first[0] - second[0]);
  const merged: [number, number][] = [];

  for (const [from, to] of sorted) {
    const last = merged[merged.length - 1];
    const isJoined = last !== undefined && from <= last[1];

    if (isJoined) {
      last[1] = Math.max(last[1], to);

      continue;
    }

    merged.push([from, to]);
  }

  return merged;
}

// Where the doors in the east-west wall at `y` sit along it.
function doorsAcross(y: number): number[] {
  const positions: number[] = [];

  for (const door of Object.values(DECK.doors)) {
    if (!isOnNorthSouthWall(door) && door.y === y) {
      positions.push(door.x);
    }
  }

  return positions;
}

// Where the doors in the north-south wall at `x` sit along it.
function doorsAlong(x: number): number[] {
  const positions: number[] = [];

  for (const door of Object.values(DECK.doors)) {
    if (isOnNorthSouthWall(door) && door.x === x) {
      positions.push(door.y);
    }
  }

  return positions;
}

// A door between two rooms side by side sits in a north-south wall.
function isOnNorthSouthWall(door: DoorLayout): boolean {
  return DECK.rooms[door.rooms[0]].y === DECK.rooms[door.rooms[1]].y;
}

// The spans of [from, to] left once a door's width is cut out around each position.
function gapsForDoors(from: number, to: number, positions: number[]): [number, number][] {
  const spans: [number, number][] = [];
  let start = from;

  for (const position of [...positions].sort((first, second) => first - second)) {
    const isInside = position > from && position < to;

    if (!isInside) {
      continue;
    }

    spans.push([start, position - DOOR_HALF_WIDTH]);
    start = position + DOOR_HALF_WIDTH;
  }

  spans.push([start, to]);

  return spans;
}

// A door fills its gap in the wall.
function doorBox(door: DoorLayout): DeckBox {
  const half = WALL_THICKNESS / 2;

  if (isOnNorthSouthWall(door)) {
    return {
      x: door.x - half,
      y: door.y - DOOR_HALF_WIDTH,
      width: WALL_THICKNESS,
      depth: DOOR_HALF_WIDTH * 2,
      height: WALL_HEIGHT,
    };
  }

  return {
    x: door.x - DOOR_HALF_WIDTH,
    y: door.y - half,
    width: DOOR_HALF_WIDTH * 2,
    depth: WALL_THICKNESS,
    height: WALL_HEIGHT,
  };
}

// The door's box grown across its wall and upward, so a thin door stays easy
// to hit from the floor on either side; not along the wall, which is wall.
function doorReach(door: DoorLayout, shape: DeckBox): DeckBox {
  const height = shape.height + DOOR_HIT_PADDING;

  if (isOnNorthSouthWall(door)) {
    return {
      ...shape,
      x: shape.x - DOOR_HIT_PADDING,
      width: shape.width + DOOR_HIT_PADDING * 2,
      height,
    };
  }

  return {
    ...shape,
    y: shape.y - DOOR_HIT_PADDING,
    depth: shape.depth + DOOR_HIT_PADDING * 2,
    height,
  };
}

// The whole deck with its walls and bays, and the room an outbound drone needs
// beyond the north and south hulls.
function deckOutline(): number[] {
  const deck = projectBox({
    x: DECK_EXTENT.x,
    y: DECK_EXTENT.y - HULL_GAP,
    width: DECK_EXTENT.width,
    depth: DECK_EXTENT.depth + HULL_GAP * 2,
    height: MARKER_HEIGHT + WALL_HEIGHT,
  });

  return deck.outline;
}

// `from` at t = 0, `to` at t = 1, channel by channel.
function mixColor(from: number, to: number, t: number): number {
  let mixed = 0;

  for (const shift of [16, 8, 0]) {
    const start = (from >> shift) & 0xff;
    const end = (to >> shift) & 0xff;

    mixed |= Math.round(start + (end - start) * t) << shift;
  }

  return mixed;
}
