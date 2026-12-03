# src/sim

The pure-TypeScript watch simulation: no DOM imports, seeded and deterministic. `pnpm build` typechecks it with `tsconfig.sim.json`, which has no DOM lib, so browser globals fail the build. That check doesn't catch imports from pixi.js, Solid or `src/app`; `purity.test.ts` does, along with `Math.random` and clock reads. Owned by skeleton slice 2.

## Use

```ts
import {
  canEndWatch,
  createShip,
  endWatch,
  issue,
  startWatch,
  step,
  TICKS_PER_SECOND,
} from "../sim";

const ship = createShip(seed); // undamaged: 10 crew, full tanks, every door open, every room powered and online
// A run opens on afterTheRay(createShip(seed), seed) instead (# The ray).
let watch = startWatch(ship, seed); // one breach at a seeded room and time (30–90 s in), or an expedition if ship.expedition is set

watch = issue(watch, { type: "toggleDoor", doorId: "galley-hydroponics" }); // a click: applies now, also while paused
watch = step(watch); // one tick; TICKS_PER_SECOND ticks per sim-second

if (canEndWatch(watch)) {
  const next = endWatch(watch); // the Ship for the generation turn
}
```

- `issue` and `step` never change the `Watch` passed in. They return a new one, or the same object when nothing changes (a command that can't apply, a failed watch), so a view can keep the previous snapshot to interpolate.
- Commands: `toggleDoor`, `toggleRoomPower`, `toggleModulePower`, `dispatchDrone`, and in an expedition watch `launchEva`, `coverTeam` and `recall` (# Expeditions). A command that can't apply returns the same object.
- `breachStatus` is `pending`, `venting`, `sealed` (every door of the room closed), `patched` (a drone repaired it) or `none` (an expedition watch). `canEndWatch` is true once it is sealed, patched or none, nobody alive is outside, and the run hasn't failed.
- `watch.failure` is `air-out` (the air reserve is empty) or `crew-dead`; a failed watch no longer changes.
- `DECK` holds the fixed layout in deck tile coordinates: room rectangles and door points.
- A `Ship` carries living crew (stable `crew-<n>` ids from `nextCrewNumber`), resources, room power, door settings, a sealed but unpatched breach, its bays and their power switches, the target chosen for the next watch (`expedition`), whether a probe's record came home (`recoveredRecord`) into the next watch, and the cryo bank (`cryo`: five seeded sleepers, `sleeper-1` to `sleeper-5`, and 40 embryos; src/sim/cryo.ts), rolled after the crew so the crew's draws are unchanged. Each sleeper's `pod` is `"sound"` or `"damaged"` (# The ray). A watch copies the bank as `watch.cryo`, never changes it, and `endWatch` hands it back; the generation turn wakes sleepers, answers failing pods and thaws embryos (src/generation/README.md # The cryo bank). The deck draws it as the cryo vault south of the bays, a damaged pod with amber glass and a crack, outside the room network like a module (docs/adr/0002): no door, air, power or breach.
- Resources are fuel, food, water, the air reserve and feedstock. Feedstock starts at 0 on an undamaged ship and at the ray's 40 salvaged in a run; only EVA crew landing a haul change it in a watch (refits and room repairs spend it in the turn).

## The ray

```ts
import { afterTheRay, canSwitchRoom, createShip, RAY, REPAIR_WORK, startWatch } from "../sim";

const ship = afterTheRay(createShip(seed), seed); // what startRun opens every run on
ship.crew.length; // 5: the first five rolled (crew-1 to crew-5); the cryo bank is createShip's
ship.cryo.sleepers.filter((sleeper) => sleeper.pod === "damaged").length; // 3, from a stream salted off the seed
ship.resources.feedstock; // 40 salvaged
ship.roomCondition.medbay; // { status: "offline" }; hydroponics and archive too, the rest { status: "online" }
ship.systems; // { drive: { status: "damaged" }, navigation: { status: "damaged" } }: blind and coasting until the generation turn restores navigation and repairs the drive
ship.corrupted; // three of ARCHIVE_RECORDS, in archive order, from a stream salted off the seed

const watch = startWatch(ship, watchSeed);
watch.rooms.medbay.powered; // false, whatever ship.roomPower says
canSwitchRoom(watch, "medbay"); // false: toggleRoomPower returns the same watch
```

- `RAY` holds the numbers (5 awake, the three offline rooms, 40 salvage, 3 corrupted, 3 damaged pods). The corrupted records and the damaged pods each come from their own stream, so the opening crew and bank are the undamaged ship's first rolls (every sleeper's `pod` starts `"sound"`; the ray marks three `"damaged"`) and every watch and turn seed is unchanged. The draws within them still differ: five crew draw fewer placements and needs in a watch, and the years roll fewer deaths and lessons.
- `RoomCondition` (src/sim/rooms.ts) is `online`, `offline` or `repairing` with `progress` (work done, up to `REPAIR_WORK`, 0.5). A room that isn't online is unpowered all watch, as if switched off for good: it holds and passes air, crew cross and flee through it, it can be breached and patched, but it gets no life-support top-up, serves no work, meal or sleep, and the hydroponics room grows nothing. A watch copies `roomCondition`, `systems` and `corrupted` and never changes them; `endWatch` hands them back. The generation turn repairs rooms (src/generation/README.md # Refits) and restores records (docs/adr/0008-corrupted-records-wait-outside-the-archive.md).
- `ArchiveRecordId` and `ARCHIVE_RECORDS` live here (src/sim/archive-records.ts), since the ship carries the corrupted ones; the held archive is the generation turn's.
- `parity.test.ts` strips the three keys, so breach watches on an undamaged ship replay as before.

## The voyage

```ts
import {
  BRAKING_RESERVE,
  BURNS,
  COAST_DISTANCE,
  decelerationCheck,
  formatDistance,
  isWorking,
  LANDING_GRADES,
  reachesStar,
  travel,
  turnsToStar,
  VOYAGE_DISTANCE,
} from "../sim";

ship.distance; // tenths of a light-year still to go: VOYAGE_DISTANCE (40) on a fresh ship
BURNS; // { coast: { distance: 4, fuel: 0 }, cruise: { distance: 6, fuel: 300 }, push: { distance: 10, fuel: 1000 } }
COAST_DISTANCE; // 4: a coasting turn's distance, and the approach's threshold
travel(ship, "push"); // what this turn covers: all of it on the approach, else min(10, distance − 1)
turnsToStar(ship.distance); // turns still to pass coasting, the coming one included: 10 from a fresh ship, 1 on the approach
turnsToStar(ship.distance, "push"); // the same if the ship pushes every turn but the approach: 5 from a fresh ship
reachesStar(ship); // the approach: this turn covers what is left (distance <= 4), always coasting; no watch follows it
isWorking(ship.systems.navigation); // false: the distance and turns left are unknown on screen
formatDistance(32); // "3.2 ly"
decelerationCheck(ship);
// { ending: "overshot" }, or one of the paired arrivals (each grade with its own multiplier):
// { ending: "arrived", grade: "clean", multiplier: 1 }
// { ending: "arrived", grade: "rough", multiplier: 0.75 }
// { ending: "arrived", grade: "hard", multiplier: 0.5 }
// LANDING_GRADES: clean from 4100, rough from 2600, hard from BRAKING_RESERVE (800)
```

- A watch carries `distance` unchanged (`startWatch` copies it, `endWatch` hands it back); only the generation turn covers distance, with the turn's burn (src/generation/README.md # The drive). The flow ends the voyage after the turn whose outcome ship is at 0, whatever its number.
- The approach always coasts, so a burn never skips it: the turn before it stops at 0.1 ly or more (docs/adr/0010-the-approach-always-coasts.md).
- `SystemCondition` (src/sim/rooms.ts) is `working`, `damaged` or `repairing` with `progress` (work done, up to `DRIVE_WORK`, 0.5), like a room's. A watch copies `systems` and never changes them; while navigation is damaged the HUD reads "distance unknown".
- The check runs once, on the ship the turn that reached the star returns, at full precision: 799.6 overshoots, exactly 800 lands hard. `afterTurn` (`src/app/flow.ts`) hands that ship to the epilogue screen, and `writeEpilogue` (`src/app/epilogue.tsx`) runs the check. A watch that fails first ends the run before it. Nothing refuels, so fuel only falls from the fresh ship's 10 000: rooms and modules burn it in a watch, and the generation turn pays any pod repairs (300 each), then any expedition, then the burn's price (300 for a cruise, 1000 for a push), then the years' burn (src/generation/README.md # Fuel).

## Expeditions

```ts
import {
  canCoverTeam,
  canEndWatch,
  canLaunchEva,
  canRecall,
  createShip,
  isInRange,
  issue,
  startWatch,
  step,
  TARGETS,
  type CrewId,
  type Watch,
} from "../sim";

// Steps until a predicate holds, the watch fails, or a minute passes.
function stepUntil(watch: Watch, isReady: (current: Watch) => boolean): Watch {
  let current = watch;

  for (let ticks = 0; ticks < 600 && current.failure === null && !isReady(current); ticks += 1) {
    current = step(current);
  }

  return current;
}

let watch = startWatch({ ...createShip(1), expedition: "comet" }, 1); // normally set by passGeneration
watch.breach; // null: an expedition watch has no breach, and never both
watch.expedition; // { target, inRangeTick, left, recordSearch, launched, recalled, landed, returned, hazards }
isInRange(watch); // false at tick 0: in range from inRangeTick, 20–40 s in

// A command that can't apply returns the same watch, so wait for its predicate first.
const team: CrewId[] = ["crew-2", "crew-7"];
watch = stepUntil(watch, (current) => canLaunchEva(current, team)); // in range, 1–3 distinct living crew aboard
watch = issue(watch, { type: "launchEva", crewIds: team });
watch = stepUntil(watch, canCoverTeam); // someone crossing out or working, a docked drone, the slot free
watch = issue(watch, { type: "coverTeam" }); // a docked drone heads out to take the next hit
watch.crew[1]?.eva; // null, or { phase: "to-airlock" | "outbound" | "working" | "returning", crossed, suitAir, spot, work, carried }
watch = stepUntil(watch, (current) => current.crew.some((member) => member.eva?.carried.water));
if (canRecall(watch)) {
  watch = issue(watch, { type: "recall" }); // once: everyone on EVA turns back
}
watch = stepUntil(watch, canEndWatch); // nobody alive outside
watch.expedition?.landed; // what came aboard: { feedstock, water }; a probe's record sets watch.recoveredRecord
```

- A ship with `expedition` set starts an expedition watch: no breach is scheduled, and the target's numbers are rolled after the crew, so a breach watch's draws are exactly as before (`parity.test.ts` replays breach watches against hashes recorded before expeditions). A ship with both a target and a sealed breach throws.
- Launched crew walk to the `AIRLOCK` on the corridor's east wall over a routine route (a closed door leaves them waiting; air lost in their room makes them drop the order and flee). There they leave the room network (docs/adr/0003): no needs, rooms, doors or breathing apply until they are back.
- Outside, per tick: they cross to their spot in 15 s (`CROSSING_TICKS`), work there taking one whole unit every `ticksPerUnit` working ticks while the target holds any (feedstock and water by share taken, feedstock first on a tie), roll their target's hazard, and lose one tick of `SUIT_AIR_TICKS` (180 s). A hazard costs `hazardSuitAirSeconds` unless a drone covers them: the covering drone takes the first hit of the tick and heads home. At 0 they die outside, and what they carry is lost.
- Back aboard, their haul lands in `resources` and `expedition.landed` and they join `expedition.returned`; a probe's record sets `watch.recoveredRecord`, which `endWatch` hands to the turn. A probe holds a record half the time, found by one member after 20–60 member-seconds of work; it is lost if they die.
- One cover slot: a drone flying out to cover or covering. `canCoverTeam` needs someone crossing out or working and a docked drone. A cover drone goes home once nobody is crossing out or working.
- `TARGETS` holds each target's haul, pace, hazards and record chance; `EXPEDITION_FUEL_COST` (500) is what the turn burns to meet one.

## Bays and modules

```ts
import {
  BAY_IDS,
  BAYS,
  canSwitchModule,
  isModulePowered,
  MODULE_KINDS,
  MODULES,
  type Ship,
} from "../sim";

ship.bays["bay-1"]; // { status: "empty" } | { status: "refitting", module, progress } | { status: "built", module }
BAYS["bay-1"]; // { id, x, y, width, height }: frozen geometry in deck tiles, a row along the deck's south wall
MODULES["air-scrubber"]; // { feedstockCost: 40, powerDraw: 2 }
canSwitchModule(watch, "bay-1"); // built, and of a kind that draws power
watch = issue(watch, { type: "toggleModulePower", bayId: "bay-1" }); // its switch, like a room's
isModulePowered(watch, "bay-1"); // switchable, switched on, and the reactor has fuel
```

- `createShip` gives three empty bays. The generation turn owns `Ship.bays`: `passGeneration` plans refits, advances their progress from 0 to 1 and finishes them (src/generation/README.md). A watch copies it as `watch.bays`, never changes it, and `endWatch` hands it back.
- `lifeSupportCapacity(ship)` (its `bays` and `roomCondition`): how many can be awake, for the generation turn's wakes and births: the online rooms' places (11 with every room online, 7 at the ray's opening) plus 3 for a built hydroponics bay and 2 for a built air scrubber, whatever their switches say. An offline or repairing room gives none; `lifeSupportParts(ship).offline` names the ones that would. The watch's air and power rules don't read it.
- Modules are sealed fittings, not rooms in the watch (docs/adr/0002): no door, no air, no breach, and crew never enter a bay. `DECK`, `RoomId` and `DoorId` are unchanged; EVA crew leave through the airlock, not a bay.
- While it is switched on and the reactor has fuel, a built hydroponics bay turns up to 0.05 water a second (what the hydroponics room leaves) into as much food and a built air scrubber refills the air reserve 0.3 a second, up to its 1 200 capacity, before the reserve's leak. Both burn fuel for their draw, which `powerDraw` includes. The school and archive vault draw nothing and do nothing in the watch; their effects belong to the generation turn. Empty and refitting bays do nothing.
- A built hydroponics bay or air scrubber has a power switch, held like a room's: `ship.modulePower` starts on, `startWatch` copies it to `watch.modulePower`, `toggleModulePower` flips it at once (also while paused or out of fuel), `endWatch` hands back the latest, and the generation turn switches every module back on. An empty or refitting bay, a school and an archive vault have no switch: the command returns the same watch. The reactor room's power button still switches only the reactor room.
- The hydroponics room and the modules are chosen before the tick's fuel burn, so they still work on the tick the fuel runs out; life support stops on that tick.
- Bays stay outside the room and door network, so the sim gives the same routes at the same door and air conditions. A watch with built modules matches one with empty bays in everything but resources, bays and switch positions while none of the resources the existing rules check runs short in either: fuel (room power), the air reserve (life support top-ups, the leak and `air-out`) and food and water (meals). Past that, the modules act through resources: a scrubber can keep a breached deck breathing longer or keep the reserve above zero, and module draw can empty the fuel sooner, which unpowers rooms that crew and life support check.
