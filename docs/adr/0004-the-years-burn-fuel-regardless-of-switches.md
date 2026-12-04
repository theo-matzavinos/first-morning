# The years burn fuel for rooms and built modules, regardless of switches

Since W2 a module counts as built for the years' burn only once commissioned in a watch ([ADR 0014](0014-live-steps-commission-the-turns-work.md)): one awaiting commissioning draws nothing.

Each generation turn burns fuel for its twenty years: 40 per unit of power draw of the deck's rooms (11, so 440) and of every built module that draws power (hydroponics bay 3, air scrubber 2), clamped at 0 (`yearsBurn` and `fuelAfterTurn` in src/generation/fuel.ts). Without it, fuel would barely constrain the voyage: in the balance prototype (3 600 scripted voyages), a watch burned 29 to 261 fuel, so six watches use at most about a sixth of the 10 000 tank; only many expeditions could bring it near the reserve, and drawing modules would cost nothing between watches. The burn counts what is built, not how the switches stand at the end of the watch, and it charges fuel only: the years don't also run twenty years of scrubbing and growing.

Rooms the ray left offline still count (P3). The years burn the rooms' 11 units of draw, 440, whatever their condition, as the reactor's standing load. A watch still saves an offline room's draw, since it is unpowered there. Burning nothing for offline rooms (240 at the opening) would pay the player for leaving rooms broken. With the ray's salvage, 50 of 200 moderate voyages landed clean instead of 6 under the same repairs, which moves the grade tiers docs/adr/0005 tuned (P3 prototype-1, `ray` vs `years-burn-440`).

## Considered options

- **Burn by the switches as the watch ended**: a module switched off when End watch is pressed burns nothing over the years. It gives switches a lasting use, but it makes the cheapest play to switch everything off before ending each watch, a chore with no decision in it, and the generation turn already switches every module back on.
- **Simulate the years' module effects**: the scrubber refills air and the hydroponics bay grows food over the years, at the same fuel. More consistent with the watch, but it adds resource rules to the turn that no slice needs. Food and air effects stay in the watch, where the player sees them and can switch them.

## Consequences

- Building a hydroponics bay or air scrubber costs fuel every later turn (120 or 80), which is the voyage's main trade-off with expeditions (500 each). The refit panel and the turn's Fuel section show these numbers.
- With less fuel than the burn, the years take what is left and the ship leaves the turn dry: a following watch starts with nothing powered, and after the last turn the deceleration check sees 0. Running dry never stops a valid turn from passing.
- The breach-watch parity fixture is unaffected: the burn happens only in the turn.
- The Fuel section keeps "rooms 440" while rooms are offline. Repairing one changes nothing in the years' burn.
- Burning by switch state or by room condition, or giving the years module effects, would mean revisiting this decision.
