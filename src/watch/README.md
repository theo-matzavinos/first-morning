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
      number={session.number} // the watch's place in the voyage, from 1; read once, at mount
      onEnd={(next) => showGenerationTurn(next)} // End watch pressed; next = endWatch(latest snapshot)
      onFail={(failure) => showShipWentQuiet(failure)} // the watch failed
    />
  )}
</Show>;
```

- `ship`, `seed` and `number` are read once, at mount: a new watch needs a new view. With a keyed `Show`, swap the session object. The callbacks are read when they are called.
- `onEnd` and `onFail` each fire at most once, on a microtask after the view has stopped: its controls are disabled, the sidebar shows the end, and the deck (once it is up) shows the last snapshot. They never fire after the view is unmounted, so a callback may unmount it at once. `onFail` also fires for a ship that starts failed (no crew, no air reserve), without waiting for the renderer.
- The view renders its own `Stage`, so each watch has its own Pixi application.

## Play

- The deck: click a door to open or close it, a room (its floor or the walls that show of it; where a nearer room's back wall covers the floor behind, the nearer room) to switch its power, the breach marker to dispatch a drone, and in an expedition watch the target to send a drone to cover the EVA team. A door takes clicks wherever it is drawn, and a short reach (0.15 tiles) beyond it over the floor in front of and behind it, so a thin door stays easy to hit; any wall that shows, beside a doorway or in front of a door, goes to the room. Only the primary mouse button acts.
- A room the ray left offline, or one being repaired, is drawn darker than a switched-off room, with warm diagonal stripes (a bay's refit hatch is grey and thinner). Its floor and walls take clicks but the sim refuses them, and the cursor stays the default over them. Its sidebar power button stays focusable (`aria-disabled`, no `aria-pressed`) and says why: "Offline · repair in a generation turn" or "Repairing · half done".
- The bays along the south wall: an empty bay is dim floor, a bay being built is hatched with the module and its progress, and a built module is a low box set back from the wall behind it. Clicking a module that draws power (hydroponics bay, air scrubber) switches it; it is dimmed while unpowered (switched off, or the reactor is out of fuel). A school or archive vault takes the click and does nothing, and empty or refitting bays take none.
- The cryo vault south of the bays, joined to them by two struts: one pod per starting sleeper, pod n lit while `sleeper-n` is still banked and dark once woken, a pod the ray damaged in amber glass with a crack, the embryo store, and a label with the bank's counts. It is drawn once from the watch's bank (which a watch never changes), is part of the fitted scene in every watch and takes no clicks; the sidebar's Cryo line ("Cryo 4 sleepers · 40 embryos · pods 2 and 5 damaged", under Crew; `formatDamagedPods`) says the same for screen readers.
- The sidebar: Pause, 1x/2x/4x and End watch (enabled once the breach is sealed or patched, or in an expedition watch once nobody alive is outside); the Ship section has a button for every door, every room's power, each switchable module's power (`aria-pressed` is the switch; "On · no fuel" when it is on but the reactor is dry) and Dispatch drone, so the whole watch can be played from the keyboard. The Bays list shows what each bay holds.
- An expedition watch opens the corridor's east wall at the airlock and frames the target beyond it (the camera is unchanged; the scene fits a wider picture). The target shows once it is in range. Crew sent on EVA wear a suit colour, with a tether from the airlock while outside; a cover drone flies from the airlock to a fixed post above the work spots and back, and a ring marks every hazard hit. A breach watch draws exactly as before.
- In an expedition watch the sidebar shows the target and the haul aboard instead of the breach, then the EVA team and the crew list straight under End watch, ahead of the Ship section, so they show without scrolling: a Pick toggle on each crew row (up to three), Launch EVA, then a line per member who went (phase, suit air, what they carry, hits) with Recall team and Cover the team. The suit clock rounds down, so a working member whose clock reads the crossing time (0:15) or more still has the air to get back (from partway out it takes less). A breach watch keeps the Ship, Bays, Crew order. Launch, Recall and Cover leave focus on the EVA team heading. The live region holds one line: before launch, that the target is in range; during the sortie, the newest hit with the running hit count (so a repeated phrase still changes) and anyone lost, followed, whenever someone is crossing out or working and a drone can go (also after a hit frees the slot), by the cue that the team can be covered; once nobody is out, the sortie's end, which keeps each loss's name and names a hit that arrived in the same batch as the end and was never shown (one that killed the last one out, or struck their cover); the HUD keeps the hit count it had shown before the end for this. Haul aboard adds the record once a probe's record has landed. Hits that land between two reads collapse into the newest.
- The sidebar's first line is "Watch 3 · 3.2 ly to the star, 8 turns coasting · 00:42 · Seed 123" (the distance and the generation turns of coasting it takes, the next one included; `voyageLine`), or "Watch 1 · distance unknown · …" while navigation is damaged (docs/adr/0010-the-approach-always-coasts.md). Under the resources a bar shows fuel on the scale of a fresh ship's 10 000 tank, with a mark at the braking reserve, filled in the alert colour once fuel is below it; it is decorative (`aria-hidden`), and the line under it says the same in words: "Braking reserve 800 · 2310 to spare", "· reserve met" or "· 300 short" (`reserveLine`, from the raw comparison, so a sliver either side reads "under 1").
- The view's heading takes focus on mount, so focus doesn't drop when the screen before it (the ray's opening, a generation turn) unmounts with its focused button.
- The sidebar shows the seed this watch started from. The app (`src/app/flow.ts`) derives it from the run seed, so it isn't a `?seed=` value: `?seed=<integer>` seeds the whole run, and the quiet screen shows that run seed. What happens after a watch's start depends on the commands issued.

## Files

- `watch-view.tsx`: owns the watch snapshots, the tick loop and the callbacks.
- `tick-clock.ts`: the fixed tick, separate from frames (`dueTicks`, `runTicks`).
- `deck-scene.ts`: the Pixi scene; draws snapshots and reports clicks as commands.
- `projection.ts`: the fixed camera, top-down with a 3/4 tilt and a mild perspective. `project(x, y, z)` maps a deck point (tiles, `z` up from the floor) to scene units and `projectBox` gives a box's visible faces and outline; everything drawn on the deck, and every hit area, goes through it.
- `hud.tsx`: the sidebar.
- `eva-panel.tsx`: the sidebar's expedition section and its announcements.
