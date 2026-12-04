import { isBreathable } from "./air";
import { BREACH } from "./breach";
import { COMMISSION } from "./commission";
import { DECK, type DoorId, type RoomId } from "./deck";
import { DRILL } from "./drill";
import { FAULT } from "./fault";
import { FRICTION } from "./friction";
import { routesFrom } from "./pathing";
import { POD_ALARM } from "./pod-alarm";
import { POD_SPLICE } from "./pod-splice";
import { RECORD_SPLICE } from "./record-splice";
import type { RngSource } from "./rng";
import { SICKNESS } from "./sickness";
import type { CrewId, Ship } from "./ship";
import type { CrewMember, Watch } from "./watch";

// Tasks: work on the deck the player sends chosen crew to, while everyone else
// stays autonomous (docs/adr/0013). An incident is a task whose kind has a
// clock: it escalates when the clock runs out, and End watch waits on it. A
// kind without a clock (a live step) never holds a watch open.
//
// Each kind is its own file plus one getter in TASK_KINDS. A kind decides who may
// work it, how much work it takes, its clock, what the ship's state raises at
// the start of a watch, and what happens once it is done or escalates.

export type TaskId = `task-${number}`;

// "cleared": closed without work or escalation, once what it is about is gone
// (its kind's `cleared`).
export type TaskState = "pending" | "open" | "done" | "escalated" | "cleared";

// What a watch's own seeding has placed before the kinds seed: a kind keeps
// clear of this watch's breach room (airless once it opens, so nobody could
// work there).
export type SeedContext = { breachRoom: RoomId | null };

export type TaskKindSpec = {
  // Shown in the task panel.
  name: string;
  // What one task of this kind is about, read from its subject ("pod 2"):
  // shown after the name in the task panel, so two tasks of a kind in one room
  // differ. Pure, and total: it may be read from any snapshot that holds the
  // task, including one after a hook removed what the subject names, so it
  // falls back to wording from the subject alone rather than throwing.
  label?(task: Task, watch: Watch): string;
  // The kind's skill rule: who may be sent.
  canWork(member: CrewMember): boolean;
  // Crew-ticks to finish: each member at work adds 1 a tick.
  work: number;
  // Ticks from opening until it escalates; null for a task without a clock,
  // which never blocks End watch. Give the player time to act: a clock
  // shorter than a frame's batch of ticks can open and escalate between two
  // snapshots, and then only its close is announced.
  clock: number | null;
  // What the ship's state raises as a watch starts. Draw only from `source`
  // (the task stream), never from the watch's own stream. A hook that needs
  // randomness draws from the task stream too, and writes it back:
  // `const source = { rng: draft.taskRng }; …; draft.taskRng = source.rng`
  // (`nextFloat(draft)` would draw from the watch's own stream).
  seed?(ship: Ship, source: RngSource, context: SeedContext): TaskSeed[];
  // Stands in when no kind seeded an incident, so every watch has one
  // (docs/adr/0015): startWatch asks each kind that has it, in registry order,
  // and places the first it gets. Only the breach and the power trip have it.
  // Null when this kind has no room for one. Draws from the task stream, like
  // `seed`.
  fallback?(ship: Ship, source: RngSource, context: SeedContext): TaskSeed | null;
  // Run once when the work is finished, before its crew are released.
  done?(draft: Watch, task: Task): void;
  // Run once when the clock reaches 0, before its crew are released. A hook
  // that kills or removes a member calls releaseCrew for them; a hook that
  // raises a follow-on task calls addTask, and a chain of them must end.
  escalate?(draft: Watch, task: Task): void;
  // What the task is about is gone (a patient dead, a pod made sound): checked
  // on a pending or open task at the start of its turn in each pass, before it
  // opens, gains work or loses clock, so an event earlier in the tick beats
  // its last clock tick. True closes it "cleared" and releases its crew; no
  // hook runs. Pure: read the draft, never change it.
  cleared?(watch: Watch, task: Task): boolean;
  // While a task of this kind is open in a room, no task of a kind without
  // haltsRoom there gains work; once one has escalated there, none does for
  // the rest of the watch (friction). Tasks of halting kinds work on.
  haltsRoom?: boolean;
};

// What stops a task's work in its room: a halting task open there ("open",
// until it is settled) or one that escalated there ("escalated", for the rest
// of the watch).
export type TaskHalt = "open" | "escalated";

