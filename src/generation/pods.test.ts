import { describe, expect, test } from "vitest";

import { colonyScore } from "../app/colony-score";
import {
  afterTheRay,
  COAST_DISTANCE,
  createShip,
  decelerationCheck,
  startWatch,
  type Ship,
} from "../sim";
import { withLiveStepsDone } from "../sim/testing";
import { keepCount, openingArchive } from "./archive";
import { wakeSleepers } from "./cryo";
import { evenCurriculum } from "./curriculum";
import { expeditionOffers } from "./expedition";
import { yearsBurn } from "./fuel";
import {
  failingPods,
  podChoicesRefusal,
  podOutcomes,
  podRepairCost,
  POD_REPAIR_FUEL,
  settlePods,
  type PodChoice,
  type PodChoices,
} from "./pods";
import { passGeneration, type TurnChoices, type TurnOutcome } from "./turn";

// Run 1's ray damages pods 1, 2 and 5. Turn seed 3 fails pods 1 and 5 and
// leaves pod 2 damaged but holding; turn seed 5 fails all three; turn seed 2
// fails none.
const RUN = 1;
const MIXED = 3;
const ALL_THREE = 5;
const NONE = 2;

function opening(): Ship {
  return afterTheRay(createShip(RUN), RUN);
}

// The opening with pod 1's repair paid in an earlier turn, its splice missed.
function awaitingPodOne(): Ship {
  const ship = opening();
  const sleepers = ship.cryo.sleepers.map((sleeper) => {
    if (sleeper.id === "sleeper-1") {
      return { ...sleeper, pod: "awaiting-splice" as const };
    }

    return sleeper;
  });

  return { ...ship, cryo: { ...ship.cryo, sleepers } };
}

describe("failingPods", () => {
  test("a fixed seed fails exactly the pods it rolled under the odds", () => {
    const ship = opening();

    expect(
      ship.cryo.sleepers.filter((sleeper) => sleeper.pod === "damaged").map((s) => s.id),
    ).toEqual(["sleeper-1", "sleeper-2", "sleeper-5"]);
    expect(failingPods(ship, MIXED)).toEqual(["sleeper-1", "sleeper-5"]);
    expect(failingPods(ship, ALL_THREE)).toEqual(["sleeper-1", "sleeper-2", "sleeper-5"]);
    expect(failingPods(ship, NONE)).toEqual([]);
  });

  test("a sound pod never fails, whatever the seed", () => {
    const fresh = createShip(RUN);

    for (let seed = 0; seed < 50; seed += 1) {
      expect(failingPods(fresh, seed)).toEqual([]);
    }
  });

  test("a pod woken or let go never fails again; a repaired one rolls until it is spliced", () => {
    const ship = opening();
    const settled = settlePods(
      ship,
      ALL_THREE,
      {
        "sleeper-1": "wake",
        "sleeper-2": "repair",
        "sleeper-5": "let-go",
      },
      [],
    );
    const start = wakeSleepers(settled.ship, settled.wake);
    const spliced = withLiveStepsDone(start);

    // The same roll as a damaged pod: seed 5 fails pod 2, seed 3 doesn't.
    expect(failingPods(start, ALL_THREE)).toEqual(["sleeper-2"]);
    expect(failingPods(start, MIXED)).toEqual([]);

    for (let seed = 0; seed < 50; seed += 1) {
      expect(failingPods(spliced, seed)).toEqual([]);
    }
  });

  test("one pod's answer never moves another pod's roll", () => {
    const ship = opening();
    const withoutPodOne = settlePods(ship, MIXED, { "sleeper-1": "let-go" }, []).ship;

    for (let seed = 0; seed < 50; seed += 1) {
      const before = failingPods(ship, seed).filter((id) => id !== "sleeper-1");

      expect(failingPods(withoutPodOne, seed)).toEqual(before);
    }
  });
});

