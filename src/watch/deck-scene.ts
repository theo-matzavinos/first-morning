import {
  Container,
  Graphics,
  Polygon,
  Text,
  type Application,
  type FederatedPointerEvent,
} from "pixi.js";

import {
  AIRLOCK,
  BAYS,
  breachStatus,
  canCoverTeam,
  canSwitchModule,
  canSwitchRoom,
  DECK,
  DRONE_PHASE_TICKS,
  formatCryoBank,
  isModulePowered,
  isOutside,
  isRoomPowered,
  SITE,
  STARTING_SLEEPERS,
  TASK_KINDS,
  type Bay,
  type BayId,
  type BayLayout,
  type Command,
  type CrewId,
  type CrewMember,
  type CryoBank,
  type DoorLayout,
  type Drone,
  type DroneId,
  type ModuleKind,
  type RoomId,
  type RoomLayout,
  type Task,
  type TaskId,
  type TargetKind,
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
import { isPanelTask, taskClock } from "./task-panel";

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
// The target lies beyond the east hull, below the deck's floor level.
const SITE_DEPTH = 0.65;
// A cover drone flies above the work spots.
const COVER_HEIGHT = 0.75;
// Where a covering drone holds, in tiles: above and north-east of the work spots.
const COVER_POST = { x: 29.4, y: 4.2 };
// How long a hazard's ring shows, in ticks.
const HAZARD_RING_TICKS = 15;

// In scene units, before the view is scaled to fit.
const MARKER_RADIUS = 14;
const TASK_RING_RADIUS = 13;
// Tiles between the markers of tasks open in one room.
const TASK_MARKER_GAP = 1.2;
// Tiles a row of task markers keeps from the room's side walls.
const TASK_MARKER_INSET = 0.6;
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
// A module the years built that awaits commissioning: dimmer than switched off.
const AWAITING_TINT = 0x4a4a4a;
const POWERED_TINT = 0xffffff;

const COLORS = {
  floorLit: 0x24414b,
  floorDark: 0x171c24,
  // A room the ray left offline, or one being repaired: darker than switched
  // off, with warm stripes unlike a bay's grey refit hatch.
  floorOffline: 0x101217,
  offlineHatch: 0x68544d,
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
  suit: 0xffcb76,
  tether: 0x82ddd0,
  airlockSill: 0x294952,
  hazard: 0xff8f6b,
  // Tasks (docs/adr/0013): their markers and the ring on crew sent to one.
  task: 0xd8ec74,
  taskTrack: 0x2c3a1f,
  cometTop: 0x416b7d,
  cometEdge: 0x78a4b8,
  cometSide: 0x244656,
  cometSideEdge: 0x375d70,
  cometIce: 0x6493a8,
  wreckTop: 0x6d7378,
  wreckSouth: 0x3e4449,
  wreckSide: 0x30353a,
  wreckPanel: 0x2f4a66,
};

// The cryo vault south of the bays: a sealed fitting outside the room network
// (docs/adr/0002), placed where prototype-2 found it clears the drone lanes and
// keeps the deck's scale. In tiles.
const VAULT = { x: 7.35, y: 15.23, width: 9.3, depth: 3.2, height: 0.62 };
// The struts run north from the vault to the bays' south edge.
const VAULT_STRUT_LENGTH = 1.23;
const VAULT_COLORS = {
  strut: 0x3c5768,
  shell: 0x50687e,
  floor: 0x1b2b3a,
  podCase: 0x7294ad,
  podGlass: 0x73c6df,
  // A pod the ray damaged: amber glass and a crack, so the mark isn't color
  // alone.
  damagedGlass: 0xd08770,
  crack: 0x3a1e12,
  // A repaired pod awaiting its splice (docs/adr/0014): the amber glass and
  // crack stay, with a band across them where it is mended.
  mend: 0xe8e2c8,
  sleeper: 0xc9f0f3,
  emptyCase: 0x4e6378,
  emptyGlass: 0x253444,
  canister: 0x89b8ac,
};

const TARGET_LABELS: Record<TargetKind, string> = {
  comet: "COMET",
  "derelict-probe": "DERELICT PROBE",
  "debris-field": "DEBRIS FIELD",
};

export type DeckScene = {
  draw(previous: Watch, current: Watch, alpha: number): void;
  destroy(): void;
};

// `target` is the watch's kind, read once: null for any other watch, which is
// drawn exactly as before expeditions; a target for an expedition watch, which
// opens the airlock and draws the target, the EVA team and their cover.
// `cryo` is the bank the watch started with: it gives the vault's first drawing
// and the fit's bounds. A live step can change the bank (a pod's splice), so
// later snapshots redraw the vault when its signature changes; its bounds never
// do. A pod alarm only flags a sleeper, which the vault doesn't draw.
export function createDeckScene(
  app: Application,
  handlers: { onCommand: (command: Command) => void },
  target: TargetKind | null,
  cryo: CryoBank,
): DeckScene {
  const view = new Container();
  const floorLayer = new Container();
  // Walls, doors, modules and crew, ordered by how far south they stand (zIndex).
  const standingLayer = new Container({ sortableChildren: true });
  // Task markers sit under the breach and drone markers, so the breach marker
  // that takes a click always shows on top.
  const taskLayer = new Container();
  const markerLayer = new Container();

  view.addChild(floorLayer, standingLayer, taskLayer, markerLayer);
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

  // Only an expedition watch's frame takes in the target; the camera is unchanged.
  if (target !== null) {
    sceneBounds.enlarge(new Polygon(siteBox().outline).getBounds());
  }

  // A live step can change the bank mid-watch (a pod's splice), so the vault
  // redraws whenever its signature does; its bounds never change.
  let vault = drawCryoVault(cryo);
  let vaultDrawn = vaultSignature(cryo);

  standingLayer.addChild(vault);
  sceneBounds.enlarge(vault.getLocalBounds().rectangle);

  function drawVault(current: Watch) {
    const signature = vaultSignature(current.cryo);

    if (signature === vaultDrawn) {
      return;
    }

    vaultDrawn = signature;
    vault.destroy({ children: true });
    vault = drawCryoVault(current.cryo);
    standingLayer.addChild(vault);
  }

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

  // The rooms with no power switch, as last drawn; constant within a watch.
  const switchless = new Set<RoomId>();

  // A wall hides whatever stands behind it, a door included, so it takes the
  // click itself and hands it to the room that owns that point, as if the wall
  // were part of the room's box.
  for (const wall of walls(target !== null)) {
    const box = projectBox(wall.box);
    const graphics = new Graphics({ eventMode: "static", cursor: "pointer", zIndex: wall.depth });

    drawBox(graphics, box, { top: COLORS.wallTop, south: COLORS.wallSouth, side: COLORS.wallSide });
    graphics.hitArea = new Polygon(box.outline);
    // Like the floor, it promises a switch only where its room has one.
    graphics.on("pointermove", (event: FederatedPointerEvent) => {
      const at = event.getLocalPosition(floorLayer);
      const room = roomAt(at.x, at.y);
      let cursor = "pointer";

      if (room !== undefined && switchless.has(room.id)) {
        cursor = "default";
      }

      graphics.cursor = cursor;
    });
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

  let drawExpedition: ((previous: Watch, current: Watch, alpha: number) => void) | undefined;

  if (target !== null) {
    drawExpedition = addExpedition(
      { floor: floorLayer, standing: standingLayer, marker: markerLayer },
      target,
      onPrimaryTap({ type: "coverTeam" }),
    );
  }

  const crewMarkers = new Map<CrewId, Graphics>();
  const taskMarkers = new Map<TaskId, { marker: Graphics; label: Text }>();
  // The snapshot's tasks last drawn: frames between ticks redraw nothing.
  let drawnTasks: readonly Task[] | null = null;
  // The modules with a power switch, redrawn as it moves.
  const switchable = new Map<BayId, Graphics>();
  // Each bay as last drawn: its signature and what was added for it. A live
  // step can change a bay mid-watch (a commission), and every snapshot is a
  // fresh copy, so a bay is redrawn when its value changes, not its identity.
  const drawnBays = new Map<BayId, { signature: string; parts: Container[] }>();

  function addBay(layout: BayLayout, bay: Bay, current: Watch): Container[] {
    if (bay.status === "built") {
      return [addModule(layout, bay.module, canSwitchModule(current, layout.id), false)];
    }

    // Commissioned in a watch, it works; until then it stands dimmed, its
    // label saying why, and takes no switch.
    if (bay.status === "awaiting-commission") {
      return [addModule(layout, bay.module, false, true)];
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

    const label = bayLabel(text, project(layout.x + 0.3, layout.y + 0.3));

    floorLayer.addChild(floor, label);

    return [floor, label];
  }

  // Hit wherever the box is painted, its outline stroke and corners included:
  // the body takes the hit and the tap bubbles to the fitting. A module with a
  // switch toggles it; a school, a vault or a module awaiting commissioning
  // takes the click and does nothing, so it never falls to the wall behind.
  function addModule(
    layout: BayLayout,
    module: ModuleKind,
    hasSwitch: boolean,
    isAwaiting: boolean,
  ): Container {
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

    let text: string = module;

    if (isAwaiting) {
      body.tint = AWAITING_TINT;
      text = `${module} · awaits commissioning`;
    }

    const corner = project(
      layout.x + MODULE_SIDE_GAP + 0.3,
      layout.y + MODULE_INSET + 0.3,
      MODULE_HEIGHT,
    );

    const label = bayLabel(text, corner);

    fitting.addChild(body, labelPlate(label), label);
    standingLayer.addChild(fitting);

    return fitting;
  }

  function drawBays(current: Watch) {
    for (const layout of Object.values(BAYS)) {
      const bay = current.bays[layout.id];
      const signature = baySignature(bay);
      const drawn = drawnBays.get(layout.id);

      if (drawn?.signature === signature) {
        continue;
      }

      for (const part of drawn?.parts ?? []) {
        part.destroy({ children: true });
      }

      switchable.delete(layout.id);
      drawnBays.set(layout.id, { signature, parts: addBay(layout, bay, current) });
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
      const hasSwitch = canSwitchRoom(current, room.id);

      if (hasSwitch) {
        switchless.delete(room.id);
      } else {
        switchless.add(room.id);
      }

      const pressure = Math.min(1, current.rooms[room.id].air / (room.width * room.height));
      let floorColor = COLORS.floorDark;

      if (!hasSwitch) {
        floorColor = COLORS.floorOffline;
      } else if (isPowered) {
        floorColor = COLORS.floorLit;
      }

      floor.clear();
      floor
        .poly(quad)
        .fill(mixColor(COLORS.floorAirless, floorColor, pressure))
        .stroke({ color: COLORS.edge, width: 1.5 });

      // Its taps reach issue, which refuses them; the cursor doesn't promise one.
      if (hasSwitch) {
        floor.cursor = "pointer";
      } else {
        floor.cursor = "default";
        hatch(floor, room, { color: COLORS.offlineHatch, width: 3 });
      }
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
    if (current.breach === null) {
      breachMarker.visible = false;
      droneMarker.visible = false;

      return;
    }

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

  // A marker at each open task's spot, display only: a diamond, a ring that
  // empties as the clock runs (fills with work without a clock) and the time
  // left. Tasks open in one room stand side by side (taskMarkerSpots).
  function drawTasks(current: Watch) {
    if (current.tasks === drawnTasks) {
      return;
    }

    drawnTasks = current.tasks;

    const spots = taskMarkerSpots(current.tasks);

    for (const task of current.tasks) {
      let entry = taskMarkers.get(task.id);

      if (entry === undefined) {
        entry = {
          marker: new Graphics({ eventMode: "none" }),
          label: new Text({
            text: "",
            eventMode: "none",
            anchor: { x: 0.5, y: 0 },
            style: { fill: COLORS.task, fontFamily: "monospace", fontSize: 12 },
          }),
        };
        taskMarkers.set(task.id, entry);
        taskLayer.addChild(entry.marker, entry.label);
      }

      const spot = spots.get(task.id);

      entry.marker.visible = spot !== undefined;
      entry.label.visible = spot !== undefined;

      if (spot === undefined) {
        continue;
      }

      const at = project(spot.x, spot.y, MARKER_HEIGHT);
      const line = taskClock(task);

      drawTaskMarker(entry.marker, taskShare(task));
      entry.marker.position.set(at.x, at.y);
      entry.label.text = line.clock ?? "";
      entry.label.style.fill = line.isShort ? COLORS.breachRing : COLORS.task;
      entry.label.position.set(at.x, at.y + TASK_RING_RADIUS + 3);
    }
  }

  function drawCrew(previous: Watch, current: Watch, alpha: number) {
    const before = new Map<CrewId, CrewMember>();

    for (const member of previous.crew) {
      before.set(member.id, member);
    }

    // A kind's hook may remove a member's record (docs/adr/0013); their figure
    // goes with it.
    pruneMarkers(
      crewMarkers,
      current.crew.map((member) => member.id),
    );

    for (const member of current.crew) {
      let marker = crewMarkers.get(member.id);

      if (marker === undefined) {
        marker = new Graphics({ eventMode: "none" });
        crewMarkers.set(member.id, marker);
        standingLayer.addChild(marker);
      }

      // A member sent on EVA wears a suit from the moment they head for the airlock.
      drawCrewMarker(
        marker,
        member.alive,
        member.eva === null ? COLORS.crew : COLORS.suit,
        member.task !== null,
      );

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
      drawVault(current);
      drawDoors(current);
      drawBreach(current);
      drawTasks(current);
      drawExpedition?.(previous, current, alpha);
      drawCrew(previous, current, alpha);
    },
    destroy() {
      app.renderer.off("resize", fit);
      view.destroy({ children: true });
    },
  };
}

// What a bay's drawing depends on: equal for equal bays, whichever snapshot
// they come from.
export function baySignature(bay: Bay): string {
  if (bay.status === "empty") {
    return "empty";
  }

  if (bay.status === "refitting") {
    return `refitting:${bay.module}:${bay.progress}`;
  }

  return `${bay.status}:${bay.module}`;
}

// What the vault's drawing depends on: which pods hold a sleeper, each pod's
// condition, and the embryos on its label.
export function vaultSignature(cryo: CryoBank): string {
  const pods = cryo.sleepers.map((sleeper) => `${sleeper.id}:${sleeper.pod}`);

  return `${pods.join(",")}|${cryo.embryos}`;
}

type Layers = { floor: Container; standing: Container; marker: Container };

// The expedition watch's own pieces: the open airlock, the target (shown once
// it is in range, and clicked to send cover), tethers to everyone outside, a
// marker for each drone out covering, and a ring wherever a hazard strikes.
// Returns the per-frame draw.
function addExpedition(
  layers: Layers,
  target: TargetKind,
  onTargetTap: (event: FederatedPointerEvent) => void,
): (previous: Watch, current: Watch, alpha: number) => void {
  addAirlock(layers);

  const site = new Container({ eventMode: "none", visible: false });

  site.addChild(
    drawTarget(target),
    bayLabel(TARGET_LABELS[target], project(SITE.x + 1.4, SITE.y + 0.4)),
  );
  layers.floor.addChild(site);

  // Above everything, like the breach marker: the target takes the click.
  const hit = new Container({
    eventMode: "none",
    cursor: "pointer",
    hitArea: new Polygon(siteBox().outline),
  });

  hit.on("pointertap", onTargetTap);
  layers.marker.addChild(hit);

  const tethers = new Graphics({ eventMode: "none" });
  const rings = new Graphics({ eventMode: "none" });
  const covers = new Map<DroneId, Graphics>();

  layers.floor.addChild(tethers);
  layers.marker.addChild(rings);

  return (previous, current, alpha) => {
    const expedition = current.expedition;

    if (expedition === null) {
      return;
    }

    const isInRange = current.tick >= expedition.inRangeTick;

    site.visible = isInRange;
    // The target offers the click only when Cover would go, like the sidebar's button.
    hit.eventMode = isInRange && canCoverTeam(current) ? "static" : "none";

    const before = new Map<CrewId, CrewMember>();

    for (const member of previous.crew) {
      before.set(member.id, member);
    }

    // Where each member stands this frame, interpolated like the crew markers.
    const at = new Map<string, { x: number; y: number; z: number }>();

    tethers.clear();

    for (const member of current.crew) {
      const from = before.get(member.id) ?? member;
      const x = from.x + (member.x - from.x) * alpha;
      const y = from.y + (member.y - from.y) * alpha;

      at.set(member.id, { x, y, z: MARKER_HEIGHT });

      if (!member.alive || !isOutside(member)) {
        continue;
      }

      const port = project(AIRLOCK.x, AIRLOCK.y);
      const feet = project(x, y);

      tethers.moveTo(port.x, port.y).lineTo(feet.x, feet.y);
    }

    tethers.stroke({ color: COLORS.tether, alpha: 0.55, width: 1.5 });

    for (const drone of current.drones) {
      let marker = covers.get(drone.id);

      if (marker === undefined) {
        marker = new Graphics({ eventMode: "none" });
        marker
          .poly([0, -8, 8, 0, 0, 8, -8, 0])
          .fill(COLORS.drone)
          .stroke({ color: COLORS.crewOutline, width: 1.5 });
        covers.set(drone.id, marker);
        layers.marker.addChild(marker);
      }

      const position = coverPosition(drone);

      marker.visible = position !== null;

      if (position !== null) {
        const point = project(position.x, position.y, COVER_HEIGHT);

        marker.position.set(point.x, point.y);
        at.set(drone.id, { ...position, z: COVER_HEIGHT });
      }
    }

    rings.clear();

    for (const hazard of expedition.hazards) {
      const age = current.tick + alpha - hazard.tick;
      const struck = at.get(hazard.struck);

      if (age < 0 || age > HAZARD_RING_TICKS || struck === undefined) {
        continue;
      }

      const progress = age / HAZARD_RING_TICKS;
      const point = project(struck.x, struck.y, struck.z);

      rings
        .circle(point.x, point.y, 6 + progress * 14)
        .stroke({ color: COLORS.hazard, width: 2.5, alpha: 1 - progress });
    }
  };
}

// Where a covering drone is: flying out from the airlock to its post above the
// work spots, holding there, or flying back. A fixed post, so a drone never
// jumps when someone joins or leaves the team. Null for a drone not covering.
function coverPosition(drone: Drone): { x: number; y: number } | null {
  if (drone.task !== "cover" || drone.phase === "docked") {
    return null;
  }

  let progress = 1;

  if (drone.phase === "outbound") {
    progress = 1 - drone.ticksLeft / DRONE_PHASE_TICKS.outbound;
  } else if (drone.phase === "returning") {
    progress = drone.ticksLeft / DRONE_PHASE_TICKS.returning;
  }

  return {
    x: AIRLOCK.x + (COVER_POST.x - AIRLOCK.x) * progress,
    y: AIRLOCK.y + (COVER_POST.y - AIRLOCK.y) * progress,
  };
}

// The site's box, from below the deck's floor to marker height above it.
function siteBox(): ProjectedBox {
  return projectBox({
    x: SITE.x,
    y: SITE.y,
    z: -SITE_DEPTH,
    width: SITE.width,
    depth: SITE.height,
    height: SITE_DEPTH + MARKER_HEIGHT + WALL_HEIGHT,
  });
}

// The corridor's east wall is open at the airlock (walls() leaves the gap): a
// sill on the floor and two posts, sorted by deck y so crew pass between them.
function addAirlock(layers: Layers) {
  const sill = projectBox({
    x: AIRLOCK.x - 0.3,
    y: AIRLOCK.y - DOOR_HALF_WIDTH,
    width: 0.6,
    depth: DOOR_HALF_WIDTH * 2,
    height: 0,
  });

  layers.floor.addChild(
    new Graphics({ eventMode: "none" })
      .poly(sill.top)
      .fill(COLORS.airlockSill)
      .stroke({ color: COLORS.doorOpen, width: 1.5 }),
  );

  for (const y of [AIRLOCK.y - DOOR_HALF_WIDTH, AIRLOCK.y + DOOR_HALF_WIDTH]) {
    const bottom = project(AIRLOCK.x, y);
    const top = project(AIRLOCK.x, y, WALL_HEIGHT);
    const post = new Graphics({ eventMode: "none", zIndex: y });

    post
      .moveTo(bottom.x, bottom.y)
      .lineTo(top.x, top.y)
      .stroke({ color: COLORS.doorOpen, width: 3 });
    layers.standing.addChild(post);
  }
}

function drawTarget(target: TargetKind): Graphics {
  const graphics = new Graphics({ eventMode: "none" });

  if (target === "comet") {
    drawComet(graphics);
  } else if (target === "derelict-probe") {
    drawProbe(graphics);
  } else {
    drawDebris(graphics);
  }

  return graphics;
}

// An icy body whose top lies at the deck's floor level; the crew stand on it.
function drawComet(graphics: Graphics) {
  const outline = [
    { x: 26.5, y: 4.3 },
    { x: 27.1, y: 3.2 },
    { x: 28.5, y: 2.5 },
    { x: 30.2, y: 2.85 },
    { x: 31, y: 4.15 },
    { x: 30.75, y: 6.5 },
    { x: 29.5, y: 7.5 },
    { x: 27.6, y: 7.1 },
    { x: 26.5, y: 5.85 },
  ];
  const top = outline.map(({ x, y }) => project(x, y));
  const bottom = outline.map(({ x, y }) => project(x, y, -SITE_DEPTH));

  // Only the sides facing the camera show below the top.
  for (const [index, upper] of top.entries()) {
    const next = (index + 1) % top.length;
    const upperNext = top[next];
    const lower = bottom[index];
    const lowerNext = bottom[next];

    if (upperNext === undefined || lower === undefined || lowerNext === undefined) {
      continue;
    }

    const facing =
      (upperNext.x - upper.x) * (lower.y - upper.y) - (upperNext.y - upper.y) * (lower.x - upper.x);

    if (facing < 0) {
      graphics
        .poly([
          upper.x,
          upper.y,
          upperNext.x,
          upperNext.y,
          lowerNext.x,
          lowerNext.y,
          lower.x,
          lower.y,
        ])
        .fill(COLORS.cometSide)
        .stroke({ color: COLORS.cometSideEdge, width: 1 });
    }
  }

  graphics.poly(top).fill(COLORS.cometTop).stroke({ color: COLORS.cometEdge, width: 1.5 });

  for (const [x, y] of [
    [27.7, 4],
    [29.6, 3.8],
    [28.85, 6.65],
    [30.3, 5.7],
  ] as const) {
    graphics
      .poly([project(x - 0.45, y), project(x + 0.2, y - 0.22), project(x + 0.38, y + 0.12)])
      .fill(COLORS.cometIce);
  }
}

// A dead probe's hull north of the work spots, with a solar panel either side.
function drawProbe(graphics: Graphics) {
  for (const panel of [
    { x: 26.7, y: 3.2 },
    { x: 30.5, y: 3.2 },
  ]) {
    graphics
      .poly(projectBox({ ...panel, z: 0.3, width: 0.9, depth: 0.9, height: 0 }).top)
      .fill(COLORS.wreckPanel)
      .stroke({ color: COLORS.edge, width: 1 });
  }

  drawBox(graphics, projectBox({ x: 27.6, y: 2.9, z: -0.3, width: 2.9, depth: 1.4, height: 1.1 }), {
    top: COLORS.wreckTop,
    south: COLORS.wreckSouth,
    side: COLORS.wreckSide,
  });
}

// Scattered wreckage around the work spots, none on them.
function drawDebris(graphics: Graphics) {
  for (const piece of [
    { x: 26.9, y: 3.0, width: 0.6, depth: 0.5, height: 0.3 },
    { x: 28.6, y: 2.7, width: 0.9, depth: 0.6, height: 0.45 },
    { x: 30.2, y: 3.6, width: 0.5, depth: 0.7, height: 0.35 },
    { x: 27.0, y: 5.3, width: 0.45, depth: 0.45, height: 0.25 },
    { x: 30.3, y: 6.3, width: 0.7, depth: 0.5, height: 0.4 },
    { x: 29.0, y: 6.9, width: 0.5, depth: 0.4, height: 0.2 },
    { x: 26.8, y: 6.8, width: 0.6, depth: 0.5, height: 0.3 },
  ]) {
    drawBox(graphics, projectBox({ ...piece, z: -0.2 }), {
      top: COLORS.wreckTop,
      south: COLORS.wreckSouth,
      side: COLORS.wreckSide,
    });
  }
}

// Where each open task's marker stands, in tiles (none for the breach, which
// has its own red marker): at its own spot when it is
// the only one open in its room. Otherwise the room's open tasks stand in a row
// at their spots' mean y (so a marker can sit up to a room's depth from its
// spot's y), in their spots' side-to-side order (list order for a
// tie), each at its own x unless a neighbour is nearer than the gap. The gap
// shrinks for a row too long for the room, so every marker's centre stays
// inside the room's walls by TASK_MARKER_INSET and no two centres meet. Once the gap
// falls under about 0.8 tiles (many tasks in one room), neighbouring rings and
// clocks overlap.
export function taskMarkerSpots(tasks: readonly Task[]): Map<TaskId, { x: number; y: number }> {
  const byRoom = new Map<RoomId, Task[]>();

  for (const task of tasks) {
    if (isPanelTask(task) && task.state === "open") {
      byRoom.set(task.roomId, [...(byRoom.get(task.roomId) ?? []), task]);
    }
  }

  const spots = new Map<TaskId, { x: number; y: number }>();

  for (const [roomId, inRoom] of byRoom) {
    const [only] = inRoom;

    if (inRoom.length === 1 && only !== undefined) {
      spots.set(only.id, { x: only.x, y: only.y });

      continue;
    }

    const room = DECK.rooms[roomId];
    const left = room.x + TASK_MARKER_INSET;
    const right = room.x + room.width - TASK_MARKER_INSET;
    const gap = Math.min(TASK_MARKER_GAP, (right - left) / (inRoom.length - 1));
    const meanY = inRoom.reduce((sum, task) => sum + task.y, 0) / inRoom.length;
    const row = inRoom
      .map((task) => ({ id: task.id, x: task.x }))
      .sort((one, other) => one.x - other.x);

    // Push each marker right of the one before it, then back left of the one
    // after it and the east wall.
    let floor = left;

    for (const marker of row) {
      marker.x = Math.max(marker.x, floor);
      floor = marker.x + gap;
    }

    let ceiling = right;

    for (const marker of [...row].reverse()) {
      marker.x = Math.min(marker.x, ceiling);
      ceiling = marker.x - gap;
    }

    for (const marker of row) {
      spots.set(marker.id, { x: marker.x, y: meanY });
    }
  }

  return spots;
}

// Destroys and forgets each marker whose id is not kept.
export function pruneMarkers<Id>(markers: Map<Id, { destroy(): void }>, keep: readonly Id[]): void {
  for (const [id, marker] of markers) {
    if (!keep.includes(id)) {
      marker.destroy();
      markers.delete(id);
    }
  }
}

// The ring around a task's diamond is the share of its clock left, or of its
// work done for a task without a clock.
function taskShare(task: Task): number {
  const kind = TASK_KINDS[task.kind];

  if (task.clock === null || kind.clock === null) {
    return Math.min(1, task.work / kind.work);
  }

  return Math.max(0, task.clock / kind.clock);
}

function drawTaskMarker(marker: Graphics, share: number) {
  const start = -Math.PI / 2;

  marker.clear();
  marker.circle(0, 0, TASK_RING_RADIUS).stroke({ color: COLORS.taskTrack, width: 3 });

  // From a point on the ring, so the arc never starts at the centre.
  if (share > 0) {
    marker
      .moveTo(Math.cos(start) * TASK_RING_RADIUS, Math.sin(start) * TASK_RING_RADIUS)
      .arc(0, 0, TASK_RING_RADIUS, start, start + share * Math.PI * 2)
      .stroke({ color: COLORS.task, width: 3 });
  }

  marker
    .poly([0, -7, 7, 0, 0, 7, -7, 0])
    .fill(COLORS.task)
    .stroke({ color: COLORS.crewOutline, width: 1.5 });
}

// A member on a task stands in a thin ring of the task colour.
function drawCrewMarker(marker: Graphics, isAlive: boolean, color: number, isTasked: boolean) {
  marker.clear();

  if (isAlive) {
    marker.ellipse(0, 0, 7, 3).fill({ color: 0x000000, alpha: 0.35 });

    if (isTasked) {
      marker.ellipse(0, 0, 11, 4.5).stroke({ color: COLORS.task, width: 1.5 });
    }

    marker
      .roundRect(-6, -24, 12, 24, 6)
      .fill(color)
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

// The vault: an open cutaway shell on two struts, one pod per starting sleeper
// in a row (pod n lit while sleeper-n is banked, dark once woken), and the
// embryo store's canisters. It takes no clicks.
function drawCryoVault(cryo: CryoBank): Container {
  const fitting = new Container({ eventMode: "none", zIndex: VAULT.y + VAULT.depth });
  const graphics = new Graphics();

  function part(box: DeckBox, top: number) {
    drawBox(graphics, projectBox({ ...box, x: VAULT.x + box.x, y: VAULT.y + box.y }), {
      top,
      south: mixColor(COLORS.bayFloor, top, 0.35),
      side: mixColor(COLORS.bayFloor, top, 0.6),
    });
  }

  for (const strutX of [0.65, VAULT.width - 1.13]) {
    part(
      { x: strutX, y: -VAULT_STRUT_LENGTH, width: 0.48, depth: VAULT_STRUT_LENGTH, height: 0.16 },
      VAULT_COLORS.strut,
    );
  }

  part(
    { x: 0, y: 0, width: VAULT.width, depth: VAULT.depth, height: VAULT.height },
    VAULT_COLORS.shell,
  );
  part(
    {
      x: 0.13,
      y: 0.13,
      width: VAULT.width - 0.26,
      depth: VAULT.depth - 0.26,
      height: 0,
      z: VAULT.height,
    },
    VAULT_COLORS.floor,
  );

  const banked = new Set(cryo.sleepers.map((sleeper) => sleeper.id));
  const damaged = new Set(
    cryo.sleepers.filter((sleeper) => sleeper.pod !== "sound").map((sleeper) => sleeper.id),
  );
  const mended = new Set(
    cryo.sleepers
      .filter((sleeper) => sleeper.pod === "awaiting-splice")
      .map((sleeper) => sleeper.id),
  );

  for (let number = 1; number <= STARTING_SLEEPERS; number += 1) {
    const podX = 3.5 + (number - 1) * 1.04;
    const podY = 0.81;
    const isBanked = banked.has(`sleeper-${number}`);
    const isDamaged = damaged.has(`sleeper-${number}`);
    let caseColor = VAULT_COLORS.emptyCase;
    let glassColor = VAULT_COLORS.emptyGlass;

    if (isBanked) {
      caseColor = VAULT_COLORS.podCase;
      glassColor = VAULT_COLORS.podGlass;
    }

    if (isDamaged) {
      glassColor = VAULT_COLORS.damagedGlass;
    }

    part({ x: podX, y: podY, width: 0.76, depth: 1.24, height: 0.24, z: VAULT.height }, caseColor);
    part(
      { x: podX + 0.1, y: podY + 0.1, width: 0.56, depth: 0.82, height: 0, z: VAULT.height + 0.24 },
      glassColor,
    );

    if (isBanked) {
      const head = project(VAULT.x + podX + 0.38, VAULT.y + podY + 0.26, VAULT.height + 0.24);
      const shoulders = project(VAULT.x + podX + 0.38, VAULT.y + podY + 0.55, VAULT.height + 0.24);

      graphics.ellipse(head.x, head.y, 3.2, 2.5).fill(VAULT_COLORS.sleeper);
      graphics.ellipse(shoulders.x, shoulders.y, 4.2, 4.4).fill(VAULT_COLORS.sleeper);
    }

    // A crack across the damaged glass, over the sleeper.
    if (isDamaged) {
      const at = (x: number, y: number) =>
        project(VAULT.x + podX + x, VAULT.y + podY + y, VAULT.height + 0.24);
      const start = at(0.18, 0.18);

      graphics.moveTo(start.x, start.y);

      for (const point of [at(0.4, 0.46), at(0.3, 0.6), at(0.58, 0.86)]) {
        graphics.lineTo(point.x, point.y);
      }

      graphics.stroke({ width: 1.4, color: VAULT_COLORS.crack });
    }

    // Repaired, awaiting its splice: a band across the crack.
    if (mended.has(`sleeper-${number}`)) {
      part(
        {
          x: podX + 0.1,
          y: podY + 0.4,
          width: 0.56,
          depth: 0.14,
          height: 0.03,
          z: VAULT.height + 0.24,
        },
        VAULT_COLORS.mend,
      );
    }
  }

  // The embryo store: a rack of canisters, its count on the label.
  const rack = { x: 0.48, y: 2.17 };

  part({ ...rack, width: 2.65, depth: 0.59, height: 0.11, z: VAULT.height }, VAULT_COLORS.strut);

  for (let index = 0; index < 5; index += 1) {
    part(
      {
        x: rack.x + 0.15 + index * 0.49,
        y: rack.y + 0.13,
        width: 0.38,
        depth: 0.33,
        height: 0.24,
        z: VAULT.height + 0.11,
      },
      VAULT_COLORS.canister,
    );
  }

  const label = bayLabel(
    `cryo vault\n${formatCryoBank(cryo, "\n")}`,
    project(VAULT.x + 0.45, VAULT.y + 0.44, VAULT.height),
  );

  fitting.addChild(graphics, labelPlate(label), label);

  return fitting;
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

// Diagonal lines across a bay being built or a room out of order, one a tile
// apart.
function hatch(
  graphics: Graphics,
  layout: Pick<RoomLayout, "x" | "y" | "width" | "height">,
  stroke = { color: COLORS.bayHatch, width: 1.5 },
) {
  const { x, y, width, height: depth } = layout;

  for (let offset = 1 - depth; offset < width; offset += 1) {
    const start = project(x + Math.max(0, offset), y + Math.max(0, -offset));
    const end = project(x + Math.min(width, offset + depth), y + Math.min(depth, width - offset));

    graphics.moveTo(start.x, start.y).lineTo(end.x, end.y);
  }

  graphics.stroke(stroke);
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
// An expedition watch opens the corridor's east wall at the airlock, a gap as
// wide as a door's.
function walls(hasAirlock: boolean): { box: DeckBox; depth: number }[] {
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
    const gaps = doorsAlong(x);

    if (hasAirlock && x === AIRLOCK.x) {
      gaps.push(AIRLOCK.y);
    }

    for (const [from, to] of mergeSpans(spans)) {
      for (const [start, end] of gapsForDoors(from, to, gaps)) {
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