export type TaskSeed = {
  kind: TaskKind;
  // Where crew stand to work it: always a walkable room.
  roomId: RoomId;
  x: number;
  y: number;
  // The tick of the first snapshot that shows it open.
  opensAt: number;
  // The id of what the task is about (a sleeper, a crew member, a bay), read
  // by its kind; null when it is about nothing in particular.
  subject: string | null;
};

export type Task = TaskSeed & {
  id: TaskId;
  // Crew-ticks done so far; kept across recalls.
  work: number;
  // Ticks left; null for a kind without a clock.
  clock: number | null;
  state: TaskState;
};

// One getter per kind, so nothing reads a kind while modules initialise: a
// kind's imports can lead back here (drill → crew → tasks), and a kind's own
// test may import it first. The specs are not frozen, so a test can stub a
// kind's hook and restore it.
//
// Order matters where hooks meet: seedTasks lists tasks in this order and
// runTasks runs them in list order, so sickness comes before friction and a
// patient's death is seen by a quarrel's spread on the same tick, a breach that
// runs out clears a commission of its room on that tick, and a pod's splice
// clears its alarm on the tick it finishes.
export const TASK_KINDS = {
  // startWatch rolls it (breach.ts rollBreach), first, before the kinds seed.
  get breach() {
    return BREACH;
  },
  get drill() {
    return DRILL;
  },
  get sickness() {
    return SICKNESS;
  },
  get friction() {
    return FRICTION;
  },
  get fault() {
    return FAULT;
  },
  // W2's live steps (docs/adr/0014), with the pod alarm after the splice. The
  // commission and the splices draw nothing from the task stream; the alarm,
  // like the kinds above, does, in this order. The breach is first in the task
  // list because startWatch places it there, not because of this order.
  get commission() {
    return COMMISSION;
  },
  get "pod-splice"() {
    return POD_SPLICE;
  },
  get "pod-alarm"() {
    return POD_ALARM;
  },
  get "record-splice"() {
    return RECORD_SPLICE;
  },
} satisfies Record<string, TaskKindSpec>;

export type TaskKind = keyof typeof TASK_KINDS;

// The task stream is seeded `seed ^ TASK_SALT`: seeding tasks (and a kind's own
// randomness) never draws from the watch's stream, so a watch with tasks whose
// hooks leave the ship and crew alone steps as before while nobody is sent.
// Sending crew is play, and a hook that kills, vents or moves crew changes the
// ship; either changes later draws.
export const TASK_SALT = 0x5c1e_a7d3;

// Appends the task a seed describes, open when it opens by the snapshot at
// `snapshotTick` (0 as a watch starts; draft.tick + 1 from a hook, the snapshot
// being built), with the kind's full clock.
export function addTask(tasks: Task[], seed: TaskSeed, snapshotTick: number): Task {
  let state: TaskState = "pending";

  if (seed.opensAt <= snapshotTick) {
    state = "open";
  }

  const task: Task = {
    ...seed,
    id: `task-${tasks.length + 1}`,
    work: 0,
    clock: TASK_KINDS[seed.kind].clock,
    state,
  };

  tasks.push(task);

  return task;
}

// Every kind's seeds, in registry order; startWatch arranges them with the
// breach and gives them ids.
export function seedTasks(ship: Ship, source: RngSource, context: SeedContext): TaskSeed[] {
  const seeds: TaskSeed[] = [];

  for (const kind of Object.values(TASK_KINDS)) {
    if (kind.seed === undefined) {
      continue;
    }

    seeds.push(...kind.seed(ship, source, context));
  }

  return seeds;
}

export function isIncident(task: Pick<Task, "kind">): boolean {
  return TASK_KINDS[task.kind].clock !== null;
}

// End watch waits while any incident is pending or open; a task without a
// clock never holds it.
export function blocksEndWatch(watch: Watch): boolean {
  for (const task of watch.tasks) {
    const isUnresolved = task.state === "pending" || task.state === "open";

    if (isUnresolved && isIncident(task)) {
      return true;
    }
  }

  return false;
}

