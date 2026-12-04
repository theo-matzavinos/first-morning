import { afterEach, describe, expect, test, vi } from "vitest";

import {
  addTask,
  canCoverTeam,
  canLaunchEva,
  createShip,
  DRONE_PHASE_TICKS,
  isInRange,
  issue,
  startWatch,
  step,
  TASK_KINDS,
  type CrewId,
  type CrewMember,
  type Ship,
  type TargetKind,
  type Watch,
} from "../sim";
import {
  expeditionAnnouncement,
  haulAboard,
  hitsAnnounced,
  isTeamFull,
  memberLine,
} from "./eva-panel";

const COVER_CUE = "A drone can cover the EVA team now";

function stepUntil(watch: Watch, isDone: (current: Watch) => boolean): Watch {
  let current = watch;

  for (let count = 0; count < 2_000 && !isDone(current); count += 1) {
    current = step(current);
  }

  expect(isDone(current)).toBe(true);

  return current;
}

// The live line, given how many hits had been shown before the sortie ended.
function announcement(watch: Watch, hitsBeforeEnd = 0): string {
  if (watch.expedition === null) {
    throw new Error("an expedition watch needs an expedition");
  }

  return expeditionAnnouncement(watch, watch.expedition, hitsBeforeEnd);
}

// Seed 1's comet sortie, crossing out: the moment the first cover can go.
function crossingOut(): Watch {
  const team: CrewId[] = ["crew-2", "crew-7"];
  const start = startWatch({ ...createShip(1), expedition: "comet" }, 1);
  const ready = stepUntil(start, (current) => canLaunchEva(current, team));

  return stepUntil(issue(ready, { type: "launchEva", crewIds: team }), canCoverTeam);
}

describe("expeditionAnnouncement", () => {
  test("a drone that can cover the team is announced before the first hit", () => {
    const watch = crossingOut();

    expect(announcement(watch)).toBe(COVER_CUE);
    expect(announcement(issue(watch, { type: "coverTeam" }))).toBe("");
  });

  test("after the covering drone takes a hit, the hit and the free slot are both announced", () => {
    // Drone 1 took a hit while covering and is heading home; drone 2 is docked.
    const struck = structuredClone(issue(crossingOut(), { type: "coverTeam" }));
    const drone = struck.drones[0];

    if (drone === undefined || struck.expedition === null) {
      throw new Error("expected a drone and an expedition");
    }

    drone.phase = "returning";
    drone.ticksLeft = DRONE_PHASE_TICKS.returning;
    struck.expedition.hazards.push({ tick: struck.tick, struck: drone.id, kind: "ice-fragments" });

    expect(canCoverTeam(struck)).toBe(true);
    expect(announcement(struck)).toBe(
      `The drone took the hit from ice fragments, hit 1. ${COVER_CUE}`,
    );

    // Once the replacement is sent, the hit stays and the cue goes.
    const replaced = issue(struck, { type: "coverTeam" });

    expect(canCoverTeam(replaced)).toBe(false);
    expect(announcement(replaced)).toBe("The drone took the hit from ice fragments, hit 1");
  });

  test("the sortie's end names a hit that arrived with it, and only that", () => {
    const { ended, lost } = sortieEnded();

    if (ended.expedition === null) {
      throw new Error("an expedition watch needs an expedition");
    }

    const end = `1 is back aboard; 1 was lost`;
    const loss = `${lost.name}'s suit air ran out`;

    // The hit that killed the last one out came in the end's own batch.
    ended.expedition.hazards.push({ tick: ended.tick, struck: lost.id, kind: "ice-fragments" });

    expect(announcement(ended, 0)).toBe(
      `${end}. Ice fragments hit ${lost.name}'s suit, hit 1. ${loss}`,
    );

    // The same hit, shown while the sortie ran, isn't repeated when its
    // recipient's air runs out later.
    expect(announcement(ended, 1)).toBe(`${end}. ${loss}`);

    // The one who came back then died aboard: they returned, and both deaths
    // are named.
    const { back } = sortieEnded();
    const diedAboard = structuredClone(ended);
    const backAboard = diedAboard.crew.find((member) => member.id === back.id);

    if (backAboard !== undefined) {
      backAboard.alive = false;
    }

    expect(announcement(diedAboard, 1)).toBe(
      `1 returned; 1 was lost. ${loss}. ${back.name} died aboard`,
    );

    // A hit on the cover in the end's batch is named too, though nobody it
    // struck was lost.
    ended.expedition.hazards.push({ tick: ended.tick, struck: "drone-1", kind: "ice-fragments" });

    expect(announcement(ended, 1)).toBe(
      `${end}. The drone took the hit from ice fragments, hit 2. ${loss}`,
    );
  });
});

