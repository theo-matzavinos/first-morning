# Modules are sealed fittings, outside the room network

A module is a room in the ship's fiction (the glossary calls it "a buildable room fitted into a bay"), but in the watch simulation it is a sealed fitting: it has no door, holds no air, can't be breached, and crew never walk into it. It acts only through power and the ship's resources: while the reactor has fuel, a built hydroponics bay turns water into food and a built air scrubber refills the air reserve, and both burn fuel for their draw. Making modules walkable rooms would widen every room-keyed piece of watch state (`RoomId`, crew positions, room air, doors, routes) that the renderer and HUD read, for behavior no planned slice needs: refits build modules in the turn, and expeditions leave through the hull.

## Considered options

- **Walkable modules**: a hatch door per bay, air that life support fills, a breach target, crew who flee into or work in a module. A fuller ship, but several times the change, and crew would stand in bays the renderer doesn't draw yet.

## Consequences

- `DECK`, `RoomId` and `DoorId` keep the seven rooms and seven doors; bays live in `BAYS` beside them, and what each holds lives in `Ship.bays`.
- Bays stay outside the room and door network: at the same door and air conditions, routes are the same whatever the bays hold. Modules can still change how a watch goes through resources: a scrubber can keep a breached deck breathing longer, and module draw can empty the fuel sooner, which unpowers rooms that crew and life support check. A scrubber also refills before the reserve's leak, which moves ADR 0001's first-tick `air-out` threshold.
- Modules have no power switch of their own (2026-12-02): a built module that draws power runs whenever there is fuel. A switch comes with the UI that offers it.
- Crew working in a module, or a breach in a bay, would mean revisiting this decision.
