import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  AIRLOCK,
  canCoverTeam,
  canEndWatch,
  canLaunchEva,
  canRecall,
  createShip,
  CROSSING_TICKS,
  DECK,
  endWatch,
  isInRange,
  issue,
  SITE_SPOTS,
  startWatch,
  step,
  SUIT_AIR_TICKS,
  TARGETS,
  TASK_KINDS,
  TICKS_PER_SECOND,
  type CrewId,
  type CrewMember,
  type Eva,
  type RoomId,
  type TargetKind,
  type Watch,
} from "./index";
import { nextFloat } from "./rng";

// About EVA alone: seed 7's expeditions seed no incident, and no fallback
// incident (docs/adr/0015) fills them, so End watch waits only on the team.
beforeEach(() => {
  vi.spyOn(TASK_KINDS.breach, "fallback").mockReturnValue(null);
  vi.spyOn(TASK_KINDS.fault, "fallback").mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function expeditionWatch(target: TargetKind, seed = 7): Watch {
  return startWatch({ ...createShip(seed), expedition: target }, seed);
}

// A test-owned copy with direct edits: Watch is plain public data.
function edit(watch: Watch, change: (draft: Watch) => void): Watch {
  const draft = structuredClone(watch);

  change(draft);

  return draft;
}

function runUntil(watch: Watch, isDone: (current: Watch) => boolean, limit = 10_000): Watch {
  let current = watch;

  for (let count = 0; count < limit; count += 1) {
    if (isDone(current)) {
      return current;
    }

    current = step(current);
  }

  throw new Error(`not done after ${limit} ticks`);
}

// An RNG state whose next `count` draws pass `accept`.
function rngWhere(accept: (draws: number[]) => boolean, count: number): number {
  for (let state = 1; state < 1_000_000; state += 1) {
    const source = { rng: state };
    const draws = Array.from({ length: count }, () => nextFloat(source));

    if (accept(draws)) {
      return state;
    }
  }

  throw new Error("no such RNG state");
}

// Every hazard roll in a tick misses, however many draws crew aboard take
// first (a hazard's chance is at most 1 in 400).
const CALM = rngWhere((draws) => draws.every((draw) => draw > 0.01), 40);

function calmStep(watch: Watch): Watch {
  return step(edit(watch, (draft) => (draft.rng = CALM)));
}

function runCalm(watch: Watch, ticks: number): Watch {
  let current = watch;

  for (let count = 0; count < ticks; count += 1) {
    current = calmStep(current);
  }

  return current;
}

function runCalmUntil(watch: Watch, isDone: (current: Watch) => boolean, limit = 10_000): Watch {
  let current = watch;

  for (let count = 0; count < limit; count += 1) {
    if (isDone(current)) {
      return current;
    }

    current = calmStep(current);
  }

  throw new Error(`not done after ${limit} ticks`);
}

function chanceOf(target: TargetKind): number {
  return 1 / (TARGETS[target].hazardEverySeconds * TICKS_PER_SECOND);
}

function member(watch: Watch, crewId: CrewId): CrewMember {
  const found = watch.crew.find((candidate) => candidate.id === crewId);

  if (found === undefined) {
    throw new Error(`no ${crewId}`);
  }

  return found;
}

function evaOf(watch: Watch, crewId: CrewId): Eva {
  const eva = member(watch, crewId).eva;

  if (eva === null) {
    throw new Error(`${crewId} is not on EVA`);
  }

  return eva;
}

function placeIn(draft: Watch, crewId: CrewId, roomId: RoomId): void {
  const room = DECK.rooms[roomId];
  const target = member(draft, crewId);

  target.roomId = roomId;
  target.x = room.x + room.width / 2;
  target.y = room.y + room.height / 2;
  target.activity = "idle";
  target.route = [];
  target.target = null;
}

// Launched, with these members already past the airlock in `phase`.
function outside(watch: Watch, crewIds: CrewId[], eva: Partial<Eva> = {}): Watch {
  return edit(watch, (draft) => {
    if (draft.expedition === null) {
      throw new Error("an expedition watch needs an expedition");
    }

    draft.expedition.launched = true;

    crewIds.forEach((crewId, spot) => {
      const target = member(draft, crewId);
      const crossed = eva.crossed ?? CROSSING_TICKS;
      const at = SITE_SPOTS[spot] ?? AIRLOCK;

      target.eva = {
        phase: "working",
        crossed,
        suitAir: SUIT_AIR_TICKS,
        spot,
        work: 0,
        carried: { feedstock: 0, water: 0, record: false },
        ...eva,
      };
      target.activity = "eva";
      target.roomId = "corridor";
      target.target = null;
      target.route = [];
      target.x = AIRLOCK.x + ((at.x - AIRLOCK.x) * crossed) / CROSSING_TICKS;
      target.y = AIRLOCK.y + ((at.y - AIRLOCK.y) * crossed) / CROSSING_TICKS;
    });
  });
}

// Everyone else dead, so nobody aboard draws from the RNG before the hazard
// rolls a test forces.
function onlyTeam(watch: Watch, crewIds: CrewId[]): Watch {
  return edit(watch, (draft) => {
    for (const person of draft.crew) {
      if (!crewIds.includes(person.id)) {
        person.alive = false;
      }
    }
  });
}

function inRange(target: TargetKind, seed = 7): Watch {
  return runCalmUntil(expeditionWatch(target, seed), isInRange);
}

// The first seed whose probe holds a record, or holds none.
function probeSeed(hasRecord: boolean): number {
  for (let seed = 1; seed < 1_000; seed += 1) {
    if ((expeditionWatch("derelict-probe", seed).expedition?.recordSearch !== null) === hasRecord) {
      return seed;
    }
  }

  throw new Error("no such probe");
}

describe("launch", () => {
  test("needs the target in range, 1–3 distinct living crew aboard, and only once", () => {
    const early = expeditionWatch("comet");
    const ready = inRange("comet");
    const dead = edit(ready, (draft) => (member(draft, "crew-2").alive = false));

    expect(early.expedition?.inRangeTick).toBeGreaterThan(0);
    expect(canLaunchEva(early, ["crew-1"])).toBe(false);
    expect(canLaunchEva(ready, [])).toBe(false);
    expect(canLaunchEva(ready, ["crew-1", "crew-2", "crew-3", "crew-4"])).toBe(false);
    expect(canLaunchEva(ready, ["crew-1", "crew-1"])).toBe(false);
    expect(canLaunchEva(ready, ["crew-99"])).toBe(false);
    expect(canLaunchEva(dead, ["crew-1", "crew-2"])).toBe(false);
    expect(canLaunchEva(ready, ["crew-1"])).toBe(true);
    expect(canLaunchEva(ready, ["crew-1", "crew-2", "crew-3"])).toBe(true);

    const launched = issue(ready, { type: "launchEva", crewIds: ["crew-1"] });

    expect(issue(early, { type: "launchEva", crewIds: ["crew-1"] })).toBe(early);
    expect(canLaunchEva(launched, ["crew-2"])).toBe(false);
    expect(issue(launched, { type: "launchEva", crewIds: ["crew-2"] })).toBe(launched);
  });

  test("a watch without an expedition refuses every EVA command", () => {
    const watch = runUntil(startWatch(createShip(7), 7), (current) => current.tick >= 400);

    expect(issue(watch, { type: "launchEva", crewIds: ["crew-1"] })).toBe(watch);
    expect(issue(watch, { type: "coverTeam" })).toBe(watch);
    expect(issue(watch, { type: "recall" })).toBe(watch);
  });

  test("walkers go to the airlock without their needs rising, then cross in 15 s", () => {
    const ready = edit(inRange("comet"), (draft) => placeIn(draft, "crew-1", "quarters"));
    const launched = issue(ready, { type: "launchEva", crewIds: ["crew-1"] });
    const needs = { ...member(launched, "crew-1").needs };

    expect(member(launched, "crew-1").activity).toBe("eva");
    expect(evaOf(launched, "crew-1").phase).toBe("to-airlock");

    const left = runCalmUntil(
      launched,
      (current) => evaOf(current, "crew-1").phase !== "to-airlock",
    );

    expect(member(left, "crew-1")).toMatchObject({
      x: AIRLOCK.x,
      y: AIRLOCK.y,
      roomId: "corridor",
      needs,
    });
    expect(evaOf(left, "crew-1")).toMatchObject({ phase: "outbound", crossed: 0 });

    const halfway = runCalm(left, CROSSING_TICKS / 2);
    const spot = SITE_SPOTS[0];

    expect(member(halfway, "crew-1").x).toBeCloseTo((AIRLOCK.x + (spot?.x ?? 0)) / 2);
    expect(member(halfway, "crew-1").y).toBeCloseTo((AIRLOCK.y + (spot?.y ?? 0)) / 2);
    expect(evaOf(runCalm(left, CROSSING_TICKS - 1), "crew-1").phase).toBe("outbound");

    const arrived = runCalm(left, CROSSING_TICKS);

    expect(evaOf(arrived, "crew-1").phase).toBe("working");
    expect(member(arrived, "crew-1")).toMatchObject({ x: spot?.x, y: spot?.y });
  });

  test("a closed door leaves a walker waiting until it opens", () => {
    const ready = edit(inRange("comet"), (draft) => {
      placeIn(draft, "crew-1", "quarters");
      draft.doors["corridor-quarters"].open = false;
    });
    const launched = issue(ready, { type: "launchEva", crewIds: ["crew-1"] });
    const waiting = runCalm(launched, 200);

    expect(member(waiting, "crew-1")).toMatchObject({ roomId: "quarters", x: 4, y: 2 });
    expect(evaOf(waiting, "crew-1").phase).toBe("to-airlock");

    const opened = issue(waiting, { type: "toggleDoor", doorId: "corridor-quarters" });

    expect(evaOf(runCalm(opened, 200), "crew-1").phase).not.toBe("to-airlock");
  });

  test("a walker whose room loses its air drops the order and flees", () => {
    const ready = edit(inRange("comet"), (draft) => placeIn(draft, "crew-1", "quarters"));
    const launched = issue(ready, { type: "launchEva", crewIds: ["crew-1"] });
    const airless = edit(launched, (draft) => (draft.rooms.quarters.air = 0));
    const next = calmStep(airless);

    expect(member(next, "crew-1").eva).toBeNull();
    expect(member(next, "crew-1").activity).toBe("fleeing");
  });
});

describe("haul", () => {
  test("each member takes one whole unit every ticksPerUnit working ticks", () => {
    const ticksPerUnit = TARGETS["debris-field"].ticksPerUnit;
    const working = outside(inRange("debris-field"), ["crew-1", "crew-2"]);
    const later = runCalm(working, ticksPerUnit * 3 - 1);

    expect(evaOf(later, "crew-1").carried.feedstock).toBe(2);
    expect(evaOf(calmStep(later), "crew-1").carried.feedstock).toBe(3);
    expect(evaOf(calmStep(later), "crew-2").carried.feedstock).toBe(3);
    expect(calmStep(later).expedition?.left.feedstock).toBe(
      TARGETS["debris-field"].haul.feedstock - 6,
    );
  });

  test("three members on the last unit: the first in crew order takes it", () => {
    const ticksPerUnit = TARGETS["debris-field"].ticksPerUnit;
    const lastUnit = edit(
      outside(inRange("debris-field"), ["crew-1", "crew-2", "crew-3"], { work: ticksPerUnit - 1 }),
      (draft) => {
        if (draft.expedition !== null) {
          draft.expedition.left.feedstock = 1;
        }
      },
    );
    const next = calmStep(lastUnit);

    expect(evaOf(next, "crew-1").carried.feedstock).toBe(1);
    expect(evaOf(next, "crew-2").carried.feedstock).toBe(0);
    expect(evaOf(next, "crew-3").carried.feedstock).toBe(0);
    expect(next.expedition?.left.feedstock).toBe(0);
  });

  test("a comet's units alternate by share taken, feedstock first on a tie", () => {
    const ticksPerUnit = TARGETS.comet.ticksPerUnit;
    const first = calmStep(outside(inRange("comet"), ["crew-1"], { work: ticksPerUnit - 1 }));

    expect(evaOf(first, "crew-1").carried).toMatchObject({ feedstock: 1, water: 0 });

    // 1/30 feedstock is ahead of water until water reaches 5/150, a tie.
    const sixth = runCalm(first, ticksPerUnit * 5);

    expect(evaOf(sixth, "crew-1").carried).toMatchObject({ feedstock: 1, water: 5 });
    expect(evaOf(runCalm(sixth, ticksPerUnit), "crew-1").carried).toMatchObject({
      feedstock: 2,
      water: 5,
    });
  });

  test("a comet picked clean lands exactly its cap", () => {
    const comet = TARGETS.comet.haul;
    const start = outside(inRange("comet"), ["crew-1", "crew-2"], { suitAir: 100_000 });
    const clean = runCalmUntil(start, (current) => {
      const left = current.expedition?.left;

      return left?.feedstock === 0 && left.water === 0;
    });
    const carried = [evaOf(clean, "crew-1").carried, evaOf(clean, "crew-2").carried];

    expect(carried.reduce((sum, haul) => sum + haul.feedstock, 0)).toBe(comet.feedstock);
    expect(carried.reduce((sum, haul) => sum + haul.water, 0)).toBe(comet.water);

    const home = runCalmUntil(issue(clean, { type: "recall" }), canEndWatch);

    expect(home.expedition?.landed).toEqual({ feedstock: comet.feedstock, water: comet.water });
    expect(home.resources.feedstock - start.resources.feedstock).toBe(comet.feedstock);
  });

  test("a member back aboard lands their haul and is idle at the airlock", () => {
    const returning = outside(inRange("comet"), ["crew-1"], {
      phase: "returning",
      crossed: 1,
      carried: { feedstock: 5, water: 7, record: false },
    });
    const home = calmStep(returning);
    // The same tick with nothing carried, for the water meals and hydroponics use.
    const emptyHanded = calmStep(
      edit(returning, (draft) => (evaOf(draft, "crew-1").carried.water = 0)),
    );

    expect(member(home, "crew-1")).toMatchObject({
      eva: null,
      activity: "idle",
      roomId: "corridor",
      x: AIRLOCK.x,
      y: AIRLOCK.y,
    });
    expect(home.resources.feedstock).toBe(returning.resources.feedstock + 5);
    expect(home.resources.water - emptyHanded.resources.water).toBeCloseTo(7, 9);
    expect(home.expedition?.landed).toEqual({ feedstock: 5, water: 7 });
    expect(canEndWatch(home)).toBe(true);
  });
});

describe("suit air", () => {
  test("drains one tick per tick outside, never on the way to the airlock", () => {
    const working = outside(inRange("debris-field"), ["crew-1"]);
    const walking = issue(inRange("debris-field"), { type: "launchEva", crewIds: ["crew-1"] });

    expect(evaOf(runCalm(working, 10), "crew-1").suitAir).toBe(SUIT_AIR_TICKS - 10);
    expect(evaOf(calmStep(walking), "crew-1").suitAir).toBe(SUIT_AIR_TICKS);
  });

  test.each([
    [CROSSING_TICKS, true],
    [CROSSING_TICKS - 1, false],
  ])("recalled from the target with %i ticks of air: back alive is %s", (suitAir, isAlive) => {
    const working = outside(inRange("debris-field"), ["crew-1"], {
      suitAir,
      carried: { feedstock: 4, water: 0, record: false },
    });
    const recalled = issue(working, { type: "recall" });
    const end = runCalm(recalled, CROSSING_TICKS);
    const after = member(end, "crew-1");

    expect(after.alive).toBe(isAlive);
    expect(end.expedition?.landed.feedstock).toBe(isAlive ? 4 : 0);
    expect(end.resources.feedstock).toBe(recalled.resources.feedstock + (isAlive ? 4 : 0));

    if (!isAlive) {
      // Dead outside: eva kept for the deck, one tick short of the airlock.
      expect(after.eva).toMatchObject({ phase: "returning", crossed: 1, suitAir: 0 });
    }
  });

  test("everyone dead outside, crew aboard: End watch unlocks", () => {
    const dying = outside(inRange("debris-field"), ["crew-1", "crew-2"], { suitAir: 1 });

    expect(canEndWatch(dying)).toBe(false);

    const dead = calmStep(dying);

    expect(dead.crew.filter((person) => !person.alive).map((person) => person.id)).toEqual([
      "crew-1",
      "crew-2",
    ]);
    expect(dead.failure).toBeNull();
    expect(canEndWatch(dead)).toBe(true);
  });
});

describe("outside", () => {
  test("the ship's air doesn't touch anyone past the airlock", () => {
    const working = outside(inRange("debris-field"), ["crew-1"]);
    const airless = edit(working, (draft) => {
      for (const room of Object.values(draft.rooms)) {
        room.air = 0;
      }
    });
    const later = runCalm(airless, 150);

    expect(member(later, "crew-1")).toMatchObject({ alive: true, ticksWithoutAir: 0 });
    expect(evaOf(later, "crew-1").phase).toBe("working");
  });
});

describe("hazards", () => {
  test("a hit costs the target's suit air and is logged on the tick that shows it", () => {
    const hit = rngWhere((draws) => (draws[0] ?? 1) < chanceOf("derelict-probe"), 1);
    const working = onlyTeam(outside(inRange("derelict-probe"), ["crew-1"]), ["crew-1"]);
    const struck = step(edit(working, (draft) => (draft.rng = hit)));
    const cost = TARGETS["derelict-probe"].hazardSuitAirSeconds * TICKS_PER_SECOND;

    expect(evaOf(struck, "crew-1").suitAir).toBe(SUIT_AIR_TICKS - cost - 1);
    expect(struck.expedition?.hazards).toHaveLength(1);
    expect(struck.expedition?.hazards[0]).toMatchObject({ tick: struck.tick, struck: "crew-1" });
    expect(TARGETS["derelict-probe"].hazards).toContain(struck.expedition?.hazards[0]?.kind);
  });

  test("a probe's hit is either of its hazards, as the roll picks", () => {
    const { hazards } = TARGETS["derelict-probe"];
    const chance = chanceOf("derelict-probe");
    const working = onlyTeam(outside(inRange("derelict-probe"), ["crew-1"]), ["crew-1"]);
    const kinds = hazards.map((_, index) => {
      const state = rngWhere(
        (draws) =>
          (draws[0] ?? 1) < chance && Math.floor((draws[1] ?? 0) * hazards.length) === index,
        2,
      );

      return step(edit(working, (draft) => (draft.rng = state))).expedition?.hazards[0]?.kind;
    });

    // The approved names, not the list the picker reads.
    expect(kinds).toEqual(["live-reactor", "hull-collapse"]);
  });

  test("the tick a member reaches the target, they work and can be hit", () => {
    const hit = rngWhere((draws) => (draws[0] ?? 1) < chanceOf("comet"), 1);
    const arriving = onlyTeam(
      outside(inRange("comet"), ["crew-1"], { phase: "outbound", crossed: CROSSING_TICKS - 1 }),
      ["crew-1"],
    );
    const arrived = step(edit(arriving, (draft) => (draft.rng = hit)));

    expect(evaOf(arrived, "crew-1")).toMatchObject({ phase: "working", work: 1 });
    expect(arrived.expedition?.hazards).toHaveLength(1);
  });

  test("two hits on one tick are both logged, in crew order", () => {
    const chance = chanceOf("comet");
    const both = rngWhere((draws) => (draws[0] ?? 1) < chance && (draws[2] ?? 1) < chance, 4);
    const working = onlyTeam(outside(inRange("comet"), ["crew-1", "crew-2"]), ["crew-1", "crew-2"]);
    const struck = step(edit(working, (draft) => (draft.rng = both)));

    expect(struck.expedition?.hazards.map((hazard) => hazard.struck)).toEqual(["crew-1", "crew-2"]);
  });
});

describe("cover", () => {
  test("needs someone crossing out or working, a docked drone and the slot free", () => {
    const walking = issue(inRange("comet"), { type: "launchEva", crewIds: ["crew-1"] });
    const working = outside(inRange("comet"), ["crew-1"]);

    expect(canCoverTeam(walking)).toBe(false);
    expect(canCoverTeam(working)).toBe(true);

    // Two taps while paused send one drone.
    const once = issue(working, { type: "coverTeam" });
    const twice = issue(once, { type: "coverTeam" });

    expect(twice).toBe(once);
    expect(once.drones.filter((drone) => drone.task === "cover")).toHaveLength(1);
    expect(canCoverTeam(runCalm(once, 50))).toBe(false);
  });

  test("covers after 15 s, takes the next hit and frees the slot at once", () => {
    const sent = issue(outside(inRange("comet"), ["crew-1"], { suitAir: 100_000 }), {
      type: "coverTeam",
    });
    const covering = runCalm(sent, CROSSING_TICKS);

    expect(covering.drones[0]).toMatchObject({ phase: "covering", task: "cover" });

    const hit = rngWhere((draws) => (draws[0] ?? 1) < chanceOf("comet"), 2);
    const struck = step(edit(onlyTeam(covering, ["crew-1"]), (draft) => (draft.rng = hit)));

    expect(struck.expedition?.hazards[0]?.struck).toBe("drone-1");
    expect(evaOf(struck, "crew-1").suitAir).toBe(evaOf(covering, "crew-1").suitAir - 1);
    expect(struck.drones[0]).toMatchObject({ phase: "returning", task: "cover" });
    expect(canCoverTeam(struck)).toBe(true);

    const second = issue(struck, { type: "coverTeam" });

    expect(second.drones[1]).toMatchObject({ phase: "outbound", task: "cover" });

    const docked = runCalm(second, CROSSING_TICKS);

    expect(docked.drones[0]).toMatchObject({ phase: "docked", task: null });

    // Drone 2 takes the next hit, and drone 1, back aboard, goes out again.
    expect(docked.drones[1]).toMatchObject({ phase: "covering", task: "cover" });

    const again = step(edit(docked, (draft) => (draft.rng = hit)));

    expect(again.expedition?.hazards.map((hazard) => hazard.struck)).toEqual([
      "drone-1",
      "drone-2",
    ]);
    expect(issue(again, { type: "coverTeam" }).drones[0]).toMatchObject({
      phase: "outbound",
      task: "cover",
    });
  });

  test("a cover drone arriving to a team on its way back goes home", () => {
    const sent = issue(outside(inRange("comet"), ["crew-1"], { suitAir: 100_000 }), {
      type: "coverTeam",
    });
    const recalled = issue(runCalm(sent, 10), { type: "recall" });
    const arrived = runCalm(recalled, CROSSING_TICKS - 10);

    expect(arrived.drones[0]).toMatchObject({ phase: "returning" });
  });

  test("a covering drone heads home once the team is recalled", () => {
    const covering = runCalm(
      issue(outside(inRange("comet"), ["crew-1"], { suitAir: 100_000 }), { type: "coverTeam" }),
      CROSSING_TICKS,
    );
    const recalled = calmStep(issue(covering, { type: "recall" }));

    expect(recalled.drones[0]).toMatchObject({ phase: "returning", ticksLeft: CROSSING_TICKS });
  });
});

describe("recall", () => {
  test("walkers stay aboard; the rest turn back from where they are", () => {
    const ready = edit(inRange("comet"), (draft) => placeIn(draft, "crew-3", "quarters"));
    const team = outside(ready, ["crew-1", "crew-2"], { phase: "outbound", crossed: 60 });
    const mixed = edit(team, (draft) => {
      const working = member(draft, "crew-2");

      if (working.eva !== null) {
        working.eva.phase = "working";
      }

      member(draft, "crew-3").eva = {
        phase: "to-airlock",
        crossed: 0,
        suitAir: SUIT_AIR_TICKS,
        spot: 2,
        work: 0,
        carried: { feedstock: 0, water: 0, record: false },
      };
      member(draft, "crew-3").activity = "eva";
    });

    expect(canRecall(mixed)).toBe(true);

    const recalled = issue(mixed, { type: "recall" });

    expect(member(recalled, "crew-3")).toMatchObject({ eva: null, activity: "idle" });
    expect(evaOf(recalled, "crew-1")).toMatchObject({ phase: "returning", crossed: 60 });
    expect(evaOf(recalled, "crew-2")).toMatchObject({ phase: "returning", crossed: 60 });
    // No jump: the member turns back from where they stand.
    expect(member(recalled, "crew-1").x).toBe(member(mixed, "crew-1").x);
    expect(evaOf(calmStep(recalled), "crew-1").crossed).toBe(59);
    expect(canRecall(recalled)).toBe(false);
    expect(issue(recalled, { type: "recall" })).toBe(recalled);
  });

  test("can't recall before launch", () => {
    const ready = inRange("comet");

    expect(canRecall(ready)).toBe(false);
    expect(issue(ready, { type: "recall" })).toBe(ready);
  });
});

describe("who came back", () => {
  test("a recall while everyone still walks aboard: nobody left, nobody returned", () => {
    const walking = issue(inRange("comet"), { type: "launchEva", crewIds: ["crew-1", "crew-2"] });
    const calledOff = issue(walking, { type: "recall" });

    expect(calledOff.expedition).toMatchObject({ launched: true, recalled: true, returned: [] });
    expect(calledOff.crew.every((person) => person.alive && person.eva === null)).toBe(true);
  });

  test("one back empty-handed, one recalled before the airlock: only the first returned", () => {
    const ready = edit(inRange("comet"), (draft) => {
      placeIn(draft, "crew-2", "quarters");
      draft.doors["corridor-quarters"].open = false;
    });
    const team = outside(ready, ["crew-1"], { phase: "outbound", crossed: 5 });
    const mixed = edit(team, (draft) => {
      member(draft, "crew-2").eva = {
        phase: "to-airlock",
        crossed: 0,
        suitAir: SUIT_AIR_TICKS,
        spot: 1,
        work: 0,
        carried: { feedstock: 0, water: 0, record: false },
      };
    });
    const home = runCalmUntil(issue(mixed, { type: "recall" }), (current) => {
      return current.crew.every((person) => person.eva === null);
    });

    expect(home.expedition?.returned).toEqual(["crew-1"]);
    expect(home.expedition?.landed).toEqual({ feedstock: 0, water: 0 });
  });

  test("a member who dies outside isn't returned, and carries nothing", () => {
    const hit = rngWhere((draws) => (draws[0] ?? 1) < chanceOf("derelict-probe"), 2);
    const working = onlyTeam(
      outside(inRange("derelict-probe"), ["crew-1"], {
        suitAir: 10,
        carried: { feedstock: 3, water: 0, record: true },
      }),
      ["crew-1"],
    );
    const dead = step(edit(working, (draft) => (draft.rng = hit)));

    expect(member(dead, "crew-1").alive).toBe(false);
    expect(evaOf(dead, "crew-1")).toMatchObject({
      suitAir: 0,
      carried: { feedstock: 0, water: 0, record: false },
    });
    expect(dead.expedition?.returned).toEqual([]);
    expect(dead.expedition?.left.feedstock).toBe(working.expedition?.left.feedstock);
  });
});

describe("end watch", () => {
  test("open before launch and with only walkers; closed while anyone is outside", () => {
    const ready = inRange("comet");
    const walking = issue(ready, { type: "launchEva", crewIds: ["crew-1"] });
    const working = outside(ready, ["crew-1"]);

    expect(canEndWatch(ready)).toBe(true);
    expect(canEndWatch(walking)).toBe(true);
    expect(canEndWatch(working)).toBe(false);
    expect(() => endWatch(working)).toThrow("nobody alive outside");

    const ship = endWatch(walking);

    expect(ship.crew.map((person) => person.id)).toContain("crew-1");
    expect(ship.crew.every((person) => !("eva" in person))).toBe(true);
  });
});

describe("record", () => {
  test("a probe's record turns up for the member whose work finds it and comes home", () => {
    const seed = probeSeed(true);
    const ready = inRange("derelict-probe", seed);
    const search = ready.expedition?.recordSearch ?? 0;
    const working = outside(ready, ["crew-1"], { suitAir: 100_000 });

    expect(evaOf(runCalm(working, search - 1), "crew-1").carried.record).toBe(false);

    const found = runCalm(working, search);

    expect(evaOf(found, "crew-1").carried.record).toBe(true);
    expect(found.expedition?.recordSearch).toBeNull();

    const home = runCalmUntil(issue(found, { type: "recall" }), canEndWatch);

    expect(home.recoveredRecord).toBe(true);
    expect(endWatch(home).recoveredRecord).toBe(true);
  });

  test("a probe without a record never yields one", () => {
    const seed = probeSeed(false);
    const working = outside(inRange("derelict-probe", seed), ["crew-1"], { suitAir: 100_000 });
    const later = runCalm(working, 1_000);

    expect(later.expedition?.recordSearch).toBeNull();
    expect(evaOf(later, "crew-1").carried.record).toBe(false);
  });

  test("the record dies with its carrier and is never rolled again", () => {
    const seed = probeSeed(true);
    const ready = inRange("derelict-probe", seed);
    const search = ready.expedition?.recordSearch ?? 0;
    const carrying = runCalm(
      outside(ready, ["crew-1", "crew-2"], { suitAir: 100_000 }),
      Math.ceil(search / 2),
    );
    const carrier = evaOf(carrying, "crew-1").carried.record ? "crew-1" : "crew-2";
    const other = carrier === "crew-1" ? "crew-2" : "crew-1";

    expect(evaOf(carrying, carrier).carried.record).toBe(true);

    const dead = calmStep(edit(carrying, (draft) => (evaOf(draft, carrier).suitAir = 1)));
    const later = runCalm(dead, 1_000);

    expect(member(dead, carrier).alive).toBe(false);
    expect(evaOf(dead, carrier).carried).toEqual({ feedstock: 0, water: 0, record: false });
    expect(later.expedition?.recordSearch).toBeNull();
    expect(evaOf(later, other).carried.record).toBe(false);

    const home = runCalmUntil(issue(later, { type: "recall" }), canEndWatch);

    expect(home.recoveredRecord).toBe(false);
  });
});

describe("life aboard", () => {
  test("goes on during a sortie: needs, meals and the reactor keep ticking", () => {
    const working = outside(inRange("comet"), ["crew-1"], { suitAir: 100_000 });
    const later = runCalm(working, 600);
    const aboard = later.crew.filter((person) => person.eva === null);

    expect(later.resources.fuel).toBeLessThan(working.resources.fuel);
    expect(later.resources.food).not.toBe(working.resources.food);
    expect(
      aboard.some((person) => {
        const before = member(working, person.id);

        return person.x !== before.x || person.needs.eat !== before.needs.eat;
      }),
    ).toBe(true);
    // The member outside has no needs that rise.
    expect(member(later, "crew-1").needs).toEqual(member(working, "crew-1").needs);
  });

  test("the same seed and commands give the same expedition", () => {
    function play(): Watch {
      let watch = runUntil(expeditionWatch("derelict-probe", 11), isInRange);

      watch = issue(watch, { type: "launchEva", crewIds: ["crew-2", "crew-3"] });
      watch = runUntil(watch, canCoverTeam);
      watch = issue(watch, { type: "coverTeam" });
      watch = runUntil(watch, (current) => current.tick >= 900);
      watch = issue(watch, { type: "recall" });

      return runUntil(watch, (current) => canEndWatch(current) || current.failure !== null);
    }

    expect(play()).toEqual(play());
  });
});
