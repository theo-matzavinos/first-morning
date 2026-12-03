import { describe, expect, test } from "vitest";

import { createShip, type Person, type Ship } from "../sim";
import { FULL_ARCHIVE, type ArchiveRecordId } from "./archive";
import { evenCurriculum } from "./curriculum";
import {
  childhoodDeathOdds,
  genePoolAfter,
  genePoolTier,
  naturalBirthsKeepingHealthy,
  type BirthSource,
} from "./gene-pool";
import { passGeneration, type TurnChoices, type TurnOutcome } from "./turn";

describe("gene pool", () => {
  test("40 is healthy, 39 narrow, 20 narrow, 19 failing", () => {
    expect(genePoolTier(100)).toBe("healthy");
    expect(genePoolTier(40)).toBe("healthy");
    expect(genePoolTier(39)).toBe("narrow");
    expect(genePoolTier(20)).toBe("narrow");
    expect(genePoolTier(19)).toBe("failing");
    expect(genePoolTier(0)).toBe("failing");
  });

  test("a natural birth's childhood risk follows the tier", () => {
    expect(childhoodDeathOdds(40)).toBe(0);
    expect(childhoodDeathOdds(39)).toBe(0.5);
    expect(childhoodDeathOdds(20)).toBe(0.5);
    expect(childhoodDeathOdds(19)).toBe(0.75);
  });

  test("each birth moves the pool by 4, clamped to 0..100", () => {
    expect(genePoolAfter(52, "natural", 5)).toBe(32);
    expect(genePoolAfter(36, "embryos", 3)).toBe(48);
    expect(genePoolAfter(98, "embryos", 2)).toBe(100);
    expect(genePoolAfter(2, "natural", 1)).toBe(0);
    expect(genePoolAfter(60, "natural", 0)).toBe(60);
  });

  test("counts the natural births that keep it at 40 or above", () => {
    expect(naturalBirthsKeepingHealthy(52)).toBe(3);
    expect(naturalBirthsKeepingHealthy(44)).toBe(1);
    expect(naturalBirthsKeepingHealthy(43)).toBe(0);
    expect(naturalBirthsKeepingHealthy(40)).toBe(0);
    expect(naturalBirthsKeepingHealthy(32)).toBe(0);
    expect(naturalBirthsKeepingHealthy(0)).toBe(0);
  });
});

