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
- Commands: `toggleDoor`, `toggleRoomPower`, `dispatchDrone`. A command that can't apply returns the same object.
- `breachStatus` is `pending`, `venting`, `sealed` (every door of the room closed) or `patched` (a drone repaired it). `canEndWatch` is true once it is sealed or patched and the run hasn't failed.
- `watch.failure` is `air-out` (the air reserve is empty) or `crew-dead`; a failed watch no longer changes.
- `DECK` holds the fixed layout in deck tile coordinates: room rectangles and door points.
- A `Ship` carries living crew (stable `crew-<n>` ids from `nextCrewNumber`), resources, room power, door settings and a sealed but unpatched breach into the next watch.