describe("podChoicesRefusal", () => {
  const answered: PodChoices = { "sleeper-1": "repair", "sleeper-5": "let-go" };

  test("accepts one answer per failing pod", () => {
    expect(podChoicesRefusal(opening(), MIXED, answered, [])).toBeNull();
    expect(podChoicesRefusal(opening(), NONE, {}, [])).toBeNull();
  });

  test("refuses a failing pod left unanswered, an explicit undefined included", () => {
    expect(podChoicesRefusal(opening(), MIXED, { "sleeper-1": "wake" }, [])).toBe(
      "pod 5 is failing and needs an answer",
    );
    expect(
      podChoicesRefusal(opening(), MIXED, { "sleeper-1": "wake", "sleeper-5": undefined }, []),
    ).toBe("pod 5 is failing and needs an answer");
  });

  test("refuses an answer for a pod that is damaged but holding, sound, or unknown", () => {
    expect(podChoicesRefusal(opening(), MIXED, { ...answered, "sleeper-2": "repair" }, [])).toBe(
      "sleeper-2's pod is not failing",
    );
    expect(podChoicesRefusal(opening(), MIXED, { ...answered, "sleeper-3": "wake" }, [])).toBe(
      "sleeper-3's pod is not failing",
    );
    expect(podChoicesRefusal(opening(), MIXED, { ...answered, "sleeper-9": "wake" }, [])).toBe(
      "sleeper-9's pod is not failing",
    );
  });

  test("refuses an unknown answer", () => {
    const pods = { "sleeper-1": "freeze", "sleeper-5": "let-go" } as unknown as PodChoices;

    expect(podChoicesRefusal(opening(), MIXED, pods, [])).toBe(
      "freeze is not an answer for a failing pod",
    );
  });

  test("refuses a failing pod's sleeper among the elective wakes", () => {
    expect(podChoicesRefusal(opening(), MIXED, answered, ["sleeper-3", "sleeper-1"])).toBe(
      "pod 1 is failing: answer it instead of waking sleeper-1",
    );
  });

  // One key contract, whatever the pod: the record's own enumerable entries.
  // A hidden or inherited key is no answer, for a failing pod or any other,
  // banked or not, and settling applies none of them.
  test("reads only the record's own enumerable answers", () => {
    const ship = opening();
    const hiddenFailing: PodChoices = { "sleeper-5": "let-go" };
    const inheritedFailing = Object.create({ "sleeper-1": "repair" }) as PodChoices;

    Object.defineProperty(hiddenFailing, "sleeper-1", { value: "repair", enumerable: false });
    inheritedFailing["sleeper-5"] = "let-go";

    for (const pods of [hiddenFailing, inheritedFailing]) {
      expect(podChoicesRefusal(ship, MIXED, pods, [])).toBe("pod 1 is failing and needs an answer");
      expect(settlePods(ship, MIXED, pods, []).ship.resources.fuel).toBe(ship.resources.fuel);
    }

    // Pod 2 holding and banked, then out of the bank: either way a hidden or
    // inherited answer for it is ignored, not refused in one case only.
    const emptied: Ship = {
      ...ship,
      cryo: {
        ...ship.cryo,
        sleepers: ship.cryo.sleepers.filter((sleeper) => sleeper.id !== "sleeper-2"),
      },
    };

    for (const bank of [ship, emptied]) {
      const hidden: PodChoices = { ...answered };
      const inherited = Object.create({ "sleeper-2": "repair" }) as PodChoices;

      Object.defineProperty(hidden, "sleeper-2", { value: "repair", enumerable: false });
      Object.assign(inherited, answered);

      for (const pods of [hidden, inherited]) {
        expect(podChoicesRefusal(bank, MIXED, pods, [])).toBeNull();
      }
    }
  });

  test("a repeat repair of a pod awaiting its splice is free beside a first one at 300", () => {
    const ship = awaitingPodOne();
    const pods: PodChoices = { "sleeper-1": "repair", "sleeper-5": "repair" };

    expect(failingPods(ship, MIXED)).toEqual(["sleeper-1", "sleeper-5"]);
    expect(podRepairCost(ship.cryo.sleepers[0]!)).toBe(0);
    expect(podRepairCost(ship.cryo.sleepers[4]!)).toBe(POD_REPAIR_FUEL);

    ship.resources.fuel = POD_REPAIR_FUEL - 1;
    expect(podChoicesRefusal(ship, MIXED, pods, [])).toBe(
      "the repairs need 300 fuel and the ship holds 299",
    );

    ship.resources.fuel = POD_REPAIR_FUEL;
    expect(podChoicesRefusal(ship, MIXED, pods, [])).toBeNull();

    const settled = settlePods(ship, MIXED, pods, []);

    expect(settled.ship.resources.fuel).toBe(0);
    expect(settled.ship.cryo.sleepers.map((sleeper) => [sleeper.id, sleeper.pod])).toEqual([
      ["sleeper-1", "awaiting-splice"],
      ["sleeper-2", "damaged"],
      ["sleeper-3", "sound"],
      ["sleeper-4", "sound"],
      ["sleeper-5", "awaiting-splice"],
    ]);

    // Alone, the repeat repair needs no fuel at all.
    ship.resources.fuel = 0;
    expect(
      podChoicesRefusal(ship, MIXED, { "sleeper-1": "repair", "sleeper-5": "let-go" }, []),
    ).toBeNull();
  });

  // docs/adr/0014 with docs/adr/0016: a pod alarm that ran out on a pod still
  // awaiting its splice fails it without the roll; its repair is still free.
  test("a pod awaiting its splice whose alarm ran out fails on every seed, and its repair is free", () => {
    const base = awaitingPodOne();
    const sleepers = base.cryo.sleepers.map((sleeper) => {
      if (sleeper.id === "sleeper-1") {
        return { ...sleeper, alarmRanOut: true };
      }

      return sleeper;
    });
    const ship = {
      ...base,
      resources: { ...base.resources, fuel: 0 },
      cryo: { ...base.cryo, sleepers },
    };

    for (let seed = 1; seed <= 40; seed += 1) {
      expect(failingPods(ship, seed), `seed ${seed}`).toContain("sleeper-1");
    }

    const seed = 1;
    const pods: PodChoices = Object.fromEntries(
      failingPods(ship, seed).map((id) => [id, id === "sleeper-1" ? "repair" : "let-go"]),
    );

    expect(podChoicesRefusal(ship, seed, pods, [])).toBeNull();

    const settled = settlePods(ship, seed, pods, []);
    const one = settled.ship.cryo.sleepers.find((sleeper) => sleeper.id === "sleeper-1");

    expect(settled.ship.resources.fuel).toBe(0);
    expect(one?.pod).toBe("awaiting-splice");
    expect(one?.alarmRanOut).toBe(false);
  });

  test("a pod awaiting its splice woken or let go leaves no splice behind", () => {
    const ship = awaitingPodOne();

    for (const choice of ["wake", "let-go"] as const) {
      const settled = settlePods(ship, MIXED, { "sleeper-1": choice, "sleeper-5": "let-go" }, []);
      const start = wakeSleepers(settled.ship, settled.wake);
      const watch = startWatch(start, 7);

      expect(start.cryo.sleepers.some((sleeper) => sleeper.id === "sleeper-1")).toBe(false);
      expect(watch.tasks.some((task) => task.kind === "pod-splice")).toBe(false);
    }
  });

  test("refuses repairs the fuel can't pay for, and accepts exactly enough", () => {
    const ship = opening();
    const pods: PodChoices = { "sleeper-1": "repair", "sleeper-5": "repair" };

    ship.resources.fuel = 2 * POD_REPAIR_FUEL - 1;
    expect(podChoicesRefusal(ship, MIXED, pods, [])).toBe(
      "the repairs need 600 fuel and the ship holds 599",
    );

    ship.resources.fuel = 2 * POD_REPAIR_FUEL;
    expect(podChoicesRefusal(ship, MIXED, pods, [])).toBeNull();
  });
});

