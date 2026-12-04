import { For, Show } from "solid-js";

import {
  canCoverTeam,
  canLaunchEva,
  canRecall,
  CROSSING_TICKS,
  EVA_TEAM_MAX,
  isInRange,
  TICKS_PER_SECOND,
  type Command,
  type CrewId,
  type CrewMember,
  type EvaPhase,
  type Expedition,
  type HazardKind,
  type TargetKind,
  type Watch,
} from "../sim";

// The expedition part of the sidebar: the target, what has come aboard, and
// the EVA team, from the picks through launch, cover and recall to who came
// back. The crew are picked with the Pick toggles in the crew list (the HUD
// owns the picks); this panel launches them.

const TARGET_NAMES: Record<TargetKind, string> = {
  comet: "Comet",
  "derelict-probe": "Derelict probe",
  "debris-field": "Debris field",
};

const HAZARD_NAMES: Record<HazardKind, string> = {
  "ice-fragments": "Ice fragments",
  "live-reactor": "The live reactor",
  "hull-collapse": "A hull collapse",
  "drifting-debris": "Drifting debris",
};

const PHASE_NAMES: Record<EvaPhase, string> = {
  "to-airlock": "to the airlock",
  outbound: "crossing out",
  working: "working",
  returning: "coming back",
};

type EvaPanelProps = {
  watch: Watch;
  expedition: Expedition;
  playable: boolean;
  // In pick order.
  picks: readonly CrewId[];
  onCommand: (command: Command) => void;
};

export function EvaPanel(props: EvaPanelProps) {
  let heading: HTMLHeadingElement | undefined;
  const team = () => launchable(props.watch, props.picks);

  // Launch, Recall and Cover leave focus on the team heading: each can disable
  // itself once pressed, and Recall is the next tab stop after the heading.
  function send(command: Command): void {
    props.onCommand(command);
    heading?.focus();
  }

  return (
    <>
      <p class="hud-line">
        Target <strong>{targetLine(props.watch, props.expedition)}</strong>
      </p>
      <p class="hud-line">
        Haul aboard <strong>{haulAboard(props.watch, props.expedition)}</strong>
      </p>

      <h2 class="hud-heading" tabindex="-1" ref={(element) => (heading = element)}>
        EVA team
      </h2>
      <Show
        when={props.expedition.launched}
        fallback={
          <>
            <p class="hud-note">
              Pick up to {EVA_TEAM_MAX} crew below
              {isInRange(props.watch) ? "" : ", then launch once the target is in range"}.
            </p>
            <button
              type="button"
              class="hud-wide"
              disabled={!props.playable || !canLaunchEva(props.watch, team())}
              onClick={() => send({ type: "launchEva", crewIds: team() })}
            >
              Launch EVA ({team().length})
            </button>
          </>
        }
      >
        <ul class="hud-team">
          <For each={teamOf(props.watch, props.expedition)} keyed={(member) => member.id}>
            {(member) => (
              <li class={{ "is-dead": !member().alive }}>
                {member().name} · {memberLine(member(), props.expedition)}
              </li>
            )}
          </For>
        </ul>
        <p class="hud-note">
          Coming back from the target takes {suitClock(CROSSING_TICKS)} of suit air (less from
          partway out); recall before a working member's clock falls below it.
        </p>
        <Show when={teamOf(props.watch, props.expedition).length === 0}>
          <p class="hud-note">Nobody left the ship.</p>
        </Show>
        <div class="hud-ship">
          <button
            type="button"
            disabled={!props.playable || !canRecall(props.watch)}
            onClick={() => send({ type: "recall" })}
          >
            Recall team
          </button>
          <button
            type="button"
            disabled={!props.playable || !canCoverTeam(props.watch)}
            onClick={() => send({ type: "coverTeam" })}
          >
            Cover the team
          </button>
        </div>
      </Show>
    </>
  );
}

// The team is full once as many picks as it holds can still go; a pick who
// died since (as of a sickness) no longer takes a place.
export function isTeamFull(watch: Watch, picks: readonly CrewId[]): boolean {
  return launchable(watch, picks).length >= EVA_TEAM_MAX;
}

// The picks that can still go: alive and aboard, in pick order.
export function launchable(watch: Watch, picks: readonly CrewId[]): CrewId[] {
  return picks.filter((crewId) => {
    const member = watch.crew.find((candidate) => candidate.id === crewId);

    return member !== undefined && member.alive && member.eva === null;
  });
}

// Everyone who went: on EVA now, lost outside or back aboard, in crew order.
// A walker recalled before the airlock never went.
function teamOf(watch: Watch, expedition: Expedition): CrewMember[] {
  return watch.crew.filter(
    (member) => member.eva !== null || expedition.returned.includes(member.id),
  );
}

function hitsOn(expedition: Expedition, crewId: CrewId): number {
  return expedition.hazards.filter((hazard) => hazard.struck === crewId).length;
}

// A team row's state: lost outside (died with their EVA on), died aboard (died
// after coming back, as of a sickness), back aboard, or out on EVA.
export function memberLine(member: CrewMember, expedition: Expedition): string {
  const hits = hitsOn(expedition, member.id);
  const parts: string[] = [];
  const eva = member.eva;

  if (!member.alive && expedition.returned.includes(member.id)) {
    parts.push("died aboard");
  } else if (!member.alive) {
    parts.push("lost outside");
  } else if (eva === null) {
    parts.push("back aboard");
  } else {
    parts.push(PHASE_NAMES[eva.phase], `air ${suitClock(eva.suitAir)}`);

    const carried = haulLine(eva.carried);

    parts.push(carried === "nothing" ? "carrying nothing" : carried);

    if (eva.carried.record) {
      parts.push("the record");
    }
  }

  if (hits > 0) {
    parts.push(`${hits} ${hits === 1 ? "hit" : "hits"}`);
  }

  return parts.join(" · ");
}

