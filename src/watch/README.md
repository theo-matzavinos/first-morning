# src/watch

The watch view: the deck drawn with PixiJS, a Solid sidebar, and input mapped to sim commands. Owned by skeleton slice 3.

## Use

```tsx
import { WatchView } from "../watch/watch-view";

<Show when={session()} keyed>
  {(session) => (
    <WatchView
      ship={session.ship} // read once, at mount
      seed={session.seed} // read once, at mount
      onEnd={(next) => showGenerationTurn(next)} // End watch pressed; next = endWatch(latest snapshot)
      onFail={(failure) => showShipWentQuiet(failure)} // the watch failed
    />
  )}
</Show>;
```

- `ship` and `seed` are read once, at mount: a new watch needs a new view. With a keyed `Show`, swap the session object. The callbacks are read when they are called.
- `onEnd` and `onFail` each fire at most once, on a microtask after the view has stopped: its controls are disabled, the sidebar shows the end, and the deck (once it is up) shows the last snapshot. They never fire after the view is unmounted, so a callback may unmount it at once. `onFail` also fires for a ship that starts failed (no crew, no air reserve), without waiting for the renderer.
- The view renders its own `Stage`, so each watch has its own Pixi application.

## Play

- The deck: click a door to open or close it, a room (its floor or the walls that show of it; where a nearer room's back wall covers the floor behind, the nearer room) to switch its power, the breach marker to dispatch a drone. A door takes clicks wherever it is drawn, and a short reach (0.15 tiles) beyond it over the floor in front of and behind it, so a thin door stays easy to hit; any wall that shows, beside a doorway or in front of a door, goes to the room. Only the primary mouse button acts.
- The bays along the south wall: an empty bay is dim floor, a bay being built is hatched with the module and its progress, and a built module is a low box set back from the wall behind it. Clicking a module that draws power (hydroponics bay, air scrubber) switches it; it is dimmed while unpowered (switched off, or the reactor is out of fuel). A school or archive vault takes the click and does nothing, and empty or refitting bays take none.
- The sidebar: Pause, 1x/2x/4x and End watch (enabled once the breach is sealed or patched); the Ship section has a button for every door, every room's power, each switchable module's power (`aria-pressed` is the switch; "On · no fuel" when it is on but the reactor is dry) and Dispatch drone, so the whole watch can be played from the keyboard. The Bays list shows what each bay holds.
- The sidebar shows the seed this watch started from. The app (`src/app/flow.ts`) derives it from the run seed, so it isn't a `?seed=` value: `?seed=<integer>` seeds the whole run, and the quiet screen shows that run seed. What happens after a watch's start depends on the commands issued.

## Files

- `watch-view.tsx`: owns the watch snapshots, the tick loop and the callbacks.
- `tick-clock.ts`: the fixed tick, separate from frames (`dueTicks`, `runTicks`).
- `deck-scene.ts`: the Pixi scene; draws snapshots and reports clicks as commands.
- `projection.ts`: the fixed camera, top-down with a 3/4 tilt and a mild perspective. `project(x, y, z)` maps a deck point (tiles, `z` up from the floor) to scene units and `projectBox` gives a box's visible faces and outline; everything drawn on the deck, and every hit area, goes through it.
- `hud.tsx`: the sidebar.