describe("settlePods", () => {
  test("repairs pay fuel and leave the pod awaiting its splice; a let-go sleeper leaves the bank", () => {
    const ship = opening();
    const settled = settlePods(ship, MIXED, answered(), []);

    expect(settled.ship.resources.fuel).toBe(ship.resources.fuel - POD_REPAIR_FUEL);
    expect(settled.ship.cryo.sleepers.map((sleeper) => [sleeper.id, sleeper.pod])).toEqual([
      ["sleeper-1", "awaiting-splice"],
      ["sleeper-2", "damaged"],
      ["sleeper-3", "sound"],
      ["sleeper-4", "sound"],
    ]);
    expect(settled.wake).toEqual([]);
    // The incoming ship is untouched.
    expect(ship.cryo.sleepers).toHaveLength(5);
  });

  test("wake answers follow the elective wakes as submitted, unsorted and unchecked", () => {
    const settled = settlePods(opening(), MIXED, { "sleeper-1": "wake", "sleeper-5": "wake" }, [
      "sleeper-4",
      "sleeper-4",
    ]);

    expect(settled.wake).toEqual(["sleeper-4", "sleeper-4", "sleeper-1", "sleeper-5"]);
    expect(settled.ship.cryo.sleepers).toHaveLength(5);
  });

  test("an unanswered failing pod stays as it is, for the screen's preview", () => {
    const ship = opening();
    const settled = settlePods(ship, MIXED, { "sleeper-1": "let-go" }, []);

    expect(settled.ship.cryo.sleepers.map((sleeper) => sleeper.id)).toEqual([
      "sleeper-2",
      "sleeper-3",
      "sleeper-4",
      "sleeper-5",
    ]);
    expect(settled.ship.resources.fuel).toBe(ship.resources.fuel);
  });

  function answered(): PodChoices {
    return { "sleeper-1": "repair", "sleeper-5": "let-go" };
  }
});

