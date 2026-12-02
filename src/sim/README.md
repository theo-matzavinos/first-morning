# src/sim

The pure-TypeScript watch simulation: no DOM imports, seeded and deterministic. `pnpm build` typechecks it with `tsconfig.sim.json`, which has no DOM lib, so browser globals fail the build. That check doesn't catch imports from pixi.js, Solid or `src/app`; `purity.test.ts` does, along with `Math.random` and clock reads. Owned by skeleton slice 2.

## Use

```ts
import {
  canEndWatch,
  createShip,
  endWatch,
  issue,
  startWatch,
  step,
  TICKS_PER_SECOND,
} from "../sim";

const ship = createShip(seed); // 10 crew, full tanks, every door open, every room powered
let watch = startWatch(ship, seed); // one breach at a seeded room and time (30–90 s in)

watch = issue(watch, { type: "toggleDoor", doorId: "galley-hydroponics" }); // a click: applies now, also while paused
watch = step(watch); // one tick; TICKS_PER_SECOND ticks per sim-second

if (canEndWatch(watch)) {
  const next = endWatch(watch); // the Ship for the generation turn
}
```

- `issue` and `step` never change the `Watch` passed in. They return a new one, or the same object when nothing changes (a command that can't apply, a failed watch), so a view can keep the previous snapshot to interpolate.
- Commands: `toggleDoor`, `toggleRoomPower`, `toggleModulePower`, `dispatchDrone`. A command that can't apply returns the same object.
- `breachStatus` is `pending`, `venting`, `sealed` (every door of the room closed) or `patched` (a drone repaired it). `canEndWatch` is true once it is sealed or patched and the run hasn't failed.
- `watch.failure` is `air-out` (the air reserve is empty) or `crew-dead`; a failed watch no longer changes.
- `DECK` holds the fixed layout in deck tile coordinates: room rectangles and door points.
- A `Ship` carries living crew (stable `crew-<n>` ids from `nextCrewNumber`), resources, room power, door settings, a sealed but unpatched breach, its bays and their power switches into the next watch.
- Resources are fuel, food, water, the air reserve and feedstock. Feedstock starts at 0; nothing in the watch changes it (expeditions bring it in, refits spend it).

## Bays and modules

```ts
import { BAY_IDS, BAYS, canSwitchModule, isModulePowered, MODULE_KINDS, MODULES, type Ship } from "../sim";

ship.bays["bay-1"]; // { status: "empty" } | { status: "refitting", module, progress } | { status: "built", module }
BAYS["bay-1"]; // { id, x, y, width, height }: frozen geometry in deck tiles, a row along the deck's south wall
MODULES["air-scrubber"]; // { feedstockCost: 40, powerDraw: 2 }
canSwitchModule(watch, "bay-1"); // built, and of a kind that draws power
watch = issue(watch, { type: "toggleModulePower", bayId: "bay-1" }); // its switch, like a room's
isModulePowered(watch, "bay-1"); // switchable, switched on, and the reactor has fuel
```

- `createShip` gives three empty bays. The generation turn owns `Ship.bays`: `passGeneration` plans refits, advances their progress from 0 to 1 and finishes them (src/generation/README.md). A watch copies it as `watch.bays`, never changes it, and `endWatch` hands it back.
- Modules are sealed fittings, not rooms in the watch (docs/adr/0002): no door, no air, no breach, and crew never enter a bay. `DECK`, `RoomId` and `DoorId` are unchanged.
- While it is switched on and the reactor has fuel, a built hydroponics bay turns up to 0.05 water a second (what the hydroponics room leaves) into as much food and a built air scrubber refills the air reserve 0.3 a second, up to its 1 200 capacity, before the reserve's leak. Both burn fuel for their draw, which `powerDraw` includes. The school and archive vault draw nothing and do nothing in the watch; their effects belong to the generation turn. Empty and refitting bays do nothing.
- A built hydroponics bay or air scrubber has a power switch, held like a room's: `ship.modulePower` starts on, `startWatch` copies it to `watch.modulePower`, `toggleModulePower` flips it at once (also while paused or out of fuel), `endWatch` hands back the latest, and the generation turn switches every module back on. An empty or refitting bay, a school and an archive vault have no switch: the command returns the same watch. The reactor room's power button still switches only the reactor room.
- The hydroponics room and the modules are chosen before the tick's fuel burn, so they still work on the tick the fuel runs out; life support stops on that tick.
- Bays stay outside the room and door network, so the sim gives the same routes at the same door and air conditions. A watch with built modules matches one with empty bays in everything but resources, bays and switch positions while none of the resources the existing rules check runs short in either: fuel (room power), the air reserve (life support top-ups, the leak and `air-out`) and food and water (meals). Past that, the modules act through resources: a scrubber can keep a breached deck breathing longer or keep the reserve above zero, and module draw can empty the fuel sooner, which unpowers rooms that crew and life support check.
