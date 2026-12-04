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
// carries, openingArchive(ship) on the first turn) and clears it when it moves on.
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
  burnRefusal,
  defaultBirthSource,
  defaultCrewTarget,
  evenCurriculum,
  expeditionOffers,
  expeditionRefusal,
  failingPods,
  keepCount,
  passGeneration,
  refitRefusal,
  settlePods,
  type PodChoices,
  restoreRefusal,
  type RefitPlan,
  turnStart,
  wakeRefusal,
} from "../generation";
import { reachesStar } from "../sim";

// `archive` is what the ship carries (openingArchive(ship) on the first turn: the
// records the ray didn't corrupt). A record the last watch's EVA crew brought home
// is held this turn too, and so is one a historian spliced last watch (docs/adr/0014),
// so choose from `held` and check the restore on `started`, the ship with it admitted;
// passGeneration makes the same turnStart call itself, on the ship it is given.
const { archive: held, ship: started } = turnStart(ship, archive, seed);
// Optional: one corrupted record to restore, once the archive room works, while no
// other awaits its splice and not on the approach. Nothing changes this turn: a
// historian splices it in the next watch, and it joins as the turn after starts.
const restore = restoreRefusal(started, "manual:medicine") === null ? "manual:medicine" : null;
// Keep half of what is held, rounded up, or one more with an archive vault built:
// at the ray's opening 2 of 3, since nothing can be restored until the archive is
// repaired and commissioned.
const kept = held.slice(0, keepCount(held, ship.bays));
// Optional: one new job, a module into an empty bay or a room repair ({ roomId: "medbay" }).
// refitRefusal gives null, or why it can't go ahead ("needs 40 feedstock",
// "the medbay isn't offline").
const draft = { bayId: "bay-2", module: "air-scrubber" } as const;
let refit: RefitPlan | null = null;

if (refitRefusal(ship, draft) === null) {
  refit = draft;
}

// Required when a damaged pod fails this turn: one answer for each failing pod
// (# The cryo bank). Here each is let go; "wake" joins the wakes and "repair" pays 300
// fuel first (nothing for a pod already repaired and awaiting its splice). podChoicesRefusal gives null or why not; passGeneration throws it.
const failing = failingPods(ship, seed); // [] on most turns, ["sleeper-1", "sleeper-5"] on some
const pods: PodChoices = Object.fromEntries(failing.map((id) => [id, "let-go"]));
// The ship as the turn starts once the pods are answered: repairs paid, the let go gone.
// Fuel and wakes are judged on it.
const { ship: settled } = settlePods(ship, seed, pods, []);

// Optional too. One of this turn's offers, if the fuel covers it. On the turn that
// reaches the star no watch follows to meet a target: expeditionRefusal refuses every
// one ("the ship is turning to brake") and the screen offers none.
const offers = reachesStar(ship) ? [] : expeditionOffers(seed); // [] | ["comet"] | ["debris-field", "derelict-probe"]
const expedition = offers.find((target) => expeditionRefusal(settled, seed, target) === null) ?? null;
// Optional: push, if the drive works and the fuel the expedition leaves pays for it (# The drive).
const burn = burnRefusal(settled, "push", expedition) === null ? "push" : "coast";

