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

- The deck: click a door to open or close it, a room to switch its power, the breach marker to dispatch a drone. Only the primary mouse button acts.
- The sidebar: Pause, 1x/2x/4x and End watch (enabled once the breach is sealed or patched); the Ship section has a button for every door, every room's power and Dispatch drone, so the whole watch can be played from the keyboard.
- `?seed=<integer>` replays a watch's start; the sidebar shows the seed in use. What happens after that depends on the commands issued.

## Files

- `watch-view.tsx`: owns the watch snapshots, the tick loop and the callbacks.
- `tick-clock.ts`: the fixed tick, separate from frames (`dueTicks`, `runTicks`).
- `deck-scene.ts`: the Pixi scene; draws snapshots and reports clicks as commands.
- `hud.tsx`: the sidebar.
