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
let watch = startWatch(ship, seed); // its incidents (# Tasks), a breach among them when the hull's damage seeds one (# Breaches), or an expedition if ship.expedition is set

watch = issue(watch, { type: "toggleDoor", doorId: "galley-hydroponics" }); // a click: applies now, also while paused
watch = step(watch); // one tick; TICKS_PER_SECOND ticks per sim-second

if (canEndWatch(watch)) {
  const next = endWatch(watch); // the Ship for the generation turn
}
```

- `issue` and `step` never change the `Watch` passed in. They return a new one, or the same object when nothing changes (a command that can't apply, a failed watch), so a view can keep the previous snapshot to interpolate.
- Commands: `toggleDoor`, `toggleRoomPower`, `toggleModulePower`, `dispatchDrone`, `sendCrew` and `recallCrew` (# Tasks), and in an expedition watch `launchEva`, `coverTeam` and `recall` (# Expeditions). A command that can't apply returns the same object.
- `canEndWatch` is true once nobody alive is outside, no incident is pending or open (# Tasks; a breach is one), and the run hasn't failed.
- `watch.failure` is `air-out` (the air reserve is empty) or `crew-dead`; a failed watch no longer changes.
- `DECK` holds the fixed layout in deck tile coordinates: room rectangles and door points.
- A `Ship` carries living crew (stable `crew-<n>` ids from `nextCrewNumber`), resources, room power, door settings, its bays and their power switches, the target chosen for the next watch (`expedition`), whether a probe's record came home (`recoveredRecord`) into the next watch, and the cryo bank (`cryo`: five seeded sleepers, `sleeper-1` to `sleeper-5`, and 40 embryos; src/sim/cryo.ts), rolled after the crew so the crew's draws are unchanged. Each sleeper's `pod` is `"sound"`, `"damaged"` (# The ray) or `"awaiting-splice"` (repaired in a turn, docs/adr/0014). A watch copies the bank as `watch.cryo`, changes it only when a pod splice sets a pod `"sound"` (# Live steps) or a pod alarm sets its sleeper's `alarmRanOut` flag (docs/adr/0016), and `endWatch` hands it back; the generation turn wakes sleepers, answers failing pods and thaws embryos (src/generation/README.md # The cryo bank). The deck draws it as the cryo vault south of the bays, a damaged pod with amber glass and a crack, one awaiting its splice with a mend band across it too, outside the room network like a module (docs/adr/0002): no door, air, power or breach.
- Resources are fuel, food, water, the air reserve and feedstock. Feedstock starts at 0 on an undamaged ship and at the ray's 40 salvaged in a run; only EVA crew landing a haul change it in a watch (refits and room repairs spend it in the turn).

## The ray

```ts
import { afterTheRay, canSwitchRoom, createShip, RAY, REPAIR_WORK, startWatch } from "../sim";

const ship = afterTheRay(createShip(seed), seed); // what startRun opens every run on
ship.crew.length; // 5: the first five rolled (crew-1 to crew-5); the cryo bank is createShip's
ship.cryo.sleepers.filter((sleeper) => sleeper.pod === "damaged").length; // 3, from a stream salted off the seed
ship.resources.feedstock; // 40 salvaged
ship.roomCondition.medbay; // { status: "offline" }; hydroponics and archive too, the rest { status: "online" }
ship.systems; // { drive: { status: "damaged" }, navigation: { status: "damaged" } }: blind and coasting until a turn's restore and drive repair are each finished by a live step in the watch after
ship.corrupted; // three of ARCHIVE_RECORDS, in archive order, from a stream salted off the seed

