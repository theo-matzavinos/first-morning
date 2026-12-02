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
import { evenCurriculum, FULL_ARCHIVE, passGeneration } from "../generation";

const kept = ["manual:engineering", "manual:medicine", "earth-culture"] as const;
const outcome = passGeneration(ship, FULL_ARCHIVE, { curriculum: evenCurriculum(), kept }, seed);
// { ship, archive, died: { person, ageAtDeath }[], born, teaching, forgotten }
```

## The turn, in order

1. The player keeps `keepCount(archive)` records (half of those held, rounded up: 6 → 3 → 2 → 1 → 1) and spreads `CURRICULUM_POINTS` (10) hours across the skills.
2. Who can teach is judged at the turn's start: journeymen (level ≥ 0.5) alive now, and the kept manuals. A skill with neither is lost.
3. Deaths, by the age each person would reach at the turn's end (`deathOdds`: under 50 5%, 50s 15%, 60s 30%, 70s 60%, 80+ 90%).
4. Births refill the crew to `TARGET_CREW` (10) if anyone survived. Newborns take ids from `nextCrewNumber` and are 16–20 at the turn's end.
5. The newborns are the apprentices, split across teachable skills by the curriculum (whole people, largest remainder, seeded ties). Taught by journeymen they reach 0.5–0.9; from a manual alone, 0.3× that. With no hour on a teachable skill they stay untrained.
6. Survivors are 20 years older. A sealed but unpatched breach that `endWatch` carried is repaired during the turn (no drone involved), every door opens and every room's power is switched on; resources carry over unchanged, so with no fuel left nothing is actually powered.

`preview.html` is a dev-only page (`pnpm dev`, then `/src/generation/preview.html?seed=1`) that plays real watches headlessly to a sealed end and runs a turn between them. The build ignores it.
