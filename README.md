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

Play a run: once a watch's breach is sealed or patched, End watch begins a generation turn, and twenty years later the next watch starts on the same ship. A watch fails, and the run ends, when the air reserve runs out or no one is left alive; Restart begins a new run. `?seed=<integer>` replays a run's start.

`GLOSSARY.md` holds the game's domain terms.