describe("podOutcomes", () => {
  test("each failing pod gets its own person, even after an earlier elective wake", () => {
    const ship = opening();
    const pods: PodChoices = { "sleeper-1": "let-go", "sleeper-5": "wake" };
    const settled = settlePods(ship, MIXED, pods, ["sleeper-3"]);
    const start = wakeSleepers(settled.ship, settled.wake);
    const woken = start.crew.slice(ship.crew.length);
    const outcomes = podOutcomes(ship, MIXED, pods, settled.wake, woken);
    const podFive = ship.cryo.sleepers[4];

    expect(woken.map((person) => person.name)).toEqual([
      ship.cryo.sleepers[2]?.name,
      podFive?.name,
    ]);
    expect(outcomes.map((outcome) => [outcome.sleeper.id, outcome.choice])).toEqual([
      ["sleeper-1", "let-go"],
      ["sleeper-5", "wake"],
    ]);
    expect(outcomes[0]?.woken).toBeNull();
    expect(outcomes[1]?.woken?.name).toBe(podFive?.name);
    expect(outcomes[1]?.woken?.id).toBe(woken[1]?.id);
  });

  test("reports only the record's own enumerable answers", () => {
    const ship = opening();
    const hidden: PodChoices = { "sleeper-5": "let-go" };
    const inherited = Object.create({ "sleeper-1": "repair" }) as PodChoices;

    Object.defineProperty(hidden, "sleeper-1", { value: "repair", enumerable: false });
    inherited["sleeper-5"] = "let-go";

    for (const pods of [hidden, inherited]) {
      const outcomes = podOutcomes(ship, MIXED, pods, [], []);

      expect(outcomes.map((outcome) => [outcome.sleeper.id, outcome.choice])).toEqual([
        ["sleeper-5", "let-go"],
      ]);
    }
  });
});

