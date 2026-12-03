# src/generation

The generation turn between watches: pure, seeded rules and the Solid screen that runs them. Owned by skeleton slice 4.

## Use

Mount one `GenerationTurn` per turn, keyed, with the Ship `endWatch` returned, the archive still held, a seed of its own (not the one `createShip` or the watch used: each restarts the same random stream) and its place in the voyage. The game's host is `src/app/app.tsx`, and `afterTurn` in `src/app/flow.ts` decides what follows a turn: the next watch, or once a turn's outcome ship has covered the last of the distance (`distance === 0`) the epilogue. The snippet below is the minimal shape.

```tsx
import { Show } from "solid-js";
import { GenerationTurn, type Archive } from "../generation";
import type { Ship } from "../sim";

type Turn = { ship: Ship; archive: Archive; seed: number; number: number };

// The host sets `turn` when a watch ends (the Ship endWatch returned, the archive it
// carries, FULL_ARCHIVE on the first turn) and clears it when it moves on.
function BetweenWatches(props: {
  turn: Turn | null;
  beginWatch: (number: number, ship: Ship, archive: Archive) => void;
  // `turns` is how many generation turns the voyage took; the epilogue's year
  // comes from it.
  endVoyage: (ship: Ship, archive: Archive, turns: number) => void;
}) {
  // No watch follows the turn that reaches the star: its outcome goes to the
  // deceleration check.
  function continueFrom(current: Turn, next: { ship: Ship; archive: Archive }) {
    if (next.ship.distance === 0) {
      props.endVoyage(next.ship, next.archive, current.number);
    } else {
      props.beginWatch(current.number + 1, next.ship, next.archive);
    }
  }

  return (
    <Show when={props.turn} keyed>
      {(current) => (
        <GenerationTurn
          ship={current.ship}
          archive={current.archive}
          seed={current.seed}
          // The turn's place in the voyage, from 1, for the heading. The turn that
          // reaches the star (reachesStar(ship)) offers no target and its button brakes.
          number={current.number}
          // next: { ship: Ship; archive: Archive }. Pass the values on: a signal set
          // in this handler still reads its old value until Solid flushes.
          onContinue={(next) => continueFrom(current, next)}
        />
      )}
    </Show>
  );
}
```

The screen focuses its own headings; whatever replaces it owns focus there. The rules work without the screen:

```ts
import {
  defaultBirthSource,
  defaultCrewTarget,
  evenCurriculum,
  expeditionOffers,
  expeditionRefusal,
  keepCount,
  passGeneration,
  recoverRecord,
  refitRefusal,
  type RefitPlan,
  wakeRefusal,
} from "../generation";
import { reachesStar } from "../sim";

// `archive` is what the ship carries (FULL_ARCHIVE on the first turn). A record the
// last watch's EVA crew brought home is held this turn too, so choose from `held`;
// passGeneration makes the same recoverRecord call itself.
const { archive: held } = recoverRecord(ship, archive, seed);
// Keep the first 3 of 6, or one more with an archive vault built.
const kept = held.slice(0, keepCount(held, ship.bays));
// Optional. refitRefusal gives null, or why it can't go ahead ("needs 40 feedstock").
const draft = { bayId: "bay-2", module: "air-scrubber" } as const;
let refit: RefitPlan | null = null;

if (refitRefusal(ship, draft) === null) {
  refit = draft;
}

// Optional too. One of this turn's offers, if the fuel covers it. On the turn that
// reaches the star no watch follows to meet a target: expeditionRefusal refuses every
// one ("the ship is turning to brake") and the screen offers none.
const offers = reachesStar(ship) ? [] : expeditionOffers(seed); // [] | ["comet"] | ["debris-field", "derelict-probe"]
const expedition = offers.find((target) => expeditionRefusal(ship, seed, target) === null) ?? null;

// Optional. Sleepers to wake as the turn starts, by their bank ids. wakeRefusal gives
// null, or why not ("life support has 1 place free"); passGeneration throws it.
const wake = wakeRefusal(ship, ["sleeper-3"]) === null ? (["sleeper-3"] as const) : [];
// Optional. The crew size births refill to, a whole number from 0 to life support
// capacity; omitted is defaultCrewTarget(ship): 10, or the capacity if lower.
// crewTargetRefusal gives null or the allowed range; passGeneration throws it.
const crewTarget = defaultCrewTarget(ship);
// Optional. Where this turn's births come from: "embryos" or "natural"; omitted is
// defaultBirthSource(ship): embryos while the bank has any, else natural.
// birthSourceRefusal gives null or why not ("the embryo bank is empty"); on the
// approach any source is accepted and does nothing. passGeneration throws it.
const birthSource = defaultBirthSource(ship);

const outcome = passGeneration(
  ship,
  archive,
  { curriculum: evenCurriculum(), kept, refit, expedition, wake, crewTarget, birthSource },
  seed,
);
// { ship, archive, died: { person, ageAtDeath }[], born, diedYoung: Person[],
//   birthSource, teaching, forgotten, refits: { bayId, module, progress, gained }[],
//   capacity, expedition, recovered, yearsBurned, woken: Person[],
//   birthStop: "approach" | "zero" | "nobody" | "capacity" | "target" | "parents" | "embryos" }
```

