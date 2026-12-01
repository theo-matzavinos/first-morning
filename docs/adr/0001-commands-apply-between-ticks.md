# Player commands apply at once, between ticks

The watch simulation advances in fixed ticks, but a player's command (toggle a door, toggle a room's power, dispatch a drone) takes effect the moment it is issued through `issue(watch, command)`, without time passing and also while the watch is paused. `step(watch)` only advances time. Queuing commands until the next tick would make clicks while paused look ignored until the player unpauses; applying them at once gives immediate feedback and lets the player pause to plan during a crisis. (Two quick clicks on a door or a room's power never collapse: those commands are toggles, applied in order to the latest state. A second dispatch while a drone is already out is refused and returns the same watch.)

## Consequences

End watch reads the latest snapshot, so commands issued since the last tick count:

- Sealing while paused and ending at once hands off the ship even if the air reserve would have run out on the next tick; the next watch then fails early.
- Crew still alive in the sealed room at that moment are handed off alive, where one more tick could have killed them.
- A drone that was dispatched but hasn't finished is not a patch, so ending before its patch tick carries the sealed breach into the next watch.

Replays record commands with the tick they were issued at.