describe("passGeneration with failing pods", () => {
  function choicesFor(ship: Ship, extra: Partial<TurnChoices> = {}): TurnChoices {
    const archive = openingArchive(ship);

    return {
      curriculum: evenCurriculum(),
      kept: archive.slice(0, keepCount(archive, ship.bays)),
      crewTarget: 0,
      ...extra,
    };
  }

  function pass(ship: Ship, seed: number, extra: Partial<TurnChoices>): TurnOutcome {
    return passGeneration(ship, openingArchive(ship), choicesFor(ship, extra), seed);
  }

  test("a failing pod left unanswered stops the turn", () => {
    expect(() => pass(opening(), MIXED, { pods: { "sleeper-1": "wake" } })).toThrow(
      "can't settle the failing pods: pod 5 is failing and needs an answer",
    );
    expect(() => pass(opening(), MIXED, {})).toThrow("pod 1 is failing and needs an answer");
  });

  // A getter answering differently each read must not let validation, the
  // settling and the report each see a different answer.
  test("reads each answer once for the whole turn", () => {
    const ship = opening();
    let reads = 0;
    const pods: PodChoices = {
      get "sleeper-1"(): PodChoice {
        reads += 1;

        return reads === 2 ? "repair" : "let-go";
      },
      "sleeper-5": "let-go",
    };

    ship.resources.fuel = POD_REPAIR_FUEL - 1;

    const outcome = pass(ship, MIXED, { pods });

    expect(reads).toBe(1);
    expect(outcome.pods.map((pod) => [pod.sleeper.id, pod.choice])).toEqual([
      ["sleeper-1", "let-go"],
      ["sleeper-5", "let-go"],
    ]);
    expect(outcome.ship.cryo.sleepers.map((sleeper) => sleeper.id)).not.toContain("sleeper-1");
  });

  test("a turn with no failing pod needs no answer", () => {
    expect(pass(opening(), NONE, {}).pods).toEqual([]);
  });

  test("a malformed elective wake still throws beside a valid pod wake", () => {
    const pods: PodChoices = { "sleeper-1": "wake", "sleeper-5": "let-go" };

    expect(() => pass(opening(), MIXED, { pods, wake: ["sleeper-3", "sleeper-3"] })).toThrow(
      "sleeper-3 is named twice",
    );
    expect(() => pass(opening(), MIXED, { pods, wake: ["sleeper-9" as const] })).toThrow(
      "sleeper-9 is not in the cryo bank",
    );
  });

  test("wake, repair and let go on one turn, after an earlier elective wake", () => {
    const ship = opening();
    const podThree = ship.cryo.sleepers[2];
    const podFive = ship.cryo.sleepers[4];
    const outcome = pass(ship, ALL_THREE, {
      wake: ["sleeper-3"],
      pods: { "sleeper-1": "repair", "sleeper-2": "let-go", "sleeper-5": "wake" },
    });

    // Both woken joined in bank order with fresh ids: pod 3's elective, then pod 5's.
    expect(outcome.woken.map((person) => [person.id, person.name])).toEqual([
      ["crew-11", podThree?.name],
      ["crew-12", podFive?.name],
    ]);
    expect(outcome.pods.map((pod) => [pod.sleeper.id, pod.choice, pod.woken?.id ?? null])).toEqual([
      ["sleeper-1", "repair", null],
      ["sleeper-2", "let-go", null],
      ["sleeper-5", "wake", "crew-12"],
    ]);
    // Pod 1 sleeps on, awaiting its splice; pod 2's sleeper is gone; 3 and 5 woke.
    expect(outcome.ship.cryo.sleepers.map((sleeper) => [sleeper.id, sleeper.pod])).toEqual([
      ["sleeper-1", "awaiting-splice"],
      ["sleeper-4", "sound"],
    ]);
    // The repair's fuel came first, then the years' burn.
    expect(outcome.ship.resources.fuel).toBe(
      ship.resources.fuel - POD_REPAIR_FUEL - yearsBurn(ship.bays),
    );
  });

  test("a forced wake still needs a place", () => {
    const ship = opening();

    expect(() =>
      pass(ship, ALL_THREE, {
        wake: ["sleeper-3", "sleeper-4"],
        pods: { "sleeper-1": "wake", "sleeper-2": "let-go", "sleeper-5": "let-go" },
      }),
    ).toThrow("life support has 2 places free");
  });

  test("the expedition must fit the fuel the repairs leave", () => {
    const ship = opening();
    const pods: PodChoices = { "sleeper-1": "repair", "sleeper-5": "let-go" };
    const target = findOffer(ship);

    const choices = { ...podsFor(ship, target.seed), expedition: target.kind };

    ship.resources.fuel = POD_REPAIR_FUEL + 499;
    expect(() => pass(ship, target.seed, choices)).toThrow("needs 500 fuel");

    // Exactly enough: the repair, then the target, then nothing for the years.
    ship.resources.fuel = POD_REPAIR_FUEL + 500;

    const outcome = pass(ship, target.seed, choices);
    const repaired = outcome.pods.find((pod) => pod.choice === "repair");

    expect(outcome.expedition).toBe(target.kind);
    expect(outcome.ship.cryo.sleepers.find((s) => s.id === repaired?.sleeper.id)?.pod).toBe(
      "awaiting-splice",
    );
    expect(outcome.yearsBurned).toBe(0);
    expect(outcome.ship.resources.fuel).toBe(0);
    expect(() => pass(ship, MIXED, { pods })).not.toThrow();
  });

  // Two fixtures, the burn alone and with a target: the repair is paid first,
  // and the drive's burn is checked against what it leaves. The refusal and
  // the allowance are separate tests, so a wrong refusal can't hide the
  // allowance.
  describe("the drive's burn must fit the fuel the repairs and the target leave", () => {
    // 300 repair + 900 push, and 300 repair + 500 expedition + 900 push.
    const cases: [string, number, boolean][] = [
      ["the push", 1_200, false],
      ["the target and the push", 1_700, true],
    ];

    function drafted(withTarget: boolean, fuel: number) {
      const ship = opening();
      const target = findOffer(ship);
      const choices: Partial<TurnChoices> = withTarget
        ? { ...podsFor(ship, target.seed), expedition: target.kind, burn: "push" }
        : { pods: { "sleeper-1": "repair", "sleeper-5": "let-go" }, burn: "push" };

      ship.systems = { ...ship.systems, drive: { status: "working" } };
      ship.resources.fuel = fuel;

      return { ship, seed: withTarget ? target.seed : MIXED, choices };
    }

    test.each(cases)("a repair and %s are refused one short of %i", (_, enough, withTarget) => {
      const { ship, seed, choices } = drafted(withTarget, enough - 1);

      expect(() => pass(ship, seed, choices)).toThrow("can't push: needs 900 fuel");
    });

    test.each(cases)("a repair and %s go with exactly %i", (_, enough, withTarget) => {
      const { ship, seed, choices } = drafted(withTarget, enough);
      const outcome = pass(ship, seed, choices);

      expect(outcome.burn).toBe("push");
      expect(outcome.driveFuel).toBe(900);
      // Nothing left for the years: the repair was paid before the burn, not
      // hidden by the years' clamp.
      expect(outcome.yearsBurned).toBe(0);
      expect(outcome.expedition).toBe(choices.expedition ?? null);
      expect(outcome.pods.map((pod) => pod.choice)).toContain("repair");
      expect(outcome.ship.resources.fuel).toBe(0);
    });
  });

  test("on the approach the pods are answered the same way, and a sleeper let go never scores", () => {
    const ship = opening();

    ship.distance = COAST_DISTANCE;

    const kept = pass(ship, MIXED, { pods: { "sleeper-1": "repair", "sleeper-5": "repair" } });
    const lost = pass(ship, MIXED, { pods: { "sleeper-1": "repair", "sleeper-5": "let-go" } });

    expect(kept.birthStop).toBe("approach");
    expect(kept.ship.cryo.sleepers).toHaveLength(5);
    expect(lost.ship.cryo.sleepers).toHaveLength(4);
    expect(lost.ship.resources.fuel).toBe(kept.ship.resources.fuel + POD_REPAIR_FUEL);

    const sleeperPoints = (outcome: TurnOutcome) => {
      const arrival = decelerationCheck(outcome.ship);

      if (arrival.ending !== "arrived") {
        throw new Error("the opening's fuel lands");
      }

      return colonyScore(outcome.ship, outcome.archive, arrival).terms.find(
        (term) => term.kind === "sleepers",
      )?.points;
    };

    expect(sleeperPoints(kept)).toBe(100);
    expect(sleeperPoints(lost)).toBe(80);
  });

  describe("a forced wake of the only engineer, with no doctrine place", () => {
    // No one awake holds a skill, so no doctrine journeyman can take the woken
    // engineer in: they are left over, at 1 in 4 schism odds. Only the
    // engineer's pod is damaged.
    function stalledShip(): Ship {
      const ship = opening();

      ship.crew = ship.crew.map((member) => ({ ...member, skill: null }));
      ship.cryo.sleepers = ship.cryo.sleepers.map((sleeper) => {
        if (sleeper.skill.kind === "engineering") {
          return { ...sleeper, pod: "damaged" as const };
        }

        return { ...sleeper, pod: "sound" as const };
      });

      return ship;
    }

    function engineerId(ship: Ship) {
      const engineer = ship.cryo.sleepers.find((sleeper) => sleeper.skill.kind === "engineering");

      if (engineer === undefined) {
        throw new Error("the bank always holds an engineer");
      }

      return engineer.id;
    }

    function run(seed: number, choice: "wake" | "let-go"): TurnOutcome {
      const ship = stalledShip();

      return pass(ship, seed, {
        refit: { roomId: "hydroponics" },
        pods: { [engineerId(ship)]: choice },
      });
    }

    function findSeed(isWanted: (outcome: TurnOutcome) => boolean): number {
      const ship = stalledShip();

      for (let seed = 1; seed <= 2_000; seed += 1) {
        const fails = failingPods(ship, seed).includes(engineerId(ship));

        if (fails && isWanted(run(seed, "wake"))) {
          return seed;
        }
      }

      throw new Error("no such seed");
    }

    test("a schism keeps them from the paid repair; a quiet turn lets them build it", () => {
      const hit = run(
        findSeed((outcome) => outcome.integration.schism),
        "wake",
      );
      const quiet = run(
        findSeed((outcome) => !outcome.integration.schism),
        "wake",
      );

      for (const outcome of [hit, quiet]) {
        expect(outcome.pods.map((pod) => pod.choice)).toEqual(["wake"]);
        expect(outcome.integration.unintegrated.map((person) => person.skill?.kind)).toEqual([
          "engineering",
        ]);
        expect(outcome.ship.resources.feedstock).toBe(opening().resources.feedstock - 20);
      }

      expect(hit.capacity).toBe(0);
      expect(hit.ship.roomCondition.hydroponics).toEqual({ status: "repairing", progress: 0 });
      expect(quiet.capacity).toBe(0.5);
      expect(quiet.ship.roomCondition.hydroponics).toEqual({ status: "awaiting-commission" });
    });

    test("letting them go instead leaves no one to integrate and no one to build", () => {
      const seed = findSeed(() => true);
      const lost = run(seed, "let-go");

      expect(lost.integration.unintegrated).toEqual([]);
      expect(lost.woken).toEqual([]);
      expect(lost.capacity).toBe(0);
    });
  });
});