// Optional. Sleepers to wake as the turn starts, by their bank ids; a failing pod's
// sleeper wakes through its answer instead. wakeRefusal gives null, or why not
// ("life support has 1 place free"); passGeneration throws it.
const canWakeThree = !failing.includes("sleeper-3") && wakeRefusal(settled, ["sleeper-3"]) === null;
const wake = canWakeThree ? (["sleeper-3"] as const) : [];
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
  { curriculum: evenCurriculum(), kept, refit, expedition, wake, pods, crewTarget, birthSource, restore, burn },
  seed,
);
// { ship, archive, died: { person, ageAtDeath }[], born, diedYoung: Person[],
//   birthSource, teaching, forgotten,
//   integration: { integrators, integrated, unintegrated: Person[], hours, untrained, schism },
//   refits: (({ bayId, module } | { roomId } | { system: "drive" }) & { progress, work, gained })[],
//   capacity, expedition, recovered, restored, yearsBurned, woken: Person[],
//   burn, travelled, driveFuel, pods: { sleeper, choice, woken: Person | null }[],
//   birthStop: "approach" | "zero" | "nobody" | "capacity" | "target" | "parents" | "embryos" }
```

## The cryo bank

The ship carries frozen cargo in `ship.cryo` (src/sim/cryo.ts): five sleepers, earthborn journeymen with one skill each, and 40 embryos. What is still banked at the star scores in the colony when someone awake lands it (20 a sleeper, 5 an embryo, under the landing grade; a ship that arrives with nobody awake founds no colony); every person woken, and every embryo birth, comes out of it (docs/adr/0006); natural births thaw nothing (docs/adr/0007).

- **Life support capacity.** `lifeSupportCapacity(ship)` in src/sim: the online rooms' places (11 with all online, 7 at the ray's opening), plus 3 for a built hydroponics bay and 2 for a built air scrubber (built: commissioned). It's judged once, from the rooms and bays as the turn starts, and caps who can be awake after wakes and births; a module or room repair finishing this turn awaits commissioning in the next watch and adds its places from the next turn once commissioned, and a power switch doesn't matter, as for the years' burn, which also ignores switches. Unlike the burn it counts only online rooms: an offline room still pays its standing charge (# Fuel). Watch air and power don't read it. The places line names offline rooms that would add places ("rooms 7 · hydroponics and medbay offline").
- **Wakes.** `wakeSleepers(ship, wake)` moves the chosen sleepers into the crew as the turn starts, in bank order whatever order they were chosen in, each with a fresh crew id from `nextCrewNumber`. They are earthborn and unintegrated (# Integration). They count for teaching and build capacity, unless a schism keeps them apart, and age and roll their death like everyone else. A pod, once emptied, stays empty. The screen previews the same call, so its crew list, curriculum, teaching sources and refit pace show the woken; the pace assumes no schism, and the Integration section names the work a schism would hold back.
- **Births.** After the deaths births refill the crew from the turn's one source. Each embryo birth thaws one embryo; natural births thaw none but need two survivors. Births stop at the first of: the refill target, life support capacity and, for embryo births, an empty bank; with nobody left alive, none. `birthStop` says which: too few parents for natural births is the reason ahead of the target or capacity, since none were possible. Embryo births can't be chosen with an empty bank (`birthSourceRefusal`). The turn that reaches the star has no births, so its embryos stay banked for the score.
- **Failing pods.** The ray damages three pods (`Sleeper.pod`). In every turn, the approach included, each pod that isn't sound (damaged, or repaired and awaiting its splice) and still holds its sleeper fails with a 1 in 2 chance (`failingPods(ship, seed)` in src/generation/pods.ts, one salted stream per pod, so one pod's answer never moves another's roll); a pod that isn't sound whose alarm ran out in the watch before (`alarmRanOut`, docs/adr/0016) fails without its roll, and the settled bank comes back with every flag cleared. `TurnChoices.pods` gives each failing pod one answer, read from the record's own enumerable keys (what JSON carries; a hidden or inherited key is no answer): `"wake"` (it joins the wakes and goes through `wakeSleepers`, so it needs a place like any wake), `"repair"` (`podRepairCost`: 300 fuel, nothing for a pod already repaired and awaiting its splice, paid as the turn starts before the expedition, the burn and the years; the pod then awaits an engineer's splice in the next watch, and is sound for good once spliced; on the approach no watch follows and its sleeper reaches the star in it, docs/adr/0014) or `"let-go"` (the sleeper leaves the bank and never scores). `passGeneration` refuses an unanswered failing pod, an answer for one that isn't failing, a failing pod's sleeper among the elective wakes, or repairs the fuel can't pay (`podChoicesRefusal`). It applies the answers first (`settlePods`) and reports each failing pod (`TurnOutcome.pods`) (docs/adr/0011-failing-pods-force-a-choice.md).
- **The gene pool.** `ship.genePool`, 0 to 100 from 60 (src/sim/gene-pool.ts), moves only in a generation turn: +4 for each embryo birth, −4 for each natural birth, clamped (`genePoolAfter`, src/generation/gene-pool.ts). Below 40 (narrow) each natural birth has a 1 in 2 chance to die in childhood, below 20 (failing) 3 in 4 (`childhoodDeathOdds`), judged from the pool as the turn starts; embryo births are always healthy. Every birth, a child who dies young included, takes a crew id, moves the pool and counts toward the refill target; the children who die are `diedYoung`, untrained and not crew. The childhood rolls use their own stream, after every birth's name, age and id, so an embryo-only turn draws exactly what it did before natural births existed. A watch carries the pool unchanged; waking a sleeper doesn't move it (docs/adr/0007).
- **The screen.** The Cryo bank section lists the sleepers to wake, the places taken and where they come from, and a "Refill the crew to" stepper that starts at `defaultCrewTarget` each turn. While life support is full every unchecked Wake box is disabled and points to the reason; a checked one stays enabled so the wake can be undone (`wakeBox`). The stepper shows except on the last turn (`birthControl`), where it gives way to a note that no children are born on the approach; its note says which targets bring no births from the chosen source (`stepperNote`). Under it a Births radio picks the source, each option saying what a birth costs, does to the pool and risks this turn (`birthSourceLines`): Thaw embryos is disabled, with its reason, when the bank is empty; Natural births never is, and with fewer than two awake (staged wakes counted) says no one is born. The radios are disabled on the approach. With no apprentices coming (the last turn, a target of 0 or 1, which anyone who survives already meets, natural births at a target of 2 or with fewer than two awake) the curriculum gives way to the reason (`noApprenticesReason`) and the turn passes an even one; the lede asks only for the decisions left (`turnLede`). The Gene pool section beside it shows the meter with its 40 mark, the value and tier, what this turn's choice does to it, and the standing rule (`genePoolLines`). A failing pod's row swaps its Wake box for its own three radios (Wake them now, Repair the pod · 300 fuel or · already paid (`repairLabel`), Let them go), none checked, and Pass waits for each answer. A refused answer is disabled with its reason under it (`podAnswerRefusals`): a wake when no place is left after the other wakes, a repair when the other repairs, the chosen target and the burn leave less than its cost (300, or nothing for a pod whose repair is already paid, which fuel never refuses). Between a repair and the target or the burn, whichever came first holds: a later repair names what took the fuel, a later target or burn is refused at its own threshold on the fuel the repairs leave; between the target and the burn P4's fall-back to coast stands. A pod answer, a target or a burn applies as it is chosen, so whatever it leaves no fuel for is disabled before the next activation, even one in the same task. A pod that holds says its condition and odds ("pod damaged" or "repair paid, awaits its splice"), and the section note says a repaired pod is sound once spliced in the next watch, or on the approach that no watch follows and its sleeper reaches the star in it (`damagedPodsNote`). The Fuel, Burn and Expedition sections read the ship after the repairs. On the approach, a forced wake's Integration line weighs the pod, not the cargo. The outcome's Failing pods section says what became of each failing pod, a repeat failure as its splice missed last watch (`podReportLines`), and its Repaired pods section names each pod whose splice the last watch missed (`missedPodLines`, from the incoming ship); and its Woken section says what became of each woken sleeper; a line says how many were born, how many embryos they thawed or how many joined the crew, and why births stopped; and the gene pool lines name any child who died young and how the pool moved (`genePoolReportLines`).

## Refits

The crew's work: a refit builds one module (`MODULES` in src/sim) into an empty bay, a room repair brings an offline room back online (`REPAIR`: 20 feedstock and 0.5 work, half a module's), and the drive's repair brings the drive back (`DRIVE_REPAIR`, priced the same; # The drive). The player plans at most one new job a turn (`RefitPlan` is `{ bayId, module }`, `{ roomId }` or `{ system: "drive" }`); `passGeneration` charges its feedstock once, as the turn passes, and the crew build it over the years. A finished job awaits commissioning: an engineer commissions it in the next watch, and it works from then (docs/adr/0014). The screen's section is headed Work.

- **Pace.** `buildCapacity(crew)`: 0.5 work (half a module) a turn per engineering journeyman and 0.25 per other engineer (any engineering level below 0.5), counted from the crew at the turn's start, so crew who die in the skip still count and the apprentices born in it build from the next turn. With nobody who knows engineering, refits stall. Rates are quarters, so progress is exact and reaches 1 exactly.
- **Queue.** Several jobs can be under way. The turn's capacity goes to the job with the least work left first (ties: rooms in deck order, then the drive, then bays in bay order), each up to its `work` (1 for a module, 0.5 for a repair); then the bay, room or drive awaits commissioning. With modules alone that is nearest done first. A job can wait a turn behind another (`gained` 0 while `capacity` > 0). A repair under way leaves the room `repairing`: still unpowered in the next watch and giving no places until done.
- **One of each.** A module built, awaiting commissioning or under way can't be planned again; a plan must name an empty bay and the feedstock must cover the cost (exactly enough is fine). A repair needs an offline room (not one already repairing or awaiting commissioning) and 20 feedstock, whatever the bays hold. A job awaiting commissioning takes no crew work. `refitRefusal`, `moduleRefusal`, `repairRefusal` and `driveRepairRefusal` give the reason; `passGeneration` throws it. The Work section's `moduleJobRefusal` puts "every bay is in use" ahead of a feedstock shortfall for a module not yet placed, since more feedstock wouldn't make room for it. The Work section's systems note (`describeSystems`) says what navigation and the drive need, and names the jobs whose commissioning the last watch missed (`missedWork`, from the incoming ship); the outcome's Work section repeats them.
- **Effects.** A school or archive vault counts only if it was built (commissioned) when the turn started (one finishing this turn works from the turn after its commissioning). The school raises the learning of apprentices taught from a manual alone from 0.3× to 0.7×. The archive vault keeps one more record: `min(held, ceil(held / 2) + 1)`. Neither needs fuel.
- **Try refits without an expedition.** A run starts with the ray's 40 salvaged feedstock and only expeditions bring more. Under `pnpm dev`, open the app with `?feedstock=<n>` (a whole number in digits, such as `http://localhost:5173/?seed=424&feedstock=200`) and every run starts with that much, Restart included; anything else keeps the salvage. The dev server reads it whatever its `NODE_ENV`; any build ignores it, whatever its mode or `NODE_ENV` (`parseFeedstock` in src/app/flow.ts, `devFeedstock` in src/app/app.tsx).

