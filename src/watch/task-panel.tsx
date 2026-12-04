import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";

import {
  canRecallCrew,
  canSendCrew,
  isAtWork,
  isOnSlot,
  slotRoute,
  TASK_KINDS,
  taskHalt,
  TICKS_PER_SECOND,
  type Command,
  type CrewId,
  type CrewMember,
  type Task,
  type TaskId,
  type TaskKindSpec,
  type Watch,
} from "../sim";

// The tasks part of the sidebar (docs/adr/0013): each open task with its clock
// and work, who is on it with a Recall each, and Pick toggles for who can be
// sent, then Send. Its own status line announces a task opening or closing.
// Mounted for the whole watch, so the status line is there before its first
// line; the rest shows only while a task is pending or open.

type TaskPanelProps = {
  watch: Watch;
  playable: boolean;
  onCommand: (command: Command) => void;
  // Focus was inside the panel and the panel has gone: the HUD places it.
  onFocusLost: () => void;
};

export type CrewPhase = "working" | "walking" | "waiting" | "halted";

const SHORT_CLOCK = 10 * TICKS_PER_SECOND;

const HALT_WORDS = {
  open: "halted by friction",
  escalated: "halted for this watch",
  none: null,
} as const;

export function TaskPanel(props: TaskPanelProps) {
  let root: HTMLDivElement | undefined;
  let tasksHeading: HTMLHeadingElement | undefined;
  const taskHeadings = new Map<TaskId, HTMLHeadingElement>();

  const openTasks = createMemo(() => panelTasks(props.watch, "open"));
  const pendingCount = createMemo(() => panelTasks(props.watch, "pending").length);
  const isShown = () => openTasks().length > 0 || pendingCount() > 0;

  // Who the player has picked for each task, in pick order: UI state until
  // Send. Each snapshot prunes it (prunePicks); until then, only the picks
  // the task can still take are read.
  const [picks, setPicks] = createSignal<ReadonlyMap<TaskId, readonly CrewId[]>>(new Map());
  const picksFor = (taskId: TaskId) =>
    (picks().get(taskId) ?? []).filter((crewId) => canSendCrew(props.watch, taskId, [crewId]));
  const sendable = (taskId: TaskId) =>
    props.watch.crew.filter((member) => canSendCrew(props.watch, taskId, [member.id]));
  const assigned = (taskId: TaskId) => props.watch.crew.filter((member) => member.task === taskId);

  function togglePick(taskId: TaskId, crewId: CrewId): void {
    setPicks((current) => {
      const next = new Map(current);
      const taskPicks = current.get(taskId) ?? [];

      if (taskPicks.includes(crewId)) {
        next.set(
          taskId,
          taskPicks.filter((other) => other !== crewId),
        );
      } else {
        next.set(taskId, [...taskPicks, crewId]);
      }

      return next;
    });
  }

  // Send and Recall leave focus on the task's heading: Send disables itself
  // once the picks are gone, and a recalled member's row goes.
  function send(taskId: TaskId): void {
    const crewIds = picksFor(taskId);

    if (!canSendCrew(props.watch, taskId, crewIds)) {
      return;
    }

    props.onCommand({ type: "sendCrew", taskId, crewIds });
    setPicks((current) => {
      const next = new Map(current);

      next.delete(taskId);

      return next;
    });
    taskHeadings.get(taskId)?.focus();
  }

  function recall(taskId: TaskId, crewId: CrewId): void {
    if (!canRecallCrew(props.watch, [crewId])) {
      return;
    }

    props.onCommand({ type: "recallCrew", crewIds: [crewId] });
    taskHeadings.get(taskId)?.focus();
  }

  // The control that last had focus inside the panel, and the task it was in.
  // Once the snapshot that removed or disabled it has rendered, focus goes to
  // its task's heading while the task is open, else to the Tasks heading while
  // the panel shows, else back to the HUD. Moving it only after render lets an
  // End watch that the same snapshot enabled take it.
  let focused: { element: HTMLElement; taskId: TaskId | null } | null = null;

  function noteFocus(event: FocusEvent): void {
    if (!(event.target instanceof HTMLElement)) {
      return;
    }

    const row = event.target.closest<HTMLElement>("[data-task-id]");
    const taskId = row?.dataset.taskId;

    focused = { element: event.target, taskId: isTaskId(taskId) ? taskId : null };
  }

  // Focus moved to something else outside the panel; a control removed with
  // focus on it has no next target, and is handled after render.
  function noteBlur(event: FocusEvent): void {
    const next = event.relatedTarget;

    if (next instanceof Node && root?.contains(next) !== true) {
      focused = null;
    }
  }

  // A press outside the panel (the deck canvas takes no focus) is the player
  // moving on, not a control going away under focus.
  function notePointer(event: PointerEvent): void {
    if (event.target instanceof Node && root?.contains(event.target) !== true) {
      focused = null;
    }
  }

  document.addEventListener("pointerdown", notePointer, true);
  onCleanup(() => document.removeEventListener("pointerdown", notePointer, true));

  function placeFocus(): void {
    if (focused === null) {
      return;
    }

    const { element, taskId } = focused;
    const isGone = !element.isConnected || (element as HTMLButtonElement).disabled === true;
    const active = document.activeElement;
    const isElsewhere = active !== null && active !== document.body && active !== element;

    if (!isGone || isElsewhere) {
      if (active !== element) {
        focused = null;
      }

      return;
    }

    const heading = taskId === null ? undefined : taskHeadings.get(taskId);

    if (heading?.isConnected === true) {
      heading.focus();

      return;
    }

    if (isShown() && tasksHeading?.isConnected === true) {
      tasksHeading.focus();

      return;
    }

    focused = null;
    props.onFocusLost();
  }

  // The status line: the newest batch of openings and closings, written after
  // the snapshot renders, so the region is already on the page with its old
  // line (empty at first, so a task open as the watch starts is announced). A
  // snapshot with none keeps the line.
  const [liveLine, setLiveLine] = createSignal("");
  let lastWatch: Watch | null = null;

  createEffect(
    () => props.watch,
    (watch) => {
      const line = taskTransitions(lastWatch, watch);

      lastWatch = watch;

      if (line !== "") {
        setLiveLine(line);
      }

      setPicks((current) => prunePicks(current, watch));
      placeFocus();
    },
  );

  return (
    <div
      class="hud-tasks"
      ref={(element) => (root = element)}
      onFocusIn={noteFocus}
      onFocusOut={noteBlur}
    >
      <p class="hud-announcement" role="status" aria-live="polite" aria-atomic="true">
        {liveLine()}
      </p>
      <Show when={isShown()}>
        <h2 class="hud-heading" tabindex="-1" ref={(element) => (tasksHeading = element)}>
          Tasks
        </h2>
        <Show when={pendingCount() > 0}>
          <p class="hud-note">{expectedLine(props.watch)}</p>
        </Show>
        <For each={openTasks()} keyed={(task) => task.id}>
          {(task) => {
            const line = () => taskLine(task(), props.watch);

            return (
              <section class="hud-task" data-task-id={task().id}>
                <h3
                  class="hud-task-heading"
                  tabindex="-1"
                  ref={(element) => taskHeadings.set(task().id, element)}
                >
                  {line().title}
                  <Show when={line().halt}>{(halt) => <> · {halt()}</>}</Show>
                  <Show when={line().clock}>
                    {(clock) => (
                      <>
                        {" · "}
                        <span class={{ "is-short": line().isShort }}>{clock()} left</span>
                      </>
                    )}
                  </Show>
                  {" · "}
                  <span>{line().work}</span>
                </h3>
                <ul class="hud-task-crew">
                  <For each={assigned(task().id)} keyed={(member) => member.id}>
                    {(member) => (
                      <li>
                        <span>
                          {member().name} · {crewPhase(props.watch, member())}
                        </span>
                        <button
                          type="button"
                          aria-label={`Recall ${member().name} from ${line().title}`}
                          disabled={!props.playable || !canRecallCrew(props.watch, [member().id])}
                          onClick={() => recall(task().id, member().id)}
                        >
                          Recall
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={sendable(task().id).length > 0}>
                  <div class="hud-task-picks" role="group" aria-label={`Send to ${line().title}`}>
                    <For each={sendable(task().id)} keyed={(member) => member.id}>
                      {(member) => (
                        <button
                          type="button"
                          aria-pressed={pressed(picksFor(task().id).includes(member().id))}
                          aria-label={`Pick ${member().name} for ${line().title}`}
                          disabled={!props.playable}
                          onClick={() => togglePick(task().id, member().id)}
                        >
                          {member().name}
                        </button>
                      )}
                    </For>
                    <button
                      type="button"
                      class="hud-task-send"
                      disabled={
                        !props.playable || !canSendCrew(props.watch, task().id, picksFor(task().id))
                      }
                      aria-label={`Send ${picksFor(task().id).length} to ${line().title}`}
                      onClick={() => send(task().id)}
                    >
                      Send {picksFor(task().id).length}
                    </button>
                  </div>
                </Show>
              </section>
            );
          }}
        </For>
      </Show>
    </div>
  );
}

// A task's heading: its name (with its kind's label) and room, what halts it
// (a quarrel in its room, or one that escalated there), the clock (whole
// seconds, rounded down; none without a clock, short under 10 s) and the work
// done of the work it takes, in crew-seconds. The title alone names the task
// in control labels, so they don't change while a halt comes and goes.
export function taskLine(
  task: Task,
  watch: Watch,
): {
  title: string;
  halt: string | null;
  clock: string | null;
  isShort: boolean;
  work: string;
} {
  const kind = TASK_KINDS[task.kind];
  const done = Math.floor(task.work / TICKS_PER_SECOND);
  const total = Math.floor(kind.work / TICKS_PER_SECOND);

  return {
    title: `${taskName(task, watch)} · ${title(task.roomId)}`,
    halt: HALT_WORDS[taskHalt(watch, task) ?? "none"],
    ...taskClock(task),
    work: `${done} / ${total} s`,
  };
}

// The clock as the heading and the deck marker show it: whole seconds, rounded
// down; none without a clock; short under 10 s.
export function taskClock(task: Task): { clock: string | null; isShort: boolean } {
  return {
    clock: task.clock === null ? null : minutesSeconds(task.clock),
    isShort: task.clock !== null && task.clock < SHORT_CLOCK,
  };
}

// Every opening and closing between two snapshots (no previous one as the
// panel mounts), in task-list order with the closings first, as one line; ""
// when there is none. Clock ticks never are. A closing is named as the player
// last saw it, from the previous snapshot, since its hook may have changed what
// the label reads; an opening, or a task that opened and closed between the
// two, from the new one.
export function taskTransitions(previous: Watch | null, watch: Watch): string {
  const closings: string[] = [];
  const openings: string[] = [];

  for (const task of watch.tasks) {
    const before = previous?.tasks.find((candidate) => candidate.id === task.id);

    if (!isPanelTask(task) || before?.state === task.state) {
      continue;
    }

    const name =
      previous !== null && before !== undefined && before.state === "open"
        ? taskName(before, previous)
        : taskName(task, watch);
    const where = `${name} in the ${task.roomId}`;

    if (task.state === "done") {
      closings.push(`${where} done`);
    } else if (task.state === "cleared") {
      // Only one the player saw open: a task cleared before it opened, or
      // inside one batch of ticks, closes silently (docs/adr/0015).
      if (before?.state === "open") {
        closings.push(`${where} cleared`);
      }
    } else if (task.state === "escalated" && TASK_KINDS[task.kind].haltsRoom === true) {
      closings.push(`${where} ran out, the ${task.roomId} stays halted`);
    } else if (task.state === "escalated") {
      closings.push(`${where} ran out`);
    } else if (task.state === "open") {
      openings.push(
        task.clock === null ? `${where} open` : `${where}, ${minutesSeconds(task.clock)} to act`,
      );
    }
  }

  return [...closings, ...openings].join(" · ");
}

// Every task but the breach, which nobody can be sent to: the sidebar's breach
// line and the deck's red marker show it instead (hud.tsx, deck-scene.ts).
// The panel's rows (open) and its expected line (pending), without the breach.
export function panelTasks(watch: Watch, state: "open" | "pending"): Task[] {
  return watch.tasks.filter((task) => isPanelTask(task) && task.state === state);
}

export function isPanelTask(task: Task): boolean {
  return task.kind !== "breach";
}

// Working while the sim counts their work; walking while the way to the slot
// is open; halted on their slot while a quarrel in the room stops its work;
// otherwise waiting (a closed door or a room without air in the way, or their
// own room without air for the tick before they drop the task).
export function crewPhase(watch: Watch, member: CrewMember): CrewPhase {
  if (isAtWork(watch, member)) {
    return "working";
  }

  const hasWay = slotRoute(watch, member) !== undefined;

  if (!isOnSlot(member)) {
    if (hasWay) {
      return "walking";
    }

    return "waiting";
  }

  const task = watch.tasks.find((candidate) => candidate.id === member.task);
  const isHalted = task !== undefined && taskHalt(watch, task) !== null;

  // On their slot in air, kept from work only by a quarrel in the room.
  if (hasWay && isHalted) {
    return "halted";
  }

  return "waiting";
}

// The picks each open task can still take, in pick order; a closed task's go.
// The same map when nothing is dropped, so an unchanged snapshot renders
// nothing new. A member picked, then sent on EVA, stays unpicked once back.
export function prunePicks(
  picks: ReadonlyMap<TaskId, readonly CrewId[]>,
  watch: Watch,
): ReadonlyMap<TaskId, readonly CrewId[]> {
  const next = new Map<TaskId, readonly CrewId[]>();
  let isChanged = false;

  for (const [taskId, crewIds] of picks) {
    const kept = crewIds.filter((crewId) => canSendCrew(watch, taskId, [crewId]));

    if (kept.length !== crewIds.length || kept.length === 0) {
      isChanged = true;
    }

    if (kept.length > 0) {
      next.set(taskId, kept);
    }
  }

  return isChanged ? next : picks;
}

// What is still to come: one task by name, more by count. Pending tasks show
// neither clock nor room.
export function expectedLine(watch: Watch): string {
  const pending = panelTasks(watch, "pending");
  const first = pending[0];

  if (pending.length === 1 && first !== undefined) {
    return `${taskName(first, watch)} expected`;
  }

  return `${pending.length} expected`;
}

// The kind's name, then what this task is about when the kind labels it:
// "Pod repair (pod 2)".
function taskName(task: Task, watch: Watch): string {
  const kind: TaskKindSpec = TASK_KINDS[task.kind];
  const label = kind.label?.(task, watch);

  return label === undefined ? kind.name : `${kind.name} (${label})`;
}

function minutesSeconds(ticks: number): string {
  const seconds = Math.floor(Math.max(0, ticks) / TICKS_PER_SECOND);

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function isTaskId(value: string | undefined): value is TaskId {
  return value !== undefined && /^task-\d+$/.test(value);
}

function title(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function pressed(isPressed: boolean): "true" | "false" {
  if (isPressed) {
    return "true";
  }

  return "false";
}