// One tick of every task, in list order, building the snapshot after
// draft.tick: a pending or open task whose kind finds it cleared closes
// "cleared"; otherwise a pending task opens with its full clock (charged from the next
// tick); an open one gains 1 work for each living member on their slot in a
// breathable room whose task isn't halted, then is done once the work is in, or else loses a tick of
// clock and escalates at 0. Work counts before the clock, so finishing on the
// last tick is done. Each hook runs once, then the task's crew are released.
// Tasks a hook adds wait for the next tick.
export function runTasks(draft: Watch): void {
  const snapshotTick = draft.tick + 1;
  const count = draft.tasks.length;
  // Halts count as the tasks stood before this pass: a halting task that
  // opens, closes or is raised this tick changes work from the next, so the
  // order of the list never decides a halt.
  const halts: HaltSource[] = draft.tasks.map(({ kind, roomId, state }) => ({
    kind,
    roomId,
    state,
  }));

  for (let index = 0; index < count; index += 1) {
    const task = draft.tasks[index];

    if (task === undefined) {
      continue;
    }

    const isUnresolved = task.state === "pending" || task.state === "open";

    if (isUnresolved && TASK_KINDS[task.kind].cleared?.(draft, task) === true) {
      task.state = "cleared";
      releaseTaskCrew(draft, task.id);

      continue;
    }

    if (task.state === "pending") {
      if (task.opensAt <= snapshotTick) {
        task.state = "open";
      }

      continue;
    }

    if (task.state !== "open") {
      continue;
    }

    for (const member of draft.crew) {
      if (member.task === task.id && isAtWorkUnder(draft, member, halts)) {
        task.work += 1;
      }
    }

    const kind = TASK_KINDS[task.kind];

    if (task.work >= kind.work) {
      task.state = "done";
      kind.done?.(draft, task);
      releaseTaskCrew(draft, task.id);

      continue;
    }

    if (task.clock === null) {
      continue;
    }

    task.clock -= 1;

    if (task.clock <= 0) {
      task.clock = 0;
      task.state = "escalated";
      kind.escalate?.(draft, task);
      releaseTaskCrew(draft, task.id);
    }
  }
}

// Earning work this tick: alive, on their slot, in a breathable room, and
// their task not halted. The task panel calls them working on the same rule.
export function isAtWork(watch: Watch, member: CrewMember): boolean {
  return isAtWorkUnder(watch, member, watch.tasks);
}

// The halt that stops this task's work, or null: its room's, unless its own
// kind halts rooms. "escalated" wins over "open".
export function taskHalt(watch: Pick<Watch, "tasks">, task: Task): TaskHalt | null {
  return haltFor(watch.tasks, task);
}

type HaltSource = Pick<Task, "kind" | "roomId" | "state">;

// Who is alive, on a slot and in air is read live, so a hook earlier in the
// pass that vents a room or kills a worker stops later tasks' work this tick;
// halts come from `halts` (runTasks passes the list as the pass began).
function isAtWorkUnder(watch: Watch, member: CrewMember, halts: readonly HaltSource[]): boolean {
  if (!member.alive || !isOnSlot(member) || !isBreathable(watch, member.roomId)) {
    return false;
  }

  const task = watch.tasks.find((candidate) => candidate.id === member.task);

  return task === undefined || haltFor(halts, task) === null;
}

function haltFor(
  halts: readonly HaltSource[],
  task: Pick<Task, "kind" | "roomId">,
): TaskHalt | null {
  if (TASK_KINDS[task.kind].haltsRoom === true) {
    return null;
  }

  let halt: TaskHalt | null = null;

  for (const source of halts) {
    const isHaltingHere =
      source.roomId === task.roomId && TASK_KINDS[source.kind].haltsRoom === true;

    if (!isHaltingHere) {
      continue;
    }

    if (source.state === "escalated") {
      return "escalated";
    }

    if (source.state === "open") {
      halt = "open";
    }
  }

  return halt;
}

// Standing on their own work slot.
export function isOnSlot(member: CrewMember): boolean {
  const slot = member.target;

  if (member.task === null || slot === null) {
    return false;
  }

  return member.roomId === slot.roomId && member.x === slot.x && member.y === slot.y;
}

// The doors a member on a task passes to reach their slot's room through
// breathable rooms, or undefined while a closed door or a room without air
// leaves them waiting (their own room without air makes them drop the task).
// The task panel reads it to tell walking from waiting.
export function slotRoute(watch: Watch, member: CrewMember): DoorId[] | undefined {
  if (member.task === null || member.target === null || !isBreathable(watch, member.roomId)) {
    return undefined;
  }

  return routesFrom(watch, member.roomId, "routine").get(member.target.roomId);
}

function releaseTaskCrew(draft: Watch, taskId: TaskId): void {
  for (const member of draft.crew) {
    if (member.task === taskId) {
      releaseCrew(member);
    }
  }
}

