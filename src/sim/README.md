# src/sim

The pure-TypeScript simulation core: no DOM imports. `pnpm build` typechecks it with `tsconfig.sim.json`, which has no DOM lib, so browser globals fail the build. The check stops working if a sim dependency's type declarations pull in the DOM lib, and it doesn't catch imports from pixi.js or `src/app`: keep those out by hand. Owned by skeleton slice 2.