// Whole seconds left, rounded down: a clock at the crossing time (0:15) always
// has enough air to get back.
function suitClock(ticks: number): string {
  const seconds = Math.floor(Math.max(0, ticks) / TICKS_PER_SECOND);

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// What has come aboard: the landed feedstock and water, and a probe's record
// once it has landed.
export function haulAboard(watch: Watch, expedition: Expedition): string {
  const pools = haulLine(expedition.landed);

  if (!watch.recoveredRecord) {
    return pools;
  }

  return pools === "nothing" ? "the record" : `${pools} · the record`;
}

function haulLine(haul: { feedstock: number; water: number }): string {
  const parts: string[] = [];

  if (haul.feedstock > 0) {
    parts.push(`${haul.feedstock} feedstock`);
  }

  if (haul.water > 0) {
    parts.push(`${haul.water} water`);
  }

  if (parts.length === 0) {
    return "nothing";
  }

  return parts.join(", ");
}

function targetLine(watch: Watch, expedition: Expedition): string {
  const name = TARGET_NAMES[expedition.target];

  if (!isInRange(watch)) {
    return `${name} · approaching`;
  }

  if (expedition.left.feedstock === 0 && expedition.left.water === 0) {
    return `${name} · picked clean`;
  }

  return `${name} · in range`;
}

// "1 is", "2 are": a count and the verb that agrees with it.
function countLine(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// The sortie is over once it launched and nobody alive is outside.
function isSortieOver(watch: Watch, expedition: Expedition): boolean {
  return expedition.launched && !watch.crew.some((member) => member.alive && member.eva !== null);
}

// The live region's hit count, folded over the snapshots it is shown: the
// count while the sortie runs (each of those snapshots names its newest hit),
// frozen once it is over, so the end can tell a hit that arrived with it from
// one already announced.
export function hitsAnnounced(previous: number, watch: Watch, expedition: Expedition): number {
  return isSortieOver(watch, expedition) ? previous : expedition.hazards.length;
}

// The live region's text in an expedition watch: the sortie's end, or the
// newest hit (with its count, so a repeated phrase still changes), who has
// been lost, and whenever a drone can cover the team, that it can (also after
// a hit frees the slot); before launch, that the target is in range.
// `hitsBeforeEnd` is `hitsAnnounced` over the snapshots shown so far.
export function expeditionAnnouncement(
  watch: Watch,
  expedition: Expedition,
  hitsBeforeEnd: number,
): string {
  const lost = watch.crew.filter((member) => !member.alive && member.eva !== null);
  const diedAboard = watch.crew.filter(
    (member) => !member.alive && expedition.returned.includes(member.id),
  );
  const losses: string[] = [];

  // Suit air left on someone lost outside means sickness took them, not the
  // suit; anyone who came back and died since died aboard.
  for (const member of lost) {
    if ((member.eva?.suitAir ?? 0) > 0) {
      losses.push(`${member.name} died of illness outside`);
    } else {
      losses.push(`${member.name}'s suit air ran out`);
    }
  }

  for (const member of diedAboard) {
    losses.push(`${member.name} died aboard`);
  }

  const newest = expedition.hazards.at(-1);
  const newestHit =
    newest === undefined
      ? null
      : `${hitLine(watch, newest.struck, newest.kind)}, hit ${expedition.hazards.length}`;

  if (isSortieOver(watch, expedition)) {
    const parts = [sortieEnd(expedition.returned.length, lost.length, diedAboard.length > 0)];

    // A hit that arrived in the same batch as the end (one that killed the
    // last one out, or struck their cover) was never shown, so the end names
    // it; the losses stay, so each is named.
    if (newestHit !== null && expedition.hazards.length > hitsBeforeEnd) {
      parts.push(newestHit);
    }

    return [...parts, ...losses].join(". ");
  }

  const parts: string[] = [];

  if (newestHit !== null) {
    parts.push(newestHit);
  }

  parts.push(...losses);

  if (canCoverTeam(watch)) {
    parts.push("A drone can cover the EVA team now");
  }

  if (parts.length > 0) {
    return parts.join(". ");
  }

  if (!expedition.launched && isInRange(watch)) {
    return `The ${TARGET_NAMES[expedition.target].toLowerCase()} is in range`;
  }

  return "";
}

// How the sortie ended. Once someone who came back has died, the count says
// they returned rather than that they are back aboard.
function sortieEnd(returned: number, lost: number, hasDiedAboard: boolean): string {
  if (returned === 0 && lost === 0) {
    return "Nobody left the ship";
  }

  if (returned === 0) {
    return "Nobody came back";
  }

  let back = `${countLine(returned, "is", "are")} back aboard`;

  if (hasDiedAboard) {
    back = `${returned} returned`;
  }

  if (lost > 0) {
    return `${back}; ${countLine(lost, "was", "were")} lost`;
  }

  if (returned === 1) {
    return back;
  }

  if (hasDiedAboard) {
    return `All ${returned} returned`;
  }

  return `All ${returned} are back aboard`;
}

function hitLine(watch: Watch, struck: string, kind: HazardKind): string {
  const member = watch.crew.find((candidate) => candidate.id === struck);

  if (member === undefined) {
    return `The drone took the hit from ${HAZARD_NAMES[kind].toLowerCase()}`;
  }

  return `${HAZARD_NAMES[kind]} hit ${member.name}'s suit`;
}
