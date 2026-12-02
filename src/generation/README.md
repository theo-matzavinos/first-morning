# src/generation

The generation turn between watches: pure, seeded rules and the Solid screen that runs them. Owned by skeleton slice 4.

## Use

Mount one `GenerationTurn` per turn, keyed, with the Ship `endWatch` returned, the archive still held and a seed of its own (not the one `createShip` or the watch used: each restarts the same random stream). The game's host is `src/app/app.tsx` (seeds from `src/app/flow.ts`); the snippet below is the minimal shape.

```tsx
import { Show } from "solid-js";
import { GenerationTurn, type Archive } from "../generation";
import type { Ship } from "../sim";

type Turn = { ship: Ship; archive: Archive; seed: number };

// The host sets `turn` when a watch ends (the Ship endWatch returned, the archive it
// carries, FULL_ARCHIVE on the first turn) and clears it when beginWatch starts the next.
function BetweenWatches(props: {
  turn: Turn | null;
  beginWatch: (ship: Ship, archive: Archive) => void;
}) {
  return (
    <Show when={props.turn} keyed>
      {(current) => (
        <GenerationTurn
          ship={current.ship}
          archive={current.archive}
          seed={current.seed}
          // next: { ship: Ship; archive: Archive }. Pass the values on: a signal set
          // in this handler still reads its old value until Solid flushes.
          onContinue={(next) => props.beginWatch(next.ship, next.archive)}
        />
      )}
    </Show>
  );
}
```

The screen focuses its own headings; whatever replaces it owns focus there. The rules work without the screen:

```ts
import {
  evenCurriculum,
  expeditionOffers,
  expeditionRefusal,
  FULL_ARCHIVE,
  keepCount,
  passGeneration,
  refitRefusal,
  type RefitPlan,
} from "../generation";

// Keep the first 3 records, or 4 with an archive vault built.
const kept = FULL_ARCHIVE.slice(0, keepCount(FULL_ARCHIVE, ship.bays));
// Optional. refitRefusal gives null, or why it can't go ahead ("needs 40 feedstock").
const draft = { bayId: "bay-2", module: "air-scrubber" } as const;
let refit: RefitPlan | null = null;

if (refitRefusal(ship, draft) === null) {
  refit = draft;
}

// Optional too. One of this turn's offers, if the fuel covers it.
const offers = expeditionOffers(seed); // [] | ["comet"] | ["debris-field", "derelict-probe"]
const expedition = offers.find((target) => expeditionRefusal(ship, seed, target) === null) ?? null;

const outcome = passGeneration(
  ship,
  FULL_ARCHIVE,
  { curriculum: evenCurriculum(), kept, refit, expedition },
  seed,
);
// { ship, archive, died: { person, ageAtDeath }[], born, teaching, forgotten,
//   refits: { bayId, module, progress, gained }[], capacity, expedition, recovered }
```

## Refits

A refit builds one module (`MODULES` in src/sim) into an empty bay. The player plans at most one a turn; `passGeneration` charges its `feedstockCost` once, as the turn passes, and the crew build it over the years.

- **Pace.** `buildCapacity(crew)`: 0.5 of a refit a turn per engineering journeyman and 0.25 per other engineer (any engineering level below 0.5), counted from the crew at the turn's start, so crew who die in the skip still count and the apprentices born in it build from the next turn. With nobody who knows engineering, refits stall. Rates are quarters, so progress is exact and reaches 1 exactly.
- **Queue.** Several refits can be under way. The turn's capacity goes to the refit nearest done first (ties in bay order), each up to 1; at 1 the bay is built. A refit can wait a turn behind another (`gained` 0 while `capacity` > 0).
- **One of each.** A module built or under way can't be planned again; a plan must name an empty bay and the feedstock must cover the cost (exactly enough is fine). `refitRefusal` and `moduleRefusal` give the reason; `passGeneration` throws it.
- **Effects.** A school or archive vault counts only if it was built when the turn started (one finishing this turn works from the next). The school raises the learning of apprentices taught from a manual alone from 0.3× to 0.7×. The archive vault keeps one more record: `min(held, ceil(held / 2) + 1)`. Neither needs fuel.
- **Try refits without an expedition.** Feedstock starts at 0 and only expeditions bring it in. Under `pnpm dev`, open the app with `?feedstock=<n>` (a whole number in digits, such as `http://localhost:5173/?seed=424&feedstock=200`) and every run starts with that much, Restart included; anything else gives 0. The dev server reads it whatever its `NODE_ENV`; any build ignores it, whatever its mode or `NODE_ENV` (`parseFeedstock` in src/app/flow.ts, `devFeedstock` in src/app/app.tsx).

## Expeditions

A turn may offer targets for the next watch (src/sim/README.md # Expeditions plays it out).

- **Offers.** `expeditionOffers(seed)`: none a quarter of the time, one half the time, two distinct a quarter, from a stream salted off the turn seed, so choosing one changes no death, birth or lesson.
- **Choice.** At most one, or none. `expeditionRefusal` gives null, "not in range this turn" or "needs 500 fuel"; exactly `EXPEDITION_FUEL_COST` is enough and leaves none (the screen warns that nothing will be powered). `passGeneration` throws the refusal, burns the fuel once and sets `ship.expedition`, so the next watch is an expedition watch.
- **A record brought home.** When the last watch's EVA crew carried a derelict probe's record aboard (`ship.recoveredRecord`), `recoverRecord(ship, archive, seed)` picks one of the records the ship has lost, from its own salted stream, and puts it back in archive order. The screen calls it once at mount and `passGeneration` makes the same call, so the keep count, the list, a forced keep, teaching and `forgotten` all include it; the outcome names it in `recovered`. Kept, a recovered manual teaches again; dropped, it is forgotten again.

## The turn, in order

1. A record the last watch's EVA crew brought home is put back in the archive. The player keeps `keepCount(archive, ship.bays)` records (half of those held, rounded up: 6 → 3 → 2 → 1 → 1; with an archive vault, one more up to all of them), spreads `CURRICULUM_POINTS` (10) hours across the skills, may plan one refit and may choose one offered target.
2. Judged at the turn's start: who can teach (journeymen, level ≥ 0.5, alive now, and the kept manuals; a skill with neither is lost), the build capacity, and whether a school or vault is built.
3. The planned refit's feedstock is charged and its bay starts at 0; the capacity builds the refits under way (# Refits). A chosen target's fuel is burned.
4. Deaths, by the age each person would reach at the turn's end (`deathOdds`: under 50 5%, 50s 15%, 60s 30%, 70s 60%, 80+ 90%).
5. Births refill the crew to `TARGET_CREW` (10) if anyone survived. Newborns take ids from `nextCrewNumber` and are 16–20 at the turn's end.
6. The newborns are the apprentices, split across teachable skills by the curriculum (whole people, largest remainder, seeded ties). Taught by journeymen they reach 0.5–0.9; from a manual alone, 0.3× that (0.7× with a school). With no hour on a teachable skill they stay untrained.
7. Survivors are 20 years older. A sealed but unpatched breach that `endWatch` carried is repaired during the turn (no drone involved), every door opens and every room's and module's power is switched on; resources carry over unchanged but for the feedstock a refit spent and the fuel an expedition burned, so with no fuel left nothing is actually powered.

`preview.html` is a dev-only page (`pnpm dev`, then `/src/generation/preview.html?seed=1`) that plays real watches headlessly to a sealed end and runs a turn between them. An offered target can be chosen there and its fuel is charged, but the preview ends that expedition watch at tick zero with nobody launched, so the EVA itself needs the main app. The build ignores it.
