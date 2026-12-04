# Player commands apply at once, between ticks

The watch simulation advances in fixed ticks, but a player's command (toggle a door, toggle a room's or a module's power, dispatch a drone) takes effect the moment it is issued through `issue(watch, command)`, without time passing and also while the watch is paused. `step(watch)` only advances time. Queuing commands until the next tick would make clicks while paused look ignored until the player unpauses; applying them at once gives immediate feedback and lets the player pause to plan during a crisis. (Two quick clicks on a door, a room's power or a module's power never collapse: those commands are toggles, applied in order to the latest state. A second dispatch while a drone is already out is refused and returns the same watch.)

## Consequences

End watch reads the latest snapshot, so commands issued since the last tick count:

- Sealing while paused and ending at once hands off the ship even if the air reserve would have run out on the next tick; the next watch then fails early, unless a running air scrubber (ADR 0002) refills the reserve faster than it drains (see the update below).
- Crew still alive in the sealed room at that moment are handed off alive, where one more tick could have killed them.
- A drone that was dispatched but hasn't finished is not a patch, so ending before its patch tick carries the sealed breach into the next watch.

Replays record commands with the tick they were issued at.

## Update (2026-12-02): the generation turn sits between watches

In the game, a watch the player ends with End watch now goes to a generation turn (a watch that fails goes to "the ship went quiet" instead). The turn repairs a breach `endWatch` carried (a repair during the turn, not a drone's patch), opens every door and switches every room's and module's power on, but leaves resources as they were, except the feedstock a refit spends and the 500 fuel a chosen expedition target burns (`EXPEDITION_FUEL_COST`; exactly 500 is allowed and leaves none); with no fuel, the switches are on and still nothing is powered. So, for a watch ended with End watch:

- Ending while paused with a reserve the next tick would have emptied hands that reserve to the turn as is. If crew survive the turn, the next watch starts with full room air and its first tick draws only the reserve's leak (0.02). Without a running air scrubber it fails on its first tick only when the reserve is at most that (0.01, say); a little more (0.03) survives the first tick and runs down later. A running scrubber (ADR 0002: built, switched on, and the reactor has fuel) refills 0.03 a tick before the leak, so any positive reserve survives the first tick. After that, with full rooms and fuel, one scrubber raises the reserve 0.01 a tick (two, 0.04) until another draw or the 1 200 cap binds; once the fuel runs out the scrubber stops and the reserve drains again. A reserve of 0 still fails as the watch starts.
- Crew alive at End watch are handed to the turn alive; whether they reach the next watch is down to the turn's deaths by age. If none survive, the next watch starts failed (crew dead).
- An unfinished drone's sealed breach is still carried out of the watch by `endWatch`, but the turn repairs it, so in the game's flow it no longer starts the next watch. A caller of the sim API that starts the next watch straight from `endWatch`'s ship still gets it.

## Update (2026-12-02): the turn also burns the years' fuel

The six-turn voyage (slice D5) adds the years' burn: besides an expedition's 500, each generation turn burns 40 fuel per unit of draw of the rooms and the built drawing modules, clamped at 0 (docs/adr/0004). So resources no longer pass through a turn unchanged but for feedstock and an expedition: fuel always falls by the years' burn, or to 0. The rules above still hold for every turn but the last: the next watch only starts with less fuel, and with none nothing is powered. The last turn (`VOYAGE_TURNS`) hands its ship to the deceleration check and the epilogue instead of a watch.

## Update (2026-12-02): expedition commands follow the same rule

Expedition watches (slice D4) add `launchEva {crewIds}`, `coverTeam` and `recall`. Each applies at once, also while paused, and one that can't apply returns the same watch: a second launch or recall is refused, and two quick taps on Cover send one drone, because the second sees the cover slot taken. Launched crew still walk to the airlock on the next ticks, and a recall turns the team back from where the latest snapshot has them.

End watch also needs nobody alive outside, so it reads the latest snapshot here too: crew still walking to the airlock are aboard and end the watch with everyone else, and a recall issued while paused doesn't unlock End watch until nobody alive is outside, which takes ticks: the team lands, or a member whose suit air runs out on the way back dies outside and stops counting. A cover drone still flying when End watch is pressed is dropped with the watch; drones start docked every watch.

## Update (2026-12-03): the last turn is the one that reaches the star

The open voyage (progression slice P1) drops the fixed six turns. The ship carries a distance to the star (`Ship.distance`, 4.0 light-years on a fresh ship); a watch hands it on unchanged, both ways, and each generation turn covers 0.4 of it. "The last turn" above is now the turn whose twenty years cover what is left (`reachesStar`), whatever its number: it hands its ship to the deceleration check and the epilogue instead of a watch, ten turns into a voyage coasted all the way. The fuel it leaves grades the landing (docs/adr/0005).

## Update (2026-12-05): sealing no longer ends a watch

Since W3 (docs/adr/0015) the breach is an incident that only a drone's patch clears, so End watch waits for the patch or for its clock to run out, not for a seal, and no breach crosses End watch: `Ship.breachedRoom` is gone. The handoff cases above about sealing and ending at once, and about a sealed breach carried into the next watch, no longer arise; a breach that runs out leaves its room offline for the turn instead.
