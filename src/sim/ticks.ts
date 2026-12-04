// The sim's clock rate, in its own file so a module that builds constants from
// it at load time (a task kind's work and clock) doesn't depend on step.ts,
// which imports every pass, those kinds included.
export const TICKS_PER_SECOND = 10;
