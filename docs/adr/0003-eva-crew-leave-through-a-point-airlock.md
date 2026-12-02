# EVA crew leave the room network through a point airlock

An expedition watch sends up to three crew outside the hull to a target beyond the deck's east end. They walk to `AIRLOCK`, a point on the corridor's east wall (24, 5), over the same routine routes as anyone aboard, and there they leave the room network. Outside, only the EVA rules move them (`runEva`): they cross to the target, work, are struck by hazards and run down their suit air. No room rule applies to them: no needs, no meals, no doors, no breathing of room air, no fleeing. Coming back, they rejoin the network at the airlock, standing in the corridor. The airlock is not a room or a door: it holds no air, can't be closed, can't be breached and has no power switch.

## Considered options

- **A walkable airlock room**: a small room off the corridor with an inner and an outer door, cycled with air. Closer to a real ship, and it would let the player trap or vent crew in the lock, but it widens `RoomId` and `DoorId`, every room-keyed piece of state, the routes, air flow and the HUD's door and power buttons, for a cycle no planned slice uses. Breach-watch parity would also have to absorb the new room.

## Consequences

- `DECK`, `RoomId` and `DoorId` keep their seven rooms and seven doors; breach watches route and breathe exactly as before.
- A member outside keeps `roomId: "corridor"`, the last room they stood in; their `x` and `y` run from the airlock to their spot at the target as they cross, so the renderer interpolates them like anyone else. Anything that reads crew room by room must skip members outside (`isOutside`).
- A member who dies outside stays where they fell, with their EVA state; their haul is lost.
- The deck draws the airlock only in an expedition watch, as a door-width gap in the corridor's east wall, so a breach watch's frame is unchanged.
- An airlock that can be closed, cycled or breached would mean revisiting this decision.