// Seed 1's comet sortie, over: crew-7 came back and crew-2 died outside.
function sortieEnded() {
  const ended = structuredClone(issue(crossingOut(), { type: "coverTeam" }));
  const lost = ended.crew.find((member) => member.id === "crew-2");
  const back = ended.crew.find((member) => member.id === "crew-7");

  if (lost === undefined || back === undefined || ended.expedition === null) {
    throw new Error("expected the team and an expedition");
  }

  back.eva = null;
  ended.expedition.returned.push(back.id);
  lost.alive = false;

  // As a suit death leaves it.
  if (lost.eva !== null) {
    lost.eva.suitAir = 0;
  }

  return { ended, lost, back };
}

describe("hitsAnnounced", () => {
  test("follows the hit count while the sortie runs and freezes once it is over", () => {
    const running = structuredClone(crossingOut());

    if (running.expedition === null) {
      throw new Error("an expedition watch needs an expedition");
    }

    running.expedition.hazards.push({
      tick: running.tick,
      struck: "crew-2",
      kind: "ice-fragments",
    });

    expect(hitsAnnounced(0, running, running.expedition)).toBe(1);

    const { ended } = sortieEnded();

    if (ended.expedition === null) {
      throw new Error("an expedition watch needs an expedition");
    }

    ended.expedition.hazards.push(
      { tick: ended.tick, struck: "crew-2", kind: "ice-fragments" },
      { tick: ended.tick, struck: "drone-1", kind: "ice-fragments" },
    );

    expect(hitsAnnounced(1, ended, ended.expedition)).toBe(1);
  });
});

describe("haulAboard", () => {
  test("names a landed record with the feedstock and water", () => {
    const watch = structuredClone(crossingOut());

    if (watch.expedition === null) {
      throw new Error("an expedition watch needs an expedition");
    }

    expect(haulAboard(watch, watch.expedition)).toBe("nothing");

    watch.recoveredRecord = true;

    expect(haulAboard(watch, watch.expedition)).toBe("the record");

    watch.expedition.landed = { feedstock: 28, water: 3 };

    expect(haulAboard(watch, watch.expedition)).toBe("28 feedstock, 3 water · the record");
  });
});