const watch = startWatch(ship, watchSeed);
watch.rooms.medbay.powered; // false, whatever ship.roomPower says
canSwitchRoom(watch, "medbay"); // false: toggleRoomPower returns the same watch
```

- `RAY` holds the numbers (5 awake, the three offline rooms, 40 salvage, 3 corrupted, 3 damaged pods). The corrupted records and the damaged pods each come from their own stream, so the opening crew and bank are the undamaged ship's first rolls (every sleeper's `pod` starts `"sound"`; the ray marks three `"damaged"`) and every watch and turn seed is unchanged. The draws within them still differ: five crew draw fewer placements and needs in a watch, and the years roll fewer deaths and lessons.
- `RoomCondition` (src/sim/rooms.ts) is `online`, `offline`, `repairing` with `progress` (work done, up to `REPAIR_WORK`, 0.5) or `awaiting-commission`. A room that isn't online is unpowered, as if switched off for good (one awaiting commissioning until an engineer commissions it, # Live steps): it holds and passes air, crew cross and flee through it, but it gets no life-support top-up, serves no autonomous work, meal or sleep, and the hydroponics room grows nothing. Task work (# Tasks) needs only a breathable slot and no halt, so a medic treats a sickness in an offline medbay. A watch copies `roomCondition`, `systems`, `corrupted` and `restoring` (the turn's restore awaiting or done with its splice); only a live step's done hook changes them, and a breach that runs out sets its room offline (# Breaches), never `corrupted`, and `endWatch` hands them back. A breach only takes a room online or awaiting commissioning. The generation turn repairs rooms (src/generation/README.md # Refits) and restores records (docs/adr/0008-corrupted-records-wait-outside-the-archive.md), each finished by a live step (docs/adr/0014).
- `ArchiveRecordId` and `ARCHIVE_RECORDS` live here (src/sim/archive-records.ts), since the ship carries the corrupted ones; the held archive is the generation turn's.
- `parity.test.ts` replays scripted watches with a forced breach on fresh ships, whole, against hashes recorded at W3 (docs/adr/0015), with the seeded kinds stubbed.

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
BURNS; // { coast: { distance: 4, fuel: 0 }, cruise: { distance: 6, fuel: 300 }, push: { distance: 10, fuel: 900 } }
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
- `SystemCondition` (src/sim/rooms.ts) is `working`, `damaged`, `repairing` with `progress` (work done, up to `DRIVE_WORK`, 0.5) or `awaiting-commission`, like a room's. A watch copies `systems` and changes them only through a live step (# Live steps); while navigation is damaged the HUD reads "distance unknown".
- The check runs once, on the ship the turn that reached the star returns, at full precision: 799.6 overshoots, exactly 800 lands hard. `afterTurn` (`src/app/flow.ts`) hands that ship to the epilogue screen, and `writeEpilogue` (`src/app/epilogue.tsx`) runs the check. A watch that fails first ends the run before it. Nothing refuels, so fuel only falls from the fresh ship's 10 000: rooms and modules burn it in a watch, and the generation turn pays any pod repairs (300 each, nothing for a pod already repaired and awaiting its splice), then any expedition, then the burn's price (300 for a cruise, 900 for a push), then the years' burn (src/generation/README.md # Fuel).

## Breaches

A hull breach is an incident (docs/adr/0015). `startWatch` rolls it first on the task stream (`rollBreach`, src/sim/breach.ts): 1 in 5, plus 1 in 10 for each room that isn't online; a hit takes a side room online or awaiting commissioning and opens 30–90 s in. An expedition watch never has one. `{ breach: true }` skips the chance but keeps the rest: no breach on an expedition or with no such room.

```ts
let watch = startWatch(afterTheRay(createShip(seed), seed), seed, { breach: true });
watch.breach; // { roomId, taskId, patched: false }: the hole; breachTask(watch) is its incident (90 s clock)
breachStatus(watch); // "pending" until it opens, then "venting" or "sealed" (every door of the room closed), "patched", or "none" without one
while (!canDispatchDrone(watch) && watch.failure === null) {
  watch = step(watch); // dispatch is refused while the breach is pending (it opens up to 90 s in), or with no drone docked
}
if (canDispatchDrone(watch)) {
  watch = issue(watch, { type: "dispatchDrone" }); // a docked drone flies out and patches it
}
```

- The hole vents its room from the incident's `opensAt` until a drone patches it, sealed or not. Sealing keeps the deck's air but closes nothing; only the patch clears the incident, so End watch waits for it or for the clock.
- Run out (`escalate`), the room is offline and unpowered for the rest of the watch, its switch refused; it keeps venting until patched, and a late patch leaves the incident escalated and the room offline. `endWatch` hands back that condition, nothing else of the breach, so the turn offers its repair.
- Other kinds see this watch's breach room in `seed`'s context and avoid it (# The kinds).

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
watch.breach; // null: an expedition watch never has a breach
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

- A ship with `expedition` set starts an expedition watch: no breach is scheduled, and the target's numbers are rolled after the crew, so the crew's draws are as in a watch without one.
- Launched crew walk to the `AIRLOCK` on the corridor's east wall over a routine route (a closed door leaves them waiting; air lost in their room makes them drop the order and flee). There they leave the room network (docs/adr/0003): no needs, rooms, doors or breathing apply until they are back.
- Outside, per tick: they cross to their spot in 15 s (`CROSSING_TICKS`), work there taking one whole unit every `ticksPerUnit` working ticks while the target holds any (feedstock and water by share taken, feedstock first on a tie), roll their target's hazard, and lose one tick of `SUIT_AIR_TICKS` (180 s). A hazard costs `hazardSuitAirSeconds` unless a drone covers them: the covering drone takes the first hit of the tick and heads home. At 0 they die outside, and what they carry is lost.
- Back aboard, their haul lands in `resources` and `expedition.landed` and they join `expedition.returned`; a probe's record sets `watch.recoveredRecord`, which `endWatch` hands to the turn. A probe holds a record half the time, found by one member after 20–60 member-seconds of work; it is lost if they die.
- One cover slot: a drone flying out to cover or covering. `canCoverTeam` needs someone crossing out or working and a docked drone. A cover drone goes home once nobody is crossing out or working.
- `TARGETS` holds each target's haul, pace, hazards and record chance; `EXPEDITION_FUEL_COST` (500) is what the turn burns to meet one.

## Tasks

Work on the deck the player sends chosen crew to, while everyone else stays autonomous (docs/adr/0013).

```ts
import {
  canEndWatch,
  canRecallCrew,
  canSendCrew,
  createShip,
  isIncident,
  issue,
  startWatch,
  step,
  type CrewId,
} from "../sim";

