# The fuel left at the star grades the landing

The voyage ends at the star with the deceleration check on the ship the last generation turn returns (`decelerationCheck` in src/sim/voyage.ts). It grades the landing by the fuel the ship still holds, at full precision: 4 100 or more is a clean landing (×1), 2 600 or more a rough one (×0.75), the braking reserve of 800 or more a hard one (×0.5), and less overshoots and ends the run. The multiplier scales the colony score the epilogue shows (src/app/colony-score.ts: 10 a person, 30 a skill at least one living journeyman holds (an integrated one since [ADR 0009](0009-integration-gates-the-colonys-skills.md)), counted once per skill, 60 an archive record, the total rounded once after the multiplier), so the same crew, skills and archive score less when the ship brings less fuel across a threshold; fuel within a tier leaves the score as it is. Before this the check was binary at a 5 000 reserve over six turns.

The numbers are tuned for a ten-turn coast (4.0 light-years at 0.4 a turn) with the 10 000 tank and the years' burn (docs/adr/0004), on 1 200 scripted voyages through the real watch and turn code: careful play lands clean in all but one, moderate play lands rough in all but three and never overshoots, greedy play (an expedition at every chance and every drawing module) overshoots 86% of the time promptly and 91% lingering 30 seconds a watch. They are a first guess, to tune by play.

## Considered options

- **Keep a binary check, at a lower reserve**: arrived or overshot, with no grade. Simple, but every landing gets the same multiplier, so fuel above the reserve is worth nothing and spending it has no cost until the cliff. The goal asked for less braking fuel to cost score before it ends the run.
- **A continuous multiplier**: score × (fuel − reserve) / (some full margin), capped at 1, perhaps with named bands on top. Every unit of fuel counts, but the player can't read where a turn's choice leaves them without arithmetic. Three tiers give names and score breakpoints that read together, and thresholds the turn screen can list.
- **Keep the 5 000 reserve and raise the tank**: over ten turns the rooms alone burn 4 400, so at 5 000 every measured voyage overshot, careful ones included. A bigger tank would also make expeditions affordable that are refused today and move every distribution, so it needs its own sweep.

## Consequences

- The Fuel section of every generation turn lists the three thresholds; the expedition offer warns below 800, not 5 000; the HUD's reserve line reads against 800.
- An overshoot, and an arrival with no one aboard, found no colony and show no score.
- The tiers depend on the voyage's length and on what fuel buys. The burn choice (slice P4) changes both and must recheck them; the cryo bank (slice P2) adds score terms without changing the grading.