## The cryo bank

The ship carries frozen cargo in `ship.cryo` (src/sim/cryo.ts): five sleepers, earthborn journeymen with one skill each, and 40 embryos. What is still banked at the star scores in the colony when someone awake lands it (20 a sleeper, 5 an embryo, under the landing grade; a ship that arrives with nobody awake founds no colony); every person woken, and every embryo birth, comes out of it (docs/adr/0006); natural births thaw nothing (docs/adr/0007).

- **Life support capacity.** `lifeSupportCapacity(ship.bays)` in src/sim: the rooms' 11 places, plus 3 for a built hydroponics bay and 2 for a built air scrubber. It's judged once, from the bays as the turn starts, and caps who can be awake after wakes and births; a module finishing this turn adds its places from the next, and a module's power switch doesn't matter (it counts what is built, like the years' burn). Watch air and power don't read it.
- **Wakes.** `wakeSleepers(ship, wake)` moves the chosen sleepers into the crew as the turn starts, in bank order whatever order they were chosen in, each with a fresh crew id from `nextCrewNumber`. They count for teaching and build capacity, age and roll their death like everyone else. A pod, once emptied, stays empty. The screen previews the same call, so its crew list, curriculum, teaching sources and refit pace show the woken.
- **Births.** After the deaths births refill the crew from the turn's one source. Each embryo birth thaws one embryo; natural births thaw none but need two survivors. Births stop at the first of: the refill target, life support capacity and, for embryo births, an empty bank; with nobody left alive, none. `birthStop` says which: too few parents for natural births is the reason ahead of the target or capacity, since none were possible. Embryo births can't be chosen with an empty bank (`birthSourceRefusal`). The turn that reaches the star has no births, so its embryos stay banked for the score.
- **The gene pool.** `ship.genePool`, 0 to 100 from 60 (src/sim/gene-pool.ts), moves only in a generation turn: +4 for each embryo birth, −4 for each natural birth, clamped (`genePoolAfter`, src/generation/gene-pool.ts). Below 40 (narrow) each natural birth has a 1 in 2 chance to die in childhood, below 20 (failing) 3 in 4 (`childhoodDeathOdds`), judged from the pool as the turn starts; embryo births are always healthy. Every birth, a child who dies young included, takes a crew id, moves the pool and counts toward the refill target; the children who die are `diedYoung`, untrained and not crew. The childhood rolls use their own stream, after every birth's name, age and id, so an embryo-only turn draws exactly what it did before natural births existed. A watch carries the pool unchanged; waking a sleeper doesn't move it (docs/adr/0007).
- **The screen.** The Cryo bank section lists the sleepers to wake, the places taken and where they come from, and a "Refill the crew to" stepper that starts at `defaultCrewTarget` each turn. While life support is full every unchecked Wake box is disabled and points to the reason; a checked one stays enabled so the wake can be undone (`wakeBox`). The stepper shows except on the last turn (`birthControl`), where it gives way to a note that no children are born on the approach; its note says which targets bring no births from the chosen source (`stepperNote`). Under it a Births radio picks the source, each option saying what a birth costs, does to the pool and risks this turn (`birthSourceLines`): Thaw embryos is disabled, with its reason, when the bank is empty; Natural births never is, and with fewer than two awake (staged wakes counted) says no one is born. The radios are disabled on the approach. With no apprentices coming (the last turn, a target of 0 or 1, which anyone who survives already meets, natural births at a target of 2 or with fewer than two awake) the curriculum gives way to the reason (`noApprenticesReason`) and the turn passes an even one; the lede asks only for the decisions left (`turnLede`). The Gene pool section beside it shows the meter with its 40 mark, the value and tier, what this turn's choice does to it, and the standing rule (`genePoolLines`). The outcome's Woken section says what became of each woken sleeper; a line says how many were born, how many embryos they thawed or how many joined the crew, and why births stopped; and the gene pool lines name any child who died young and how the pool moved (`genePoolReportLines`).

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
- **Choice.** At most one, or none. `expeditionRefusal` gives null, "the ship is turning to brake" (on the turn that reaches the star, before any other check), "not in range this turn" or "needs 500 fuel"; exactly `EXPEDITION_FUEL_COST` is enough and leaves none for the years (# Fuel). `passGeneration` throws the refusal, burns the fuel once and sets `ship.expedition`, so the next watch is an expedition watch. The last turn of the voyage offers none: the ship is turning to brake.
- **A record brought home.** When the last watch's EVA crew carried a derelict probe's record aboard (`ship.recoveredRecord`), `recoverRecord(ship, archive, seed)` picks one of the records the ship has lost, from its own salted stream, and puts it back in archive order. The screen calls it once at mount and `passGeneration` makes the same call, so the keep count, the list, a forced keep, teaching and `forgotten` all include it; the outcome names it in `recovered`. Kept, a recovered manual teaches again; dropped, it is forgotten again.

## Fuel

Every turn burns the years' fuel, and a turn with an expedition burns that first; nothing refuels (docs/adr/0004):

```ts
import { expeditionRefusal, fuelAfterTurn, passGeneration, yearsBurn } from "../generation";

// A ship with a built hydroponics bay.
yearsBurn(ship.bays); // 560: 40 × (11 room draw + 3 hydroponics bay)

// Only with no target, or one expeditionRefusal accepts (at least 500 fuel):
// fuelAfterTurn doesn't check, and passGeneration throws the refusal.
if (expeditionRefusal(ship, seed, "comet") === null) {
  fuelAfterTurn(ship, "comet"); // fuel 6000: 4940; fuel 700: 0 (the years take the 200 left)
}
fuelAfterTurn(ship, null); // fuel 6000: 5440

const outcome = passGeneration(ship, archive, choices, seed);
outcome.ship.resources.fuel === fuelAfterTurn(ship, choices.expedition ?? null); // the same rule
outcome.yearsBurned; // what the years actually burned: 560, or 200 in the 700 case
```

- **Expedition.** A chosen target burns `EXPEDITION_FUEL_COST` (500) first.
- **The years' burn.** Then the twenty years burn `YEARS_FUEL_PER_DRAW` (40) per unit of draw: the rooms' 11 (440) and each built module that draws power (hydroponics bay 3 → 120, air scrubber 2 → 80), whatever its switch says and whether or not the fuel lasts. A module finished this turn counts from the next; a refit under way, a school and an archive vault burn nothing. With less fuel than the burn, the years burn what is left and the ship leaves the turn dry: a next watch starts with nothing powered, and after the last turn the deceleration check sees 0. Fuel only: the years add no food or air. `passGeneration` applies the same rule as `fuelAfterTurn` and reports the years' part as `yearsBurned`.
- **The screen.** The Fuel section shows the fuel now against the braking reserve, the years' burn by part, what is left after the turn with the chosen target (a live region, which also warns when nothing will be powered in the next watch) and what the turns after need at least for standing power, ending with the landing thresholds; on the last turn, the deceleration check and the thresholds instead. Each target says what it leaves after the years, and that nothing will be powered in the next watch when that is 0; each drawing module's refit option says its years' burn, and a hydroponics bay's or air scrubber's the life support places it adds, both from the turn after it is built (`refitNote`). The outcome reports the fuel burned and the balance against the reserve.
- **The last turn.** The turn that reaches the star (`reachesStar`: 0.4 ly or less to go) offers no target (`expeditionRefusal` refuses any), warns that a record not kept can't be found again, drops the refit options' fuel and life support note (no turn follows) and its button reads "Brake for the star": the app runs `decelerationCheck` on the outcome and shows the epilogue.

## The turn, in order

1. A record the last watch's EVA crew brought home is put back in the archive. The player keeps `keepCount(archive, ship.bays)` records (half of those held, rounded up: 6 → 3 → 2 → 1 → 1; with an archive vault, one more up to all of them), spreads `CURRICULUM_POINTS` (10) hours across the skills, may plan one refit and may choose one offered target.
2. The chosen sleepers wake and join the crew (# The cryo bank). Life support capacity is read from the bays as the turn starts.
3. Judged at the turn's start, with the woken: who can teach (journeymen, level ≥ 0.5, alive now, and the kept manuals; a skill with neither is lost), the build capacity, and whether a school or vault is built.
4. Fuel: a chosen target's 500, then the years' burn, from the bays as the turn started (# Fuel). The planned refit's feedstock is charged and its bay starts at 0; the capacity builds the refits under way (# Refits).
5. Deaths, by the age each person would reach at the turn's end (`deathOdds`: under 50 5%, 50s 15%, 60s 30%, 70s 60%, 80+ 90%).
6. Births, if anyone survived and the turn doesn't reach the star, from the chosen source: embryo births thaw one embryo each; natural births need two survivors and thaw none. They refill the crew up to the refill target or life support capacity, and embryo births also stop at the bank's last embryo, whichever comes first. Newborns take ids from `nextCrewNumber` (after the woken) and are 16–20 at the turn's end. Below a gene pool of 40, as the turn started, each natural birth then rolls for childhood death; the gene pool moves by every birth (# The cryo bank).
7. The newborns who survive childhood are the apprentices, split across teachable skills by the curriculum (whole people, largest remainder, seeded ties). Taught by journeymen they reach 0.5–0.9; from a manual alone, 0.3× that (0.7× with a school). With no hour on a teachable skill they stay untrained.
8. Survivors are 20 years older. A sealed but unpatched breach that `endWatch` carried is repaired during the turn (no drone involved), every door opens and every room's and module's power is switched on; resources carry over unchanged but for the feedstock a refit spent and the fuel the expedition and the years burned, so with no fuel left nothing is actually powered.

`preview.html` is a dev-only page (`pnpm dev`, then `/src/generation/preview.html?seed=1`) that plays real watches headlessly to a sealed end and runs a turn between them (the first turn can be staged with `pool`, `embryos`, `awake`, `sleepers` and `approach`; see preview.tsx), until a turn reaches the star, then names the deceleration check's result (the landing grade, or an overshoot). An offered target can be chosen there and its fuel is charged, but the preview ends that expedition watch at tick zero with nobody launched, so the EVA itself needs the main app. The build ignores it.