const seed = 1;
let watch = startWatch(createShip(seed), seed, { drill: true }); // a test drill in a side room, away from this watch's breach
const drill = watch.tasks.find((task) => task.kind === "drill"); // { id: "task-<n>", kind: "drill", roomId, x, y, opensAt: 100, subject: null, work: 0, clock: 600, state: "pending" }; the ship's state may seed incidents ahead of it

if (drill !== undefined) {
  isIncident(drill); // true: its kind has a clock

  for (let tick = 0; tick < drill.opensAt; tick += 1) {
    watch = step(watch); // open in the snapshot at opensAt, unless the watch failed first
  }

  const team: CrewId[] = ["crew-2", "crew-5"];

  if (canSendCrew(watch, drill.id, team)) {
    watch = issue(watch, { type: "sendCrew", taskId: drill.id, crewIds: team }); // each: task, activity "tasked", target = their own work slot
  }

  canEndWatch(watch); // false while the drill is pending or open

  if (canRecallCrew(watch, ["crew-5"])) {
    watch = issue(watch, { type: "recallCrew", crewIds: ["crew-5"] }); // back to their needs; the work done stays on the task
  }
}
```

- Each tick, after crew movement and EVA, `runTasks` opens a pending task at its `opensAt` (its clock charged from the next tick), adds 1 work for each living member on their slot in a breathable room whose task isn't halted (`isAtWork`), then closes it `done` once the work is in, or takes a tick of clock and closes it `escalated` at 0. Work counts first, so a last-tick finish is done. Before any of that, a pending or open task whose kind's `cleared(watch, task)` holds closes `cleared`, with no hook: what it was about is gone (docs/adr/0015). Each hook runs once on the closed task, then its crew are released. The clock runs only while the watch steps, so not while paused.
- `sendCrew` and `recallCrew` apply at once, also while paused, whole or not at all; each needs a watch that hasn't failed and one or more distinct ids. `canSendCrew` checks one open task and each member named: alive, aboard, not on EVA, allowed by the kind and not already on it (a member on another task moves over). `canRecallCrew` checks only that each member named is on some task. The task panel uses the same guards.
- Sent crew put their needs on hold and walk a routine route to their slot (`slotRoute`; with none, a closed door or a room without air in the way, they wait). Slots are a 4 by 3 grid 0.5 tiles apart (12 by 1 in the corridor) by the task's spot, inside the room. A member whose own room loses air drops the task and flees; `launchEva` takes a member off their task and replaces their movement with the walk to the airlock.
- Tasks draw only from their own stream, seeded `seed ^ TASK_SALT` and stored as `watch.taskRng`, so a watch whose tasks leave the ship and crew alone keeps its own draws while nobody is sent (`tasks.test.ts` steps an untouched drill beside a plain watch); the breach draws from it too, first. Sending crew is play, and a hook that kills, vents or moves crew changes the ship; either changes later draws, as any command does. `endWatch` drops the tasks.

- **Halted rooms** (docs/adr/0017). A kind with `haltsRoom: true` (friction) halts its room: while a task of it is open there, no task of a kind without `haltsRoom` in that room gains work, and once one has escalated there, none does for the rest of the watch. Tasks of halting kinds work on. `taskHalt(watch, task)` says what halts a task: `"escalated"`, `"open"` or `null` (the task panel reads it for "halted"). `runTasks` reads the halts as the list stood when the pass began, so a quarrel opening, settling or spreading this tick changes work from the next, whatever the list order; who is alive, on a slot and in air is still read live.

### The kinds

- `drill` (drill.ts): the framework's own test kind, never seeded by the ship's state; `?drill` under `pnpm dev`, or `{ drill: true }`, adds one.
- `sickness` (sickness.ts): `subject` is the patient. Seeded only while a medic is aboard, 3 in 10 (1 in 2 with the medbay not online), at the medbay (the quarters for the whole watch if this watch's breach is there); it clears if the patient is gone or dies of something else, opening 20 s to 2 min in; a medic treats it in 20 crew-seconds within 2:00. Escalating kills the patient, releasing them from any task; a walker to the airlock has their EVA cleared, someone outside loses what they carry and keeps their suit air (the EVA panel reads that as an illness death).
- `friction` (friction.ts, `haltsRoom`): `subject` is the quarreller. Seeded only with two or more crew, someone unintegrated and an integrated doctrine journeyman aboard, 1 in 4 per unintegrated up to 3 in 4, in a side room other than this watch's breach's, opening 20 s to 2 min in; an integrated doctrine journeyman settles it in 15 crew-seconds within 1:00. Escalating raises a quarrel that opens at once in another side room with air, no quarrel and no unpatched breach, about the same quarreller while they are alive, unintegrated and aboard (else another who is), while fewer than three quarrels exist, two or more crew live and someone unintegrated is aboard.
- `fault` (fault.ts, docs/adr/0016): `subject` is what sparked (`"drive"`, `"navigation"`, or `null` for a power trip). A fault rolls for a drive that isn't working, then for a navigation that isn't working, then for a power trip every watch; a hit is placed only in a side room that is online, switched on, not this watch's breach and not already faulted (a drive hit only in the reactor), and otherwise places nothing. Its effects are read from its state, with no state of its own: `isRoomTripped(watch, roomId)` (open or escalated) makes `isRoomPowered` false and `toggleRoomPower` refuse (`canToggleRoomPower`; `canSwitchRoom` still means online), and `isRoomShorted` (escalated) makes `runAir` vent the room like a breach, once a tick even when it is both. Its `escalate` sets the room's air to 0.
- `pod-alarm` (pod-alarm.ts, docs/adr/0016): `subject` is the sleeper whose pod alarms. Every watch rolls 1 in 2; a hit picks a banked sleeper whose pod isn't sound, unless there is none or the medbay is this watch's breach, and places at most one, in the medbay by its south wall, opening 20 s to 2 min in. Engineers or medics steady it in 20 crew-seconds within 1:00; that only closes it. It clears once its pod is sound. Its `escalate` sets `Sleeper.alarmRanOut` on a pod that still isn't sound, which `endWatch` hands back with the bank; the next turn's `failingPods` (src/generation/pods.ts) lists that pod as failing without its roll, and `settlePods` returns the bank with every flag cleared. `formatAlarmedPods(cryo)` reads it for the Cryo line.
- `TASK_KINDS` lists the breach, the drill, sickness before friction, the fault, then the commission and the pod splice, the pod alarm and the record splice: seeding goes in that order after `startWatch` places the breach first, and each pass walks `watch.tasks` in the order added (seeded tasks in registry order, then follow-ons a hook raised). So a patient who dies on the tick a quarrel runs out is dead before the spread looks for a quarreller, a breach that runs out clears a commission of its room, and a splice finishing on its alarm's last tick clears it. Live steps draw nothing, so their place leaves every incident's draws as they were.
- `breach` (breach.ts, docs/adr/0015): see # Breaches. Nobody can be sent to it.
- Every watch has at least one incident: when nothing seeded has a clock, `startWatch` takes the first kind's `fallback(ship, source, context)` that places one, a forced breach placed first, else on an expedition a power trip (`forcedTrip`). Only those two kinds have one, and the drill never counts. With no room for either, the watch has none.

### Live steps

A live step (docs/adr/0014) is a clockless task that finishes a generation turn's work: it never holds End watch, and its done hook changes the ship's state in the snapshot where the work completes; a commissioned room or module reads as powered there on a fuelled ship, and fuel draw and air effects follow from the next tick. Each is seeded from the ship's state alone, at `opensAt` 0 and a fixed spot, with no draw, so the task stream is unchanged. Undone at End watch, it is dropped with the other tasks; what it would have finished still waits in the ship, unless a breach ran out in a room awaiting its commission (that repair is lost, # Breaches), so the next watch seeds it again from 0 work.

- `commission` (commission.ts): one for each bay, room and drive awaiting commissioning, `subject` the bay, room or `"drive"`. An engineer of any level does it in 20 crew-seconds: a module's in the room north of its bay (bay 1 the reactor, bay 2 the medbay, bay 3 the archive room), a room's in that room, the drive's in the reactor. Done, the bay is built, the room online and switched on (`rooms[id].powered`, which End watch hands back as its switch; with a dry reactor it still gets no power), or the drive working. A room's job clears once the room no longer awaits it (a breach ran out there), and its hook leaves such a room as it is.
- `pod-splice` (pod-splice.ts): one for each pod awaiting its splice that still holds its sleeper, `subject` the sleeper, at the medbay. An engineer does it in 15 crew-seconds; done, the pod is sound, and nothing happens if the sleeper has left the bank.
- `record-splice` (record-splice.ts): one while `restoring` holds an unspliced record, at the archive room. A historian of any level does it in 20 crew-seconds. Done, the nav record makes navigation working and clears `restoring`; any other record is marked `spliced`, still in `corrupted` until the next turn admits it.
- A quarrel halts a live step in its room like any other task (# Halted rooms).

### Adding a kind

A kind is one file plus one getter in `TASK_KINDS` (src/sim/tasks.ts); `drill.ts` is the pattern. It imports `TaskKindSpec` as a type only and tick constants from `ticks.ts`; it may import sim helpers too (the drill takes `randomSpot` from crew.ts; a hook takes `addTask` or `releaseCrew` from tasks.ts). Those imports lead back to tasks.ts, which is safe because the registry reads each kind only through its getter, when a caller uses it. So a kind's file only defines its spec at the top level: no reading `TASK_KINDS` and no calls into the sim there, only inside `seed`, `canWork` and the hooks; `kind-import.test.ts` imports the drill first to prove it.

- `name`, shown in the task panel; `label(task, watch)`, optional, what one task is about, read from its `subject` ("pod 2"), shown after the name in the task panel so two tasks of a kind in one room differ; pure, and total: a closing is named from the snapshot before its hook ran, but a task that opened and closed between two snapshots is named from the later one, so fall back to wording from the subject alone when what it names is gone; `canWork(member)`, who may be sent (the kind's skill rule); `work`, in crew-ticks; `clock`, a positive whole number of ticks from opening for an incident, or `null` for a task that never blocks End watch. Give a clock the player can act on: one shorter than a frame's batch of ticks can open and escalate between two snapshots, so the panel only announces its close and the deck never draws it.
- `seed(ship, source, { breachRoom })`: what the ship's state raises as a watch starts, after the breach is rolled; `breachRoom` is this watch's breach room or `null`, airless once it opens. The incident kinds avoid it (a fault or quarrel elsewhere, no pod alarm in a breached medbay, sickness treated in the quarters); live steps keep their fixed stations, and a crew member there waits for air like anywhere else. Read the `Ship` without changing it (a watch shares some of its fields) and draw only from `source`, the task stream. Each `TaskSeed` names a walkable work point (`roomId`, `x`, `y`: where crew stand, not what it is about), `opensAt` (the first snapshot that shows it open) and `subject`, the id of what it is about (a sleeper, a crew member, a bay) or `null`.
- `cleared(watch, task)`, optional and pure: true once what the task is about is gone (a patient dead, a pod sound), closing a pending or open task as `cleared` with no hook. `fallback(ship, source, context)` is reserved for the breach and the fault (# The kinds).
- `done(draft, task)` and `escalate(draft, task)` run once on the closed task, before its crew are released. A hook that needs randomness draws from the task stream and writes it back (`const source = { rng: draft.taskRng }; pick(source, …); draft.taskRng = source.rng`); `nextFloat(draft)` would draw from the watch's own stream. A hook that kills or removes a member on a task calls `releaseCrew(member)` for them. A hook may raise a follow-on with `addTask(draft.tasks, seed, draft.tick + 1)`: it is in the same snapshot, already blocking End watch if it is an incident (pending or open). With `opensAt` at or before `draft.tick + 1` it is open in that snapshot and gains work or loses clock from the next tick; with a later `opensAt` it waits, pending, and its full clock starts the tick after it opens. A kind's chain of them must end.
- `watch.tasks` keeps every task in the order added, closed ones included, for the whole watch: ids are `task-<n>` by position and `runTasks` walks them by index, so no hook removes or reorders a task. `CrewMember.task` is who is on what; `target` is their slot.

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

ship.bays["bay-1"]; // { status: "empty" } | { status: "refitting", module, progress } | { status: "awaiting-commission", module } | { status: "built", module }
BAYS["bay-1"]; // { id, x, y, width, height }: frozen geometry in deck tiles, a row along the deck's south wall
MODULES["air-scrubber"]; // { feedstockCost: 40, powerDraw: 2 }
canSwitchModule(watch, "bay-1"); // built, and of a kind that draws power
watch = issue(watch, { type: "toggleModulePower", bayId: "bay-1" }); // its switch, like a room's
isModulePowered(watch, "bay-1"); // switchable, switched on, and the reactor has fuel
```

