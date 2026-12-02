import {
  Container,
  Graphics,
  Rectangle,
  Text,
  type Application,
  type FederatedPointerEvent,
} from "pixi.js";

import {
  breachStatus,
  DECK,
  DRONE_PHASE_TICKS,
  isRoomPowered,
  type Command,
  type CrewId,
  type CrewMember,
  type RoomLayout,
  type Watch,
} from "../sim";

// The deck in placeholder shapes, seen from above with a 3/4 tilt: depth is
// squashed and every room shows a strip of its front wall. Deck tiles map to
// local units here; the whole view is scaled to fit the stage.

const TILE = 40;
const DEPTH = 0.7;
const ROW = TILE * DEPTH;
const WALL = TILE * 0.4;
const DECK_TILES_WIDE = 24;
const DECK_TILES_DEEP = 10;
const DECK_WIDTH = DECK_TILES_WIDE * TILE;
const DECK_HEIGHT = DECK_TILES_DEEP * ROW + WALL;
const MARGIN = 0.08;
// How far outside the hull an outbound drone appears. Scaled, it stays inside
// MARGIN whatever the stage's shape: 20 / 296 of the deck's height is under 8%.
const HULL_GAP = TILE * 0.5;
const PRIMARY_BUTTON = 0;

const COLORS = {
  floorLit: 0x24414b,
  floorDark: 0x171c24,
  floorAirless: 0x5a2328,
  wallLit: 0x142932,
  wallDark: 0x11151c,
  edge: 0x56747d,
  label: 0xc3d1db,
  doorOpen: 0x82ddd0,
  doorClosed: 0xebad6d,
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
  const crewLayer = new Container({ eventMode: "none" });
  const fixtureLayer = new Container();

  view.addChild(floorLayer, crewLayer, fixtureLayer);
  app.stage.addChild(view);

  // Pixi follows pointertap with every button, right-click included.
  function onPrimaryTap(command: Command) {
    return (event: FederatedPointerEvent) => {
      if (event.button === PRIMARY_BUTTON) {
        handlers.onCommand(command);
      }
    };
  }

  function fit() {
    const { width, height } = app.screen;
    const scale = Math.min(
      (width * (1 - MARGIN * 2)) / DECK_WIDTH,
      (height * (1 - MARGIN * 2)) / DECK_HEIGHT,
    );

    view.scale.set(scale);
    view.position.set((width - DECK_WIDTH * scale) / 2, (height - DECK_HEIGHT * scale) / 2);
  }

  fit();
  app.renderer.on("resize", fit);

  const rooms = Object.values(DECK.rooms).map((room) => {
    const floor = new Graphics({ eventMode: "static", cursor: "pointer" });

    // The floor and its front wall strip, which overhangs the room in front.
    floor.hitArea = new Rectangle(
      room.x * TILE,
      room.y * ROW,
      room.width * TILE,
      room.height * ROW + WALL,
    );
    floor.on("pointertap", onPrimaryTap({ type: "toggleRoomPower", roomId: room.id }));

    const label = new Text({
      text: room.id,
      eventMode: "none",
      style: { fill: COLORS.label, fontFamily: "monospace", fontSize: 13, letterSpacing: 0.7 },
    });

    // Below the strip of the room behind, which overhangs this floor's edge.
    label.position.set(room.x * TILE + 12, room.y * ROW + WALL + 6);

    return { room, floor, label };
  });

  // Each floor's front wall strip overhangs the edge of the floor in front of
  // it, so floors go on from the front row back: the strip is drawn, and hit,
  // over that floor.
  const frontToBack = [...rooms].sort((first, second) => second.room.y - first.room.y);

  for (const { floor } of frontToBack) {
    floorLayer.addChild(floor);
  }

  // Labels over every floor, so no wall strip hides one.
  for (const { label } of rooms) {
    floorLayer.addChild(label);
  }

  const doors = Object.values(DECK.doors).map((door) => {
    // The only door on a vertical wall joins two rooms side by side.
    const isOnVerticalWall = DECK.rooms[door.rooms[0]].y === DECK.rooms[door.rooms[1]].y;
    const bar = new Graphics({ eventMode: "static", cursor: "pointer" });

    bar.position.set(door.x * TILE, door.y * ROW);
    bar.hitArea = new Rectangle(-16, -14, 32, 28);
    bar.on("pointertap", onPrimaryTap({ type: "toggleDoor", doorId: door.id }));
    fixtureLayer.addChild(bar);

    return { door, bar, isOnVerticalWall };
  });

  const breachMarker = new Graphics({ eventMode: "static", cursor: "pointer", visible: false });

  breachMarker.circle(0, 0, 14).fill(COLORS.breach).stroke({ color: COLORS.breachRing, width: 2 });
  breachMarker.rect(-1.5, -7, 3, 8).rect(-1.5, 4, 3, 3).fill(COLORS.breachMark);
  breachMarker.on("pointertap", onPrimaryTap({ type: "dispatchDrone" }));

  const droneMarker = new Graphics({ eventMode: "none", visible: false });

  droneMarker.poly([0, -8, 8, 0, 0, 8, -8, 0]).fill(COLORS.drone);
  fixtureLayer.addChild(breachMarker, droneMarker);

  const crewMarkers = new Map<CrewId, Graphics>();

  function drawRooms(current: Watch) {
    for (const { room, floor } of rooms) {
      const isPowered = isRoomPowered(current, room.id);
      const pressure = Math.min(1, current.rooms[room.id].air / (room.width * room.height));
      let floorColor = COLORS.floorDark;
      let wallColor = COLORS.wallDark;

      if (isPowered) {
        floorColor = COLORS.floorLit;
        wallColor = COLORS.wallLit;
      }

      const x = room.x * TILE;
      const y = room.y * ROW;
      const width = room.width * TILE;
      const depth = room.height * ROW;

      floor.clear();
      floor.rect(x, y + depth, width, WALL).fill(wallColor);
      floor
        .rect(x, y, width, depth)
        .fill(mixColor(COLORS.floorAirless, floorColor, pressure))
        .stroke({ color: COLORS.edge, width: 1.5 });
    }
  }

  function drawDoors(current: Watch) {
    for (const { door, bar, isOnVerticalWall } of doors) {
      const isOpen = current.doors[door.id].open;

      bar.clear();

      if (isOnVerticalWall) {
        bar.roundRect(-5, -12, 10, 24, 2);
      } else {
        bar.roundRect(-13, -5, 26, 10, 2);
      }

      // Open doors are hollow, closed ones solid, so the state reads without colour.
      if (isOpen) {
        bar.fill(COLORS.doorOutline).stroke({ color: COLORS.doorOpen, width: 2.5 });
      } else {
        bar.fill(COLORS.doorClosed).stroke({ color: COLORS.doorOutline, width: 1.5 });
      }
    }
  }

  function drawBreach(current: Watch) {
    const status = breachStatus(current);
    const room = DECK.rooms[current.breach.roomId];
    const center = roomCenter(room);
    const isShown = status === "venting" || status === "sealed";

    breachMarker.visible = isShown;
    breachMarker.position.set(center.x, center.y);

    droneMarker.visible = false;

    for (const drone of current.drones) {
      const beside = { x: center.x + TILE * 0.8, y: center.y };

      if (drone.phase === "patching") {
        droneMarker.visible = true;
        droneMarker.position.set(beside.x, beside.y);
      }

      // Drones work from outside the hull: they fly in from beyond the room's outer wall.
      if (drone.phase === "outbound") {
        const progress = 1 - drone.ticksLeft / DRONE_PHASE_TICKS.outbound;
        const outside = outsideHull(room);

        droneMarker.visible = true;
        droneMarker.position.set(
          outside.x + (beside.x - outside.x) * progress,
          outside.y + (beside.y - outside.y) * progress,
        );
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
        marker = new Graphics();
        crewMarkers.set(member.id, marker);
        crewLayer.addChild(marker);
      }

      const from = before.get(member.id) ?? member;
      const x = from.x + (member.x - from.x) * alpha;
      const y = from.y + (member.y - from.y) * alpha;

      marker.clear();

      if (member.alive) {
        marker.circle(0, 0, 5).fill(COLORS.crew).stroke({ color: COLORS.crewOutline, width: 1.5 });
      } else {
        marker.moveTo(-4, -4).lineTo(4, 4).moveTo(4, -4).lineTo(-4, 4);
        marker.stroke({ color: COLORS.dead, width: 2 });
      }

      marker.position.set(x * TILE, y * ROW);
    }
  }

  return {
    draw(previous, current, alpha) {
      drawRooms(current);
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

function roomCenter(room: RoomLayout): { x: number; y: number } {
  return { x: (room.x + room.width / 2) * TILE, y: (room.y + room.height / 2) * ROW };
}

// A point just beyond the room's outer wall (above the top row, below the
// bottom row), close enough to stay inside the stage's margin.
function outsideHull(room: RoomLayout): { x: number; y: number } {
  const center = roomCenter(room);
  const isTopRow = room.y === 0;

  if (isTopRow) {
    return { x: center.x, y: -HULL_GAP };
  }

  return { x: center.x, y: DECK_HEIGHT + HULL_GAP };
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