// The one rule both the task panel and `issue` use: the task is open, and 1 or
// more distinct crew, each alive, aboard and not on EVA, allowed by the kind's
// skill rule and not already on this task. A member on another task moves.
export function canSendCrew(watch: Watch, taskId: TaskId, crewIds: readonly CrewId[]): boolean {
  const task = watch.tasks.find((candidate) => candidate.id === taskId);

  if (watch.failure !== null || task === undefined || task.state !== "open") {
    return false;
  }

  if (!areDistinctCrew(crewIds)) {
    return false;
  }

  const kind = TASK_KINDS[task.kind];

  for (const crewId of crewIds) {
    const member = watch.crew.find((candidate) => candidate.id === crewId);

    if (member === undefined || !member.alive || member.eva !== null) {
      return false;
    }

    if (member.task === taskId || !kind.canWork(member)) {
      return false;
    }
  }

  return true;
}

// Each member, in the order given, drops what they were doing (or another
// task), puts their needs on hold and heads for their own work slot.
export function sendCrew(draft: Watch, taskId: TaskId, crewIds: readonly CrewId[]): void {
  const task = draft.tasks.find((candidate) => candidate.id === taskId);

  if (task === undefined) {
    return;
  }

  for (const crewId of crewIds) {
    const member = draft.crew.find((candidate) => candidate.id === crewId);

    if (member === undefined) {
      continue;
    }

    releaseCrew(member);

    member.task = taskId;
    member.activity = "tasked";
    member.target = { roomId: task.roomId, ...freeSlot(draft, task) };
  }
}

// Each member named is on a task.
export function canRecallCrew(watch: Watch, crewIds: readonly CrewId[]): boolean {
  if (watch.failure !== null || !areDistinctCrew(crewIds)) {
    return false;
  }

  for (const crewId of crewIds) {
    const member = watch.crew.find((candidate) => candidate.id === crewId);

    if (member === undefined || member.task === null) {
      return false;
    }
  }

  return true;
}

export function recallCrew(draft: Watch, crewIds: readonly CrewId[]): void {
  for (const member of draft.crew) {
    if (crewIds.includes(member.id)) {
      releaseCrew(member);
    }
  }
}

// The one way off a task: back to their own needs, standing where they are.
// A kind's hook that kills or removes a member on a task calls this for them.
export function releaseCrew(member: CrewMember): void {
  member.task = null;
  member.activity = "idle";
  member.target = null;
  member.route = [];
}

function areDistinctCrew(crewIds: readonly CrewId[]): boolean {
  return crewIds.length > 0 && new Set(crewIds).size === crewIds.length;
}

// Work slots: a fixed grid 0.5 tiles apart, 4 by 3 (12 by 1 where the room's
// floor is a single line, as in the corridor), anchored at the task's spot and
// shifted to fit inside the room, so every slot is distinct and near the spot.
const SLOT_SPACING = 0.5;
const SLOT_COUNT = 12;
const SLOT_ROWS = 3;

type Spot = { x: number; y: number };

function slotSpot(task: Task, slot: number): Spot {
  const room = DECK.rooms[task.roomId];
  const floorDepth = room.height - 2;
  let rows = 1;

  if (floorDepth >= SLOT_SPACING * (SLOT_ROWS - 1)) {
    rows = SLOT_ROWS;
  }

  const columns = SLOT_COUNT / rows;
  const width = SLOT_SPACING * (columns - 1);
  const depth = SLOT_SPACING * (rows - 1);
  const anchor = {
    x: clamp(task.x - width / 2, room.x + 1, room.x + room.width - 1 - width),
    y: clamp(task.y - depth / 2, room.y + 1, room.y + room.height - 1 - depth),
  };

  return {
    x: anchor.x + SLOT_SPACING * (slot % columns),
    y: anchor.y + SLOT_SPACING * Math.floor(slot / columns),
  };
}

// The lowest slot of the task's grid that no member on any task holds (two
// tasks at one spot share a grid, so their workers stand apart); once all are
// held, slots are shared in turn, counting only the workers on this grid, so a
// send never waits or moves anyone already placed.
function freeSlot(draft: Watch, task: Task): Spot {
  const grid = Array.from({ length: SLOT_COUNT }, (_, slot) => slotSpot(task, slot));
  const onGrid = draft.crew.filter(
    (member) =>
      member.task !== null &&
      member.target?.roomId === task.roomId &&
      grid.some((spot) => spot.x === member.target?.x && spot.y === member.target.y),
  );
  const free = grid.find(
    (spot) => !onGrid.some((member) => member.target?.x === spot.x && member.target.y === spot.y),
  );

  return free ?? slotSpot(task, onGrid.length % SLOT_COUNT);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