function findOffer(ship: Ship): { seed: number; kind: NonNullable<TurnChoices["expedition"]> } {
  for (let seed = 1; seed <= 2_000; seed += 1) {
    const offers = expeditionOffers(seed);
    const kind = offers[0];

    if (kind !== undefined && failingPods(ship, seed).length > 0) {
      return { seed, kind };
    }
  }

  throw new Error("no offer");
}

// Repairs the first failing pod and lets the rest go.
function podsFor(ship: Ship, seed: number): { pods: PodChoices } {
  const pods: PodChoices = {};

  for (const [index, id] of failingPods(ship, seed).entries()) {
    if (index === 0) {
      pods[id] = "repair";
    } else {
      pods[id] = "let-go";
    }
  }

  return { pods };
}

describe("a pod alarm that ran out (src/sim/pod-alarm.ts)", () => {
  // Run 1 with the watch's alarm run out on pod 2, which turn seed MIXED and
  // NONE leave holding, and a dormant flag on pod 3, sound (spliced in the
  // watch after its alarm ran out).
  function alarmed(): Ship {
    const ship = opening();

    for (const sleeper of ship.cryo.sleepers) {
      if (sleeper.id === "sleeper-2" || sleeper.id === "sleeper-3") {
        sleeper.alarmRanOut = true;
      }
    }

    return ship;
  }

  function flags(ship: Ship): boolean[] {
    const all: boolean[] = [];

    for (const sleeper of ship.cryo.sleepers) {
      all.push(sleeper.alarmRanOut);
    }

    return all;
  }

  function pass(ship: Ship, seed: number, pods: PodChoices): TurnOutcome {
    const archive = openingArchive(ship);

    return passGeneration(
      ship,
      archive,
      {
        curriculum: evenCurriculum(),
        kept: archive.slice(0, keepCount(archive, ship.bays)),
        crewTarget: 0,
        pods,
      },
      seed,
    );
  }

  test("fails its pod without the roll; a sound pod with the flag doesn't fail", () => {
    expect(failingPods(alarmed(), NONE)).toEqual(["sleeper-2"]);
    expect(failingPods(alarmed(), MIXED)).toEqual(["sleeper-1", "sleeper-2", "sleeper-5"]);
  });

  test("settling clears every flag in the bank it returns and leaves the ship it was given alone", () => {
    const ship = alarmed();

    for (const pods of [{}, { "sleeper-2": "repair" }, { "sleeper-2": "let-go" }] as PodChoices[]) {
      const settled = settlePods(ship, NONE, pods, []);

      expect(flags(settled.ship)).not.toContain(true);
      expect(flags(ship)).toEqual([false, true, true, false, false]);
    }

    // Projected before the answer is in, the pod still needs one.
    settlePods(ship, NONE, {}, []);

    expect(failingPods(ship, NONE)).toEqual(["sleeper-2"]);
    expect(podChoicesRefusal(ship, NONE, {}, [])).toBe("pod 2 is failing and needs an answer");
  });

  test("the turn refuses Pass without its answer, reports it once, and hands on no flag", () => {
    expect(() => pass(alarmed(), NONE, {})).toThrow("pod 2 is failing and needs an answer");

    for (const choice of ["wake", "repair", "let-go"] as const) {
      const outcome = pass(alarmed(), NONE, { "sleeper-2": choice });

      expect(outcome.pods.map((pod) => [pod.sleeper.id, pod.choice])).toEqual([
        ["sleeper-2", choice],
      ]);
      expect(flags(outcome.ship)).not.toContain(true);
      // The next turn rolls as if no alarm had run out.
      expect(failingPods(outcome.ship, NONE)).toEqual([]);
    }
  });

  test("on the approach the same", () => {
    const ship = alarmed();

    ship.distance = COAST_DISTANCE;

    expect(() => pass(ship, NONE, {})).toThrow("pod 2 is failing and needs an answer");

    const outcome = pass(ship, NONE, { "sleeper-2": "repair" });

    expect(outcome.birthStop).toBe("approach");
    expect(outcome.pods.map((pod) => [pod.sleeper.id, pod.choice])).toEqual([
      ["sleeper-2", "repair"],
    ]);
    expect(flags(outcome.ship)).not.toContain(true);
  });
});