describe("a sickness on the EVA team", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Seed 1's fresh ship has a medic; the patient is someone else.
  const SHIP = createShip(1);
  const PATIENT = SHIP.crew.find((person) => person.skill?.kind !== "medicine")?.id ?? "crew-1";

  // The target's watch with one sickness about the patient, open from the
  // first tick and no other incidents (no seeded sickness or fault; the bank
  // is sound, so no pod alarm), launched with the patient alone once
  // it is in range.
  function launched(target: TargetKind = "comet", seed = 7): Watch {
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValueOnce([]);
    vi.spyOn(TASK_KINDS.fault, "seed").mockReturnValueOnce([]);

    const ship: Ship = { ...SHIP, expedition: target };
    const watch = startWatch(ship, seed);

    addTask(
      watch.tasks,
      { kind: "sickness", roomId: "medbay", x: 12, y: 8, opensAt: 0, subject: PATIENT },
      0,
    );

    return issue(stepUntil(watch, isInRange), { type: "launchEva", crewIds: [PATIENT] });
  }

  function patientOf(watch: Watch): CrewMember {
    const patient = watch.crew.find((member) => member.id === PATIENT);

    if (patient === undefined) {
      throw new Error(`expected ${PATIENT} in the watch`);
    }

    return patient;
  }

  // The snapshot after the tick on which the sickness runs out.
  function expire(watch: Watch, change: (draft: Watch) => void = () => {}): Watch {
    const draft = structuredClone(watch);
    const sickness = draft.tasks.find((task) => task.kind === "sickness");

    if (sickness === undefined) {
      throw new Error("expected a sickness");
    }

    sickness.clock = 1;
    change(draft);

    return step(draft);
  }

  function sortieLine(watch: Watch): { line: string; row: string } {
    if (watch.expedition === null) {
      throw new Error("an expedition watch needs an expedition");
    }

    return {
      line: announcement(watch),
      row: memberLine(patientOf(watch), watch.expedition),
    };
  }

  test("a pick who dies before launch no longer fills a place on the team", () => {
    vi.spyOn(TASK_KINDS.sickness, "seed").mockReturnValueOnce([]);

    const aboard = startWatch({ ...SHIP, expedition: "comet" }, 7);

    addTask(
      aboard.tasks,
      { kind: "sickness", roomId: "medbay", x: 12, y: 8, opensAt: 0, subject: PATIENT },
      0,
    );

    const others = aboard.crew.filter((member) => member.id !== PATIENT).map((member) => member.id);
    const picks: CrewId[] = [PATIENT, ...others.slice(0, 2)];

    expect(isTeamFull(aboard, picks)).toBe(true);

    const after = expire(aboard);

    expect(patientOf(after).alive).toBe(false);
    expect(isTeamFull(after, picks)).toBe(false);
    expect(isTeamFull(after, [...picks, ...others.slice(2, 3)])).toBe(true);
  });

  test("dying on the walk to the airlock: nobody left the ship", () => {
    const shortWalk = stepUntil(
      launched(),
      (current) => patientOf(step(step(current))).eva?.phase === "outbound",
    );
    const after = expire(shortWalk);

    expect(patientOf(after)).toMatchObject({ alive: false, eva: null });
    expect(announcement(after)).toBe("Nobody left the ship");
  });

  // The snapshot before the tick they step through (they die on it), or one
  // with them at work out there.
  const OUTSIDE: [string, (current: Watch) => boolean][] = [
    [
      "on the tick they step through",
      (current) => patientOf(step(current)).eva?.phase === "outbound",
    ],
    ["at work outside", (current) => patientOf(current).eva?.phase === "working"],
  ];

  test.each(OUTSIDE)("dying %s: lost outside, of illness", (_, isThere) => {
    const outside = stepUntil(launched(), isThere);
    const name = patientOf(outside).name;

    expect(sortieLine(expire(outside))).toEqual({
      line: `Nobody came back. ${name} died of illness outside`,
      row: "lost outside",
    });
  });

  test("landing on the tick it runs out: returned, and died aboard", () => {
    // Seed 2's derelict probe, recalled as soon as the patient is at work.
    const out = stepUntil(launched("derelict-probe", 2), (current) => {
      return patientOf(current).eva?.phase === "working";
    });
    const recalled = issue(out, { type: "recall" });
    const lastCrossing = stepUntil(
      recalled,
      (current) => step(current).expedition?.returned.includes(PATIENT) === true,
    );
    const name = patientOf(lastCrossing).name;

    expect(sortieLine(expire(lastCrossing))).toEqual({
      line: `1 returned. ${name} died aboard`,
      row: "died aboard",
    });
  });

  test("suit air running out on the same tick: the suit death stands", () => {
    const outside = stepUntil(launched(), (current) => patientOf(current).eva?.phase === "working");
    const name = patientOf(outside).name;
    const after = expire(outside, (draft) => {
      const eva = draft.crew.find((member) => member.id === PATIENT)?.eva;

      if (eva !== undefined && eva !== null) {
        eva.suitAir = 1;
      }
    });

    expect(sortieLine(after)).toEqual({
      line: `Nobody came back. ${name}'s suit air ran out`,
      row: "lost outside",
    });
  });
});