- `createShip` gives three empty bays. The generation turn owns `Ship.bays`: `passGeneration` plans refits, advances their progress from 0 to 1 and leaves a finished one awaiting commissioning (src/generation/README.md). A watch copies it as `watch.bays`, changes a bay only when a commission builds it (# Live steps), and `endWatch` hands it back.
- `lifeSupportCapacity(ship)` (its `bays` and `roomCondition`): how many can be awake, for the generation turn's wakes and births: the online rooms' places (11 with every room online, 7 at the ray's opening) plus 3 for a built hydroponics bay and 2 for a built air scrubber, whatever their switches say. An offline, repairing or awaiting room gives none, nor does a module awaiting commissioning; `lifeSupportParts(ship).offline` names the ones that would. The watch's air and power rules don't read it.
- Modules are sealed fittings, not rooms in the watch (docs/adr/0002): no door, no air, no breach, and crew never enter a bay. `DECK`, `RoomId` and `DoorId` are unchanged; EVA crew leave through the airlock, not a bay.
- While it is switched on and the reactor has fuel, a built hydroponics bay turns up to 0.05 water a second (what the hydroponics room leaves) into as much food and a built air scrubber refills the air reserve 0.3 a second, up to its 1 200 capacity, before the reserve's leak. Both burn fuel for their draw, which `powerDraw` includes. The school and archive vault draw nothing and do nothing in the watch; their effects belong to the generation turn. Empty, refitting and awaiting bays do nothing.
- A built hydroponics bay or air scrubber has a power switch, held like a room's: `ship.modulePower` starts on, `startWatch` copies it to `watch.modulePower`, `toggleModulePower` flips it at once (also while paused or out of fuel), `endWatch` hands back the latest, and the generation turn switches every module back on. An empty, refitting or awaiting bay, a school and an archive vault have no switch: the command returns the same watch. The reactor room's power button still switches only the reactor room.
- The hydroponics room and the modules are chosen before the tick's fuel burn, so they still work on the tick the fuel runs out; life support stops on that tick.
- Bays stay outside the room and door network, so the sim gives the same routes at the same door and air conditions. A watch with built modules matches one with empty bays in everything but resources, bays and switch positions while none of the resources the existing rules check runs short in either: fuel (room power), the air reserve (life support top-ups, the leak and `air-out`) and food and water (meals). Past that, the modules act through resources: a scrubber can keep a breached deck breathing longer or keep the reserve above zero, and module draw can empty the fuel sooner, which unpowers rooms that crew and life support check.
