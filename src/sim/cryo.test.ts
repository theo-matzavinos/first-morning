import { expect, test } from "vitest";

import { createShip, formatCryoBank, formatDamagedPods, SKILLS, STARTING_SLEEPERS } from "./index";

test("a fresh ship banks one earthborn journeyman per skill and the embryos", () => {
  for (const seed of [1, 2, 3, 15, 2016]) {
    const ship = createShip(seed);
    const { sleepers, embryos } = ship.cryo;
    const crewNames = new Set(ship.crew.map((person) => person.name));

    // The approved launch bank (plan-5 D1).
    expect(embryos).toBe(40);
    expect(sleepers).toHaveLength(STARTING_SLEEPERS);
    expect(sleepers.map((sleeper) => sleeper.id)).toEqual([
      "sleeper-1",
      "sleeper-2",
      "sleeper-3",
      "sleeper-4",
      "sleeper-5",
    ]);
    expect(new Set(sleepers.map((sleeper) => sleeper.skill.kind))).toEqual(new Set(SKILLS));

    for (const sleeper of sleepers) {
      expect(sleeper.age).toBeGreaterThanOrEqual(25);
      expect(sleeper.age).toBeLessThanOrEqual(45);
      expect(sleeper.skill.level).toBeGreaterThanOrEqual(0.6);
      expect(sleeper.skill.level).toBeLessThan(0.9);
      expect(crewNames.has(sleeper.name)).toBe(false);
    }

    expect(new Set(sleepers.map((sleeper) => sleeper.name)).size).toBe(STARTING_SLEEPERS);
    // Sleepers have their own ids: the next newborn is still crew-11.
    expect(ship.nextCrewNumber).toBe(11);
  }
});

test("the bank is seeded: the same seed banks the same sleepers", () => {
  expect(createShip(42).cryo).toEqual(createShip(42).cryo);
  expect(createShip(42).cryo).not.toEqual(createShip(43).cryo);
});

// The roster the P2 prototypes replayed (seed 15's wake flow uses Leila in pod 3).
test("seed 15 banks the roster the design was exercised on", () => {
  const roster = createShip(15).cryo.sleepers.map(
    (sleeper) => `${sleeper.id} ${sleeper.name} ${sleeper.age} ${sleeper.skill.kind}`,
  );

  expect(roster).toEqual([
    "sleeper-1 Arjun 43 history",
    "sleeper-2 Ilse 29 doctrine",
    "sleeper-3 Leila 39 engineering",
    "sleeper-4 Wren 41 medicine",
    "sleeper-5 Yusuf 37 agriculture",
  ]);
});

test("the bank reads as its counts, singular for one", () => {
  const { sleepers } = createShip(15).cryo;

  expect(formatCryoBank({ sleepers, embryos: 40 })).toBe("5 sleepers · 40 embryos");
  expect(formatCryoBank({ sleepers: sleepers.slice(0, 1), embryos: 1 })).toBe(
    "1 sleeper · 1 embryo",
  );
  expect(formatCryoBank({ sleepers: [], embryos: 0 })).toBe("0 sleepers · 0 embryos");
});

test("the damaged pods read as their numbers in pod order, or nothing", () => {
  const { sleepers } = createShip(15).cryo;
  const damage = (numbers: number[]) =>
    sleepers.map((sleeper, index) =>
      numbers.includes(index + 1) ? { ...sleeper, pod: "damaged" as const } : sleeper,
    );

  expect(formatDamagedPods({ sleepers: damage([2, 4, 5]), embryos: 40 })).toBe(
    "pods 2, 4 and 5 damaged",
  );
  expect(formatDamagedPods({ sleepers: damage([1, 3]), embryos: 40 })).toBe("pods 1 and 3 damaged");
  expect(formatDamagedPods({ sleepers: damage([3]), embryos: 40 })).toBe("pod 3 damaged");
  expect(formatDamagedPods({ sleepers, embryos: 40 })).toBeNull();
});

test("pods repaired and awaiting their splice follow the damaged ones", () => {
  const { sleepers } = createShip(15).cryo;
  const mark = (marks: Record<number, "damaged" | "awaiting-splice">) =>
    sleepers.map((sleeper, index) => {
      const pod = marks[index + 1];

      return pod === undefined ? sleeper : { ...sleeper, pod };
    });

  expect(formatDamagedPods({ sleepers: mark({ 2: "awaiting-splice" }), embryos: 40 })).toBe(
    "pod 2 awaits its splice",
  );
  expect(
    formatDamagedPods({
      sleepers: mark({ 1: "awaiting-splice", 3: "damaged", 4: "awaiting-splice" }),
      embryos: 40,
    }),
  ).toBe("pod 3 damaged · pods 1 and 4 await their splice");
});
