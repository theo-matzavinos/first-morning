import { describe, expect, test } from "vitest";

import {
  canCoverTeam,
  canLaunchEva,
  createShip,
  DRONE_PHASE_TICKS,
  issue,
  startWatch,
  step,
  type CrewId,
  type Watch,
} from "../sim";
import { expeditionAnnouncement, haulAboard, hitsAnnounced } from "./eva-panel";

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