describe("births and the gene pool", () => {
  const KEEP_THREE: ArchiveRecordId[] = ["manual:engineering", "manual:medicine", "earth-culture"];

  function choices(extra: Partial<TurnChoices> = {}): TurnChoices {
    return { curriculum: evenCurriculum(), kept: KEEP_THREE, ...extra };
  }

  function person(id: number, age: number): Person {
    return {
      id: `crew-${id}`,
      name: `P${id}`,
      age,
      skill: null,
      origin: "shipborn",
      integrated: true,
    };
  }

  // Ten young adults, so the years rarely take anyone, and the given pool.
  function youngShip(genePool: number, extra: Partial<Ship> = {}): Ship {
    const crew: Person[] = [];

    for (let id = 1; id <= 10; id += 1) {
      crew.push(person(id, 20));
    }

    return { ...createShip(15), crew, genePool, ...extra };
  }

  function findSeed(
    run: (seed: number) => TurnOutcome,
    isWanted: (outcome: TurnOutcome) => boolean,
  ) {
    for (let seed = 1; seed <= 10_000; seed += 1) {
      if (isWanted(run(seed))) {
        return seed;
      }
    }

    throw new Error("no seed found");
  }

  function attempts(outcome: TurnOutcome): number {
    return outcome.born.length + outcome.diedYoung.length;
  }

  test("embryo births are P2's, pinned at 492643c", () => {
    // Two chained default turns on four seeds, as the base commit played them:
    // natural births must not move an embryo turn's draws.
    const rows: string[] = [];

    for (const seed of [1, 2, 3, 4]) {
      let ship = createShip(seed);

      for (let turn = 0; turn < 2; turn += 1) {
        const outcome = passGeneration(ship, FULL_ARCHIVE, choices(), seed * 7 + turn);
        const born: string[] = [];

        for (const child of outcome.born) {
          const kind = child.skill?.kind ?? "-";
          const level = child.skill?.level.toFixed(3) ?? "-";

          born.push(`${child.id} ${child.name} ${child.age} ${kind} ${level}`);
        }

        const died: string[] = [];

        for (const death of outcome.died) {
          died.push(death.person.id);
        }

        rows.push(
          `${seed}/${turn}: died [${died.join(" ")}] born [${born.join(", ")}] embryos ${outcome.ship.cryo.embryos} next ${outcome.ship.nextCrewNumber} stop ${outcome.birthStop}`,
        );
        ship = outcome.ship;
      }
    }

    expect(rows).toEqual([
      "1/0: died [crew-1 crew-3 crew-7 crew-8 crew-10] born [crew-11 Lark 17 engineering 0.886, crew-12 Quill 17 history 0.750, crew-13 Rook 17 medicine 0.868, crew-14 Corin 16 agriculture 0.831, crew-15 Dov 16 history 0.516] embryos 35 next 16 stop target",
      "1/1: died [crew-2 crew-4] born [crew-16 Rhee 17 medicine 0.678, crew-17 Esk 20 history 0.801] embryos 33 next 18 stop target",
      "2/0: died [crew-4 crew-7 crew-10] born [crew-11 Ash 16 engineering 0.760, crew-12 Kesh 18 agriculture 0.865, crew-13 Juno 16 medicine 0.604] embryos 37 next 14 stop target",
      "2/1: died [crew-1 crew-2 crew-3 crew-8 crew-9 crew-11] born [crew-14 Calla 20 engineering 0.558, crew-15 Ember 20 agriculture 0.539, crew-16 Lark 16 agriculture 0.857, crew-17 Pell 16 medicine 0.790, crew-18 Moss 16 engineering 0.744, crew-19 Wynn 16 medicine 0.764] embryos 31 next 20 stop target",
      "3/0: died [crew-3 crew-10] born [crew-11 Sable 17 doctrine 0.592, crew-12 Calla 20 engineering 0.720] embryos 38 next 13 stop target",
      "3/1: died [crew-2 crew-4 crew-5 crew-6 crew-7 crew-8] born [crew-13 Hollis 18 history 0.629, crew-14 Zev 19 medicine 0.651, crew-15 Yara 16 doctrine 0.549, crew-16 Tam 18 doctrine 0.501, crew-17 Ash 16 engineering 0.673, crew-18 Rhee 18 engineering 0.522] embryos 32 next 19 stop target",
      "4/0: died [crew-7] born [crew-11 Corin 20 doctrine 0.588] embryos 39 next 12 stop target",
      "4/1: died [crew-1 crew-2 crew-3 crew-4 crew-5 crew-8] born [crew-12 Una 16 agriculture 0.832, crew-13 Ember 20 engineering 0.713, crew-14 Vey 17 doctrine 0.826, crew-15 Oren 16 agriculture 0.533, crew-16 Hollis 16 history 0.534, crew-17 Brin 19 medicine 0.812] embryos 33 next 18 stop target",
    ]);
  });

  test("a healthy natural turn has the same births as an embryo turn, without thawing any", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const ship = { ...createShip(seed), genePool: 52 };
      const embryo = passGeneration(ship, FULL_ARCHIVE, choices({ birthSource: "embryos" }), seed);
      const natural = passGeneration(ship, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);

      // Same deaths, names, ages, ids and training: the main stream is untouched.
      expect(natural.died).toEqual(embryo.died);
      expect(natural.born).toEqual(embryo.born);
      expect(natural.diedYoung).toEqual([]);
      expect(natural.ship.cryo.embryos).toBe(40);
      expect(embryo.ship.cryo.embryos).toBe(40 - embryo.born.length);
      expect(natural.ship.genePool).toBe(genePoolAfter(52, "natural", natural.born.length));
      expect(embryo.ship.genePool).toBe(genePoolAfter(52, "embryos", embryo.born.length));
    }
  });

  test("the pool the turn starts with sets the childhood risk, for natural births only", () => {
    // Over many turns, the share of natural births lost matches the tier's odds.
    function lostShare(genePool: number, birthSource: "embryos" | "natural"): number {
      let lost = 0;
      let total = 0;

      for (let seed = 1; seed <= 300; seed += 1) {
        const ship = youngShip(genePool, { crew: youngShip(genePool).crew.slice(0, 4) });
        const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ birthSource }), seed);

        lost += outcome.diedYoung.length;
        total += attempts(outcome);
      }

      return lost / total;
    }

    expect(lostShare(40, "natural")).toBe(0);
    expect(lostShare(39, "natural")).toBeGreaterThan(0.45);
    expect(lostShare(39, "natural")).toBeLessThan(0.55);
    expect(lostShare(19, "natural")).toBeGreaterThan(0.7);
    expect(lostShare(19, "natural")).toBeLessThan(0.8);
    expect(lostShare(10, "embryos")).toBe(0);
  });

  test("seed 42 at 39 loses the same children the balance prototypes lost", () => {
    // prototype-3's focused comparison: two young adults, an empty bank, eight
    // attempts; at 40 all live, at 39 attempts 1, 4 and 8 do.
    const fresh = createShip(42);
    const crew: Person[] = [];

    for (const member of fresh.crew.slice(0, 2)) {
      crew.push({ ...member, age: 20 });
    }

    const empty = { ...fresh, crew, cryo: { ...fresh.cryo, embryos: 0 } };
    const natural = choices({ birthSource: "natural" });
    const healthy = passGeneration({ ...empty, genePool: 40 }, FULL_ARCHIVE, natural, 42);
    const narrow = passGeneration({ ...empty, genePool: 39 }, FULL_ARCHIVE, natural, 42);
    const identity = (child: Person) => ({ id: child.id, name: child.name, age: child.age });

    expect(healthy.died).toEqual([]);
    expect(healthy.born).toHaveLength(8);
    expect(narrow.born.map((child) => child.id)).toEqual(["crew-11", "crew-14", "crew-18"]);

    const kept: Person[] = [];

    for (const child of healthy.born) {
      const isKept = narrow.born.some((other) => other.id === child.id);

      if (isKept) {
        kept.push(child);
      }
    }

    expect(narrow.born.map(identity)).toEqual(kept.map(identity));
    expect(narrow.diedYoung).toHaveLength(5);
    expect(narrow.ship.nextCrewNumber).toBe(healthy.ship.nextCrewNumber);
  });

  test("a child who dies young took an id and moved the pool, and isn't trained or counted as crew", () => {
    // Four survivors and a staged wake, target 10, a narrow pool: some live, some don't.
    const fresh = createShip(15);
    const ship = { ...fresh, crew: youngShip(36).crew.slice(0, 4), genePool: 36 };
    const wake = [fresh.cryo.sleepers[0]?.id ?? "sleeper-1"];
    const run = (seed: number) =>
      passGeneration(ship, FULL_ARCHIVE, choices({ wake, birthSource: "natural" }), seed);
    const seed = findSeed(run, (outcome) => {
      const isMixed = outcome.born.length > 0 && outcome.diedYoung.length > 0;

      return isMixed && outcome.died.length === 0;
    });
    const outcome = run(seed);
    const births = attempts(outcome);
    const ids = [...outcome.born, ...outcome.diedYoung].map((child) => child.id).sort();

    expect(outcome.woken.map((member) => member.id)).toEqual(["crew-11"]);
    expect(births).toBe(5);
    expect(ids).toEqual(["crew-12", "crew-13", "crew-14", "crew-15", "crew-16"]);
    expect(outcome.ship.nextCrewNumber).toBe(17);
    expect(outcome.ship.genePool).toBe(36 - 4 * births);
    expect(outcome.ship.crew).toHaveLength(5 + outcome.born.length);
    expect(outcome.ship.cryo.embryos).toBe(40);
    expect(outcome.birthStop).toBe("target");

    for (const child of outcome.diedYoung) {
      expect(child.skill).toBeNull();
      expect(outcome.ship.crew.some((member) => member.id === child.id)).toBe(false);
    }
  });

  test("births that cross the line pay nothing until the next turn, either way", () => {
    // Down: 52, five healthy natural births land at 32.
    const down = youngShip(52, { crew: youngShip(52).crew.slice(0, 5) });
    const downRun = (seed: number) =>
      passGeneration(down, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);
    const downOutcome = downRun(findSeed(downRun, (outcome) => outcome.died.length === 0));

    expect(downOutcome.born).toHaveLength(5);
    expect(downOutcome.diedYoung).toEqual([]);
    expect(downOutcome.ship.genePool).toBe(32);

    // Up: 36, three embryo births land at 48; embryo births never die young.
    const up = youngShip(36, { crew: youngShip(36).crew.slice(0, 7) });
    const upRun = (seed: number) =>
      passGeneration(up, FULL_ARCHIVE, choices({ birthSource: "embryos" }), seed);
    const upOutcome = upRun(findSeed(upRun, (outcome) => outcome.died.length === 0));

    expect(upOutcome.born).toHaveLength(3);
    expect(upOutcome.diedYoung).toEqual([]);
    expect(upOutcome.ship.genePool).toBe(48);
  });

  test("if every natural birth dies young, the refill still counted them", () => {
    const ship = youngShip(10, { crew: youngShip(10).crew.slice(0, 8) });
    const run = (seed: number) =>
      passGeneration(ship, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);
    const outcome = run(
      findSeed(run, (candidate) => candidate.born.length === 0 && candidate.diedYoung.length === 2),
    );

    expect(outcome.ship.crew.length).toBe(10 - outcome.died.length - 2);
    expect(outcome.birthStop).toBe("target");
    expect(outcome.ship.genePool).toBe(2);
  });

  test("natural births need two survivors", () => {
    const ship = youngShip(60, { crew: [person(1, 20), person(2, 20)] });
    const run = (seed: number) =>
      passGeneration(ship, FULL_ARCHIVE, choices({ birthSource: "natural" }), seed);
    const outcome = run(findSeed(run, (candidate) => candidate.died.length === 1));

    expect(attempts(outcome)).toBe(0);
    expect(outcome.birthStop).toBe("parents");
    expect(outcome.ship.nextCrewNumber).toBe(ship.nextCrewNumber);
    expect(outcome.ship.genePool).toBe(60);

    // Too few parents comes before the target, even one a lone survivor meets.
    const one = youngShip(60, { crew: [person(1, 20)] });
    const met = passGeneration(
      one,
      FULL_ARCHIVE,
      choices({ birthSource: "natural", crewTarget: 1 }),
      findSeed(
        (seed) => passGeneration(one, FULL_ARCHIVE, choices({ crewTarget: 1 }), seed),
        (candidate) => candidate.died.length === 0,
      ),
    );

    expect(met.birthStop).toBe("parents");
  });

  test("an empty bank defaults to natural births and refuses embryo births", () => {
    const ship = youngShip(60, { cryo: { ...createShip(15).cryo, embryos: 0 } });
    const crew = ship.crew.slice(0, 6);
    const empty = { ...ship, crew };
    const outcome = passGeneration(empty, FULL_ARCHIVE, choices(), 1);

    expect(outcome.birthSource).toBe("natural");
    expect(attempts(outcome)).toBeGreaterThan(0);
    expect(outcome.ship.cryo.embryos).toBe(0);
    expect(() =>
      passGeneration(empty, FULL_ARCHIVE, choices({ birthSource: "embryos" }), 1),
    ).toThrow("can't use embryos for births: the embryo bank is empty");
    expect(() =>
      passGeneration(empty, FULL_ARCHIVE, choices({ birthSource: "twins" as BirthSource }), 1),
    ).toThrow("twins is not a birth source");
  });

  test("a partial bank with embryo births stops when it runs out, without turning natural", () => {
    const ship = youngShip(60, {
      crew: youngShip(60).crew.slice(0, 3),
      cryo: { ...createShip(15).cryo, embryos: 2 },
    });
    const run = (seed: number) =>
      passGeneration(ship, FULL_ARCHIVE, choices({ birthSource: "embryos" }), seed);
    const outcome = run(findSeed(run, (candidate) => candidate.died.length === 0));

    expect(outcome.born).toHaveLength(2);
    expect(outcome.ship.cryo.embryos).toBe(0);
    expect(outcome.birthStop).toBe("embryos");
    expect(outcome.ship.genePool).toBe(68);
  });

  test("on the approach any source is accepted and nothing is born", () => {
    const stocked = youngShip(30, { crew: youngShip(30).crew.slice(0, 5), distance: 4 });
    const empty = { ...stocked, cryo: { ...stocked.cryo, embryos: 0 } };
    const sources: (BirthSource | undefined)[] = [undefined, "embryos", "natural"];

    for (const ship of [stocked, empty]) {
      for (const birthSource of sources) {
        const outcome = passGeneration(ship, FULL_ARCHIVE, choices({ birthSource }), 1);

        expect(attempts(outcome)).toBe(0);
        expect(outcome.birthStop).toBe("approach");
        expect(outcome.ship.genePool).toBe(30);
        expect(outcome.ship.cryo.embryos).toBe(ship.cryo.embryos);
      }
    }
  });
});
