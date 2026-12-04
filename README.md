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

Play a run: every run opens after the ray, a cosmic-ray strike that left five of the crew awake, hydroponics, the medbay and the archive offline (dark, unpowered and giving no life support places until repaired), three of the six archive records corrupted, the drive and navigation damaged, and 40 feedstock salvaged. A generation turn can start one job: a module refit, a room repair or the drive's repair (each repair 20 feedstock and half a module's work, built by the engineers). Once the archive room works, a turn can restore one corrupted record, or the navigation record. Until navigation is back the ship flies blind: the sidebar and the turn screen say the distance is unknown. Restoring it shows the distance at once and lets that turn plan the drive's repair; from the turn after the drive is repaired, each turn before the approach picks a burn: coast (0.4 ly, no extra fuel), cruise (0.6 ly for 300 fuel) or push (1.0 ly for 900). Once a watch's breach is sealed or patched and no incident in the sidebar's task panel is still expected or open (a sickness, which a medic can treat; a quarrel among unintegrated earthborn, which an integrated doctrine journeyman can settle; each closes when its work is done or its clock runs out), End watch begins a generation turn, and twenty years later, unless that turn reached the star, the next watch starts on the same ship. A turn may offer an expedition: choose a target and the next watch is an expedition watch, where you pick up to three crew, launch them out through the airlock, send a drone to cover them and recall them before their suit air runs out; what they carry back (feedstock, water ice, sometimes a lost archive record) reaches the next turn. The ship carries a cryo bank, drawn as the cryo vault south of the bays: five sleepers, earthborn journeymen of one skill each, and 40 embryos. A turn can wake sleepers into the crew, and its births refill the crew up to the size you set for it. A woken sleeper is earthborn: each integrated doctrine journeyman takes two of them into the ship's doctrine a turn, and those left over cost that turn's apprentices 3 of the curriculum's 10 hours each and risk a schism, a turn in which they teach and build nothing; at the star a skill counts for the colony only in integrated hands; life support (the rooms, plus a built hydroponics bay or air scrubber) caps how many are awake. Each turn's births either thaw one embryo each or are natural births among the crew, which need two adults and thaw none but narrow the gene pool, a meter on the turn screen: embryo births widen it, and below 40 each natural birth may die in childhood. Whatever is still frozen at the star counts toward the colony, and on the turn that reaches the star no one is born. A run is a voyage of 4.0 light-years: coasting, each turn's twenty years cover 0.4 of it, so a ship that never burns reaches the star after ten watches and ten turns; pushing from turn 3 arrives on turn 6. The turn that reaches the star always coasts. Once navigation works, the sidebar and the turn screen say how far is left. Fuel runs everything: rooms and modules burn it during a watch and over each turn's twenty years, an expedition burns 500 to meet its target, and a cruise or push burns its price, which the fuel left after the expedition must cover in full. After the turn that reaches the star no watch follows: the ship turns to brake, and the fuel it still holds grades the landing (clean from 4100, rough from 2600, hard from the braking reserve, 800); with less it overshoots and the star goes by. The epilogue tells which, and after a landing with someone awake to land it scores the colony (the awake crew, skills kept by living integrated journeymen, archive records and the cryo bank's sleepers and embryos, times the landing grade), with New run to begin again. A watch fails, and the run ends early, when the air reserve runs out or no one awake is left alive (sleepers in the cryo bank don't count); Restart begins a new run. `?seed=<integer>` replays a run's start.

`GLOSSARY.md` holds the game's domain terms.