## Expeditions

A turn may offer targets for the next watch (src/sim/README.md # Expeditions plays it out).

- **Offers.** `expeditionOffers(seed)`: none a quarter of the time, one half the time, two distinct a quarter, from a stream salted off the turn seed, so choosing one changes no death, birth or lesson.
- **Choice.** At most one, or none. `expeditionRefusal` gives null, "the ship is turning to brake" (on the turn that reaches the star, before any other check), "not in range this turn" or "needs 500 fuel"; exactly `EXPEDITION_FUEL_COST` is enough and leaves none for the years (# Fuel). `passGeneration` throws the refusal, burns the fuel once and sets `ship.expedition`, so the next watch is an expedition watch. The last turn of the voyage offers none: the ship is turning to brake.
- **A record brought home.** When the last watch's EVA crew carried a derelict probe's record aboard (`ship.recoveredRecord`), `recoverRecord(ship, archive, seed)` picks one of the records the ship has lost (never a corrupted one), from its own salted stream, and puts it back in archive order. The screen and `passGeneration` both reach it through `turnStart`, once, so the keep count, the list, a forced keep, teaching and `forgotten` all include it; the outcome names it in `recovered`. Kept, a recovered manual teaches again; dropped, it is forgotten again.

## Corrupted records

The ray corrupts three records (`ship.corrupted`, src/sim/README.md # The ray). They wait outside the held archive: no keep place, no decay, no teaching, no score, and a probe never finds one (docs/adr/0008-corrupted-records-wait-outside-the-archive.md).

- **Restore.** A turn that starts with the archive room online may restore one (`TurnChoices.restore`), but nothing changes that turn: `ship.restoring` becomes `{ record, spliced: false }`, and a historian splices it in the next watch (docs/adr/0014). `restoreRefusal(ship, record)`, on the ship after `turnStart`, gives null, "the archive room is offline", "… is still being repaired", "… awaits commissioning", "the <record> awaits its splice" (one at a time), "no watch follows to splice it" (the approach) or "<record> isn't corrupted"; `passGeneration` throws it. A restore whose splice the last watch missed carries on, from no work, in the next watch.
- **Held from the turn after.** `turnStart(ship, archive, seed)` returns `{ archive, recovered, restored, ship }`: the probe's record first (from the incoming ship, so a record awaiting its splice is never found), then the record spliced last watch, both in archive order, and the ship with it out of `corrupted` and its restore done. The screen and `passGeneration` make the same call once, so a spliced record counts toward that turn's keep count and can be kept or dropped; a restored manual teaches that turn if kept. Dropped, it is forgotten like any other record, and a probe may find a copy later. `outcome.restored` names it; `outcome.ship.corrupted` is the rest.
- **The screen.** The Archive section lists the corrupted records under the keep list, with a restore choice that's disabled, with the reason, until the archive room works; choosing one leaves the keep list as it is. A record spliced last watch is in the keep list, marked "spliced last watch". The note under the choices (`restoreNote`) says what a restore does, or why none can be chosen: a restore whose splice the last watch missed, or the approach. Choosing one with nobody aboard who knows history warns so. The outcome says which record joined, spliced last watch, and which awaits its splice (`waitingSplice`), and "Restored by a woken sleeper" names a skill a living woken journeyman holds (`skillReturn`, matched against `outcome.woken`), "Teachable again from a restored manual" one a kept restored manual brought back, both when both hold, and "Teachable again by a journeyman trained this turn" one whose only teacher is an apprentice trained by a sleeper who has since died. Its Earth culture line (`cultureLine`) tells a held, a still-corrupted (restorable) and a lost Earth culture apart. On the last turn (`restoreNote`, `cultureLine` with `isLastTurn`) nothing is called restorable later: the note says no watch follows to splice a restored record, and the outcome says only that Earth's songs are still corrupted.
- **At the star.** The epilogue names every record still corrupted, in every ending; a corrupted Earth culture reads as corrupted, not lost.

## The drive

The ray damages navigation and the drive. Blind, the ship coasts 0.4 ly a turn and nothing shows the distance. A turn that restores the nav record changes nothing yet: once a historian splices it in the next watch, navigation works and the distance shows, and the turn after can plan the drive's repair. Once that repair is done and an engineer commissions the drive in the watch after, the next turn can cruise or push (docs/adr/0010-the-approach-always-coasts.md, docs/adr/0014):

```ts
import { BURNS, travel } from "../sim";
import { burnRefusal, driveRepairRefusal, restoreRefusal } from "../generation";

// 1. Navigation: restored through the archive, like a corrupted record, once the archive room
// works; restoreRefusal's reasons are # Corrupted records' or "navigation isn't damaged". It
// works once a historian splices it in the next watch; `started` is turnStart's ship.
const restore = restoreRefusal(started, "navigation") === null ? "navigation" : null;

// 2. The drive: a Work job once navigation works (a restore awaiting its splice doesn't count).
driveRepairRefusal(ship); // null, "needs navigation", "already under way", "the drive awaits commissioning",
//                       // "the drive works", "needs 20 feedstock"

// 3. A burn, once an engineer has commissioned the repaired drive; on the fuel the pod repairs
// leave (`settled`, # The cryo bank).
burnRefusal(settled, "push", expedition); // null, "the ship is turning to brake", "the drive is still being repaired",
//                                      // "the drive awaits commissioning", "the drive is damaged",
//                                      // "needs 900 fuel" (after the expedition)
travel(ship, "push"); // 10, or less near the star; the approach covers what is left
```

- **Navigation.** `TurnChoices.restore` takes `"navigation"` as well as a corrupted record (`Restore`); it shares the archive's one restore at a time. Its splice makes navigation work at once in the watch and ends the restore, so it never joins the held archive and the keep count doesn't change.
- **The drive's repair.** `{ system: "drive" }` in the queue (# Refits): 20 feedstock, 0.5 work, `repairing` with its progress across turns. Repaired in a turn, it awaits commissioning in the next watch, and can burn from the turn after.
- **Burns.** `TurnChoices.burn` is `"coast"` (the default), `"cruise"` or `"push"` (`BURNS`). A paid burn needs a working drive, a turn that isn't the approach, and its full price in the fuel the expedition leaves. `outcome.burn`, `outcome.travelled` and `outcome.driveFuel` report it.
- **The screen.** The lede gives the distance and the turns left at the chosen burn, or "Navigation is down: the distance to the star is unknown." while blind; blind on the approach it reads "The star fills the forward view: this turn brakes for it." The Archive's restore list offers "Navigation record" while navigation is damaged. Work offers "Repair the drive" with its live refusal. The Drive section (`BurnPanel`, not on the approach) offers coast, cruise and push with each one's travel, fuel and ETA, marks a paid burn that reaches the star no sooner than coasting, and while the drive doesn't work says why the ship coasts. A target that leaves too little fuel for the drafted burn drops it to coast (`burnWithExpedition`). The outcome reports the burn (`BurnReport`).
- **The preview.** `src/generation/preview.html` takes `?archive`, `?navigation` and `?drive` to stage those as working on its first turn, each with what it needs in a run (`?navigation` brings the archive room online too, `?drive` both), and `?fuel=<n>` to lower the fuel.

## Fuel

Every turn burns the years' fuel, and a turn with an expedition burns that first, then the drive's burn; pod repairs come before all of them (# The cryo bank); nothing refuels (docs/adr/0004). The example is a turn with no pod repair. With one, forecast and check affordability on the settled ship (`settlePods(ship, seed, pods, wake).ship`) wherever it calls `fuelAfterTurn`, `expeditionRefusal` or `burnRefusal`, but still pass the incoming ship, with `pods`, to `passGeneration`, which settles them itself:

```ts
import { expeditionRefusal, fuelAfterTurn, passGeneration, yearsBurn } from "../generation";

// A ship with a built hydroponics bay.
yearsBurn(ship.bays); // 560: 40 × (11 room draw + 3 hydroponics bay)

// Only with no target, or one expeditionRefusal accepts (at least 500 fuel):
// fuelAfterTurn doesn't check, and passGeneration throws the refusal. The same goes for a
// burn: pass one burnRefusal accepts with that target.
if (expeditionRefusal(ship, seed, "comet") === null) {
  fuelAfterTurn(ship, "comet"); // fuel 6000: 4940; fuel 700: 0 (the years take the 200 left)
}
fuelAfterTurn(ship, null); // fuel 6000: 5440

const outcome = passGeneration(ship, archive, choices, seed);
outcome.ship.resources.fuel ===
  fuelAfterTurn(ship, choices.expedition ?? null, choices.burn ?? "coast"); // the same rule
outcome.yearsBurned; // what the years actually burned: 560, or 200 in the 700 case
fuelAfterTurn(ship, null, "push"); // fuel 6000 and a working drive: 4540, the push's 900 before the years
```

- **Expedition.** A chosen target burns `EXPEDITION_FUEL_COST` (500) first.
- **The drive.** Then a cruise burns 300 and a push 900, at full price; `burnRefusal` refuses one the fuel left can't pay for (# The drive).
- **The years' burn.** Then the twenty years burn `YEARS_FUEL_PER_DRAW` (40) per unit of draw: the rooms' 11 (440, offline rooms included: the reactor's standing load, docs/adr/0004) and each built module that draws power (hydroponics bay 3 → 120, air scrubber 2 → 80), whatever its switch says and whether or not the fuel lasts. A module finished this turn counts from the turn after its commissioning; a refit under way or awaiting commissioning, a school and an archive vault burn nothing. With less fuel than the burn, the years burn what is left and the ship leaves the turn dry: a next watch starts with nothing powered, and after the last turn the deceleration check sees 0. Fuel only: the years add no food or air. `passGeneration` applies the same rule as `fuelAfterTurn` and reports the years' part as `yearsBurned`.
- **The screen.** The Fuel section shows the fuel now against the braking reserve, the years' burn by part, what is left after the turn with the chosen target and burn (a live region, which also warns when nothing will be powered in the next watch) and what the turns after need at least for standing power, projected from where this turn's burn leaves the ship as if it coasts after (unknown while navigation is down), ending with the landing thresholds; on the last turn, the deceleration check and the thresholds instead. Each target says what it leaves after the years, and that nothing will be powered in the next watch when that is 0; each drawing module's refit option says its years' burn, and a hydroponics bay's or air scrubber's the life support places it adds, both once built and commissioned (`refitNote`). The outcome reports the fuel burned and the balance against the reserve.
- **The last turn.** The turn that reaches the star (`reachesStar`: 0.4 ly or less to go) offers no target (`expeditionRefusal` refuses any), warns that a record not kept can't be found again, drops the refit options' fuel and life support note (no turn follows) and its button reads "Brake for the star": the app runs `decelerationCheck` on the outcome and shows the epilogue.

## Integration

Every person carries `origin` (`"shipborn"`: the crew the ship sets out with and everyone born aboard; `"earthborn"`: woken from the cryo bank) and `integrated`, false for an earthborn from waking until a turn takes them in, then true for good (docs/adr/0009). Shipborn are always integrated.

```ts
import { creditedSkills, integrationFor, wakeSleepers } from "../generation";

// Pure: the screen previews the same call passGeneration makes on the same crew.
const integration = integrationFor(wakeSleepers(ship, wake).crew);
// { integrators: Person[], places, integrating: Person[], unintegrated: Person[],
//   hours, schismOdds }
const atTheStar = creditedSkills(ship.crew); // the skills the colony score credits
```

- **Places.** Each integrated doctrine journeyman (level ≥ 0.5) as the turn starts takes in `INTEGRATION_PLACES` (2): the earthborn waiting longest first, then this turn's wakes in bank order. A doctrine journeyman taken in this turn takes others in from the next, if still alive. An earthborn taken in who dies in the turn is in both `integration.integrated` and `died`.
- **Hours.** Each earthborn left over takes `INTEGRATION_HOURS` (3) of the curriculum's 10, up to all 10. That share of the children who survive childhood grows up untrained, by largest remainder over 10 (an exact half decided by one main-stream draw); the rest are apportioned by the curriculum as usual, and the untrained places are shuffled in among them. With nobody born, or no hour on a skill anyone can teach, the hours cost nothing (`untrained` 0).
- **Schism.** With anyone left over, one roll a turn from its own stream (salted off the turn seed), at `schismOdds`: 1 in 4 each, up to 3 in 4. On a schism the left over teach no one and do no work that turn: teaching sources and build capacity are taken from the crew without them, so a paid refit, room repair or drive repair only they could build waits. A turn with no one left over draws exactly what it did before integration existed.
- **At the star.** The colony score credits a skill only when a living integrated journeyman holds it (`creditedSkills`, which src/app/colony-score.ts reads); unintegrated earthborn count as crew, and the epilogue names a skill only they held.
- **The screen.** The Integration section, a row under the four columns, states the rule and the places before any wake (free places counted on the incoming crew), lists every earthborn awake with their status (integrated, integrating this turn, stays unintegrated; staged ones marked waking), the hours, their apprentice share (all of them during a schism that would leave no teacher for any chosen skill) and the schism odds, and on the approach what each staged wake is worth at the star (`integrationLines`). The curriculum notes the hours and, while a schism is possible, how many journeymen of each skill would still teach and what a schism would do to the chosen skills (`schismTeachingLines`): one left untaught sends any training left after integration to the skills still taught, or with none left no one trains; one that could only be taught from its manual trains any apprentices below journeyman without a school, and often short of it with one. The outcome names who took whom in, the schism or quiet turn and the apprentices the hours left untrained, or that nobody could teach the chosen skills so the hours took nothing (`integrationReportLines`).

## The turn, in order

1. A record the last watch's EVA crew brought home is put back in the archive, then a record a historian spliced in the last watch joins it (`turnStart`, # Corrupted records). A navigation record spliced in the last watch already made navigation work there, so the distance shows and the drive's repair can be planned. A restore chosen now waits for its splice in the next watch and changes nothing this turn. The player keeps `keepCount(held, ship.bays)` records, counted from that held list (half of those held, rounded up: 6 → 3 → 2 → 1 → 1; with an archive vault, one more up to all of them), spreads `CURRICULUM_POINTS` (10) hours across the skills, may plan one job (a refit, a room repair or the drive's repair) and may choose one offered target and a burn.
2. The failing pods are answered: repairs are paid in fuel, sleepers let go leave the bank (# The cryo bank). The chosen sleepers and the pods answered with a wake join the crew. Life support capacity is read from the rooms and bays as the turn starts.
3. Integration, on the crew with the woken: who is taken in, who is left over, their hours, and the schism roll (# Integration).
4. Judged at the turn's start, with the woken, and without the left over on a schism: who can teach (journeymen, level ≥ 0.5, alive now, and the kept manuals; a skill with neither is lost, or on a schism may only be out of reach this turn, when its only teachers are the left over), the build capacity (which builds the drive's repair too), and whether a school or vault is built.
5. Fuel: after the pod repairs, a chosen target's 500, then the burn's price, then the years' burn, from the bays as the turn started (# Fuel); the burn moves the ship (# The drive). A repaired drive can cruise or push only once commissioned in a watch, and never on the approach. The planned job's feedstock is charged and its bay or room starts at 0; the capacity builds the jobs under way, and one that finishes awaits commissioning in the next watch (# Refits).
6. Deaths, by the age each person would reach at the turn's end (`deathOdds`: under 50 5%, 50s 15%, 60s 30%, 70s 60%, 80+ 90%).
7. Births, if anyone survived and the turn doesn't reach the star, from the chosen source: embryo births thaw one embryo each; natural births need two survivors and thaw none. They refill the crew up to the refill target or life support capacity, and embryo births also stop at the bank's last embryo, whichever comes first. Newborns take ids from `nextCrewNumber` (after the woken) and are 16–20 at the turn's end. Below a gene pool of 40, as the turn started, each natural birth then rolls for childhood death; the gene pool moves by every birth (# The cryo bank).
8. The newborns who survive childhood are the apprentices. Integration's hours come off the top (# Integration); the rest are split across teachable skills by the curriculum (whole people, largest remainder, seeded ties). Taught by journeymen they reach 0.5–0.9; from a manual alone, 0.3× that (0.7× with a school). With no hour on a teachable skill they stay untrained.
9. Survivors are 20 years older, and those taken in leave integrated. Every door opens and every room's and module's power is switched on; resources carry over unchanged but for the feedstock a job spent and the fuel the pod repairs, the expedition, the drive's burn and the years burned, so with no fuel left nothing is actually powered.

`preview.html` is a dev-only page (`pnpm dev`, then `/src/generation/preview.html?seed=1`) that plays real watches headlessly to End watch and runs a turn between them (the first turn can be staged with `pool`, `embryos`, `awake`, `sleepers`, `earthborn` (the last n awake as earthborn not yet integrated), `fuel` and `approach`, among others; see preview.tsx; seed 14's first turn has three failing pods and a target), until a turn reaches the star, then names the deceleration check's result (the landing grade, or an overshoot). Each tick it dispatches a drone to an open breach and seals the breach's room once nobody alive is inside, or 15 s after it opened (as `respondToBreach` does; a breach that runs out leaves its room offline for the turn's repair), sends free members who can work an open incident in a breathable room that nobody is on yet, and closes a shorted room's doors once nobody alive is inside (as the flow tests' `respondToIncidents` does) and ends the watch once End watch allows, so a watch with an incident plays until it closes; a watch that fails meanwhile shows the failure screen. An offered target can be chosen there and its fuel is charged, but the preview ends that expedition watch as soon as End watch allows with nobody launched, so the EVA itself needs the main app. It sends nobody to a live step either (docs/adr/0014): every commission and splice is missed, so a job it finishes and a restore stay waiting for the rest of the preview run, a repaired pod waits until its sleeper leaves the bank (woken, or let go when it fails again), and a repaired archive room never comes online there. Play those in the main app, with `?feedstock=` for the jobs. The build ignores it.
