# First Morning

A melancholy hard-SF colony-ship game set in the Long Patience universe. You are the
steward AI of _First Morning_, an early generation ship, keeping its crew alive through
real-time watches and guiding each new generation across the ~20-year turns between them.

Work in progress: the playable skeleton is being built.

Play it at https://theo-matzavinos.github.io/first-morning/ (deployed from `main`).

## Develop

Tested with Node 26 and pnpm 12.

```sh
pnpm install
pnpm dev     # local dev server
pnpm test    # Vitest
pnpm build   # typecheck (app and the DOM-free sim core) and production build
```

Play a run: once a watch's breach is sealed or patched, End watch begins a generation turn, and twenty years later, unless that was the sixth turn, the next watch starts on the same ship. A turn may offer an expedition: choose a target and the next watch is an expedition watch, where you pick up to three crew, launch them out through the airlock, send a drone to cover them and recall them before their suit air runs out; what they carry back (feedstock, water ice, sometimes a lost archive record) reaches the next turn. A run is a voyage of six watches and six turns. Fuel runs everything: rooms and modules burn it during a watch and over each turn's twenty years, and an expedition burns 500 to meet its target. After the sixth turn no watch follows: the ship turns to brake at the star, and with at least the braking reserve (5000) it arrives, otherwise the star goes by, and the epilogue tells which, with New run to begin again. A watch fails, and the run ends early, when the air reserve runs out or no one is left alive; Restart begins a new run. `?seed=<integer>` replays a run's start.

`GLOSSARY.md` holds the game's domain terms.
