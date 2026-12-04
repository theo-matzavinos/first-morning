import type { ModuleKind } from "./modules";

// The deck's three bays: empty frames along its south wall where one module
// each can be built. Their geometry is fixed data, like DECK; what each bay
// holds is Ship state, written by the generation turn, except that crew
// commission a built module in a watch (docs/adr/0014). A module is a sealed
// fitting: crew never enter a bay and it holds no air (docs/adr/0002).

export const BAY_IDS = Object.freeze(["bay-1", "bay-2", "bay-3"] as const);

export type BayId = (typeof BAY_IDS)[number];

export type BayLayout = {
  readonly id: BayId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type Bay =
  | { status: "empty" }
  // Planned in a generation turn and built over the following years; progress
  // runs from 0 to 1.
  | { status: "refitting"; module: ModuleKind; progress: number }
  // Built over the years, but off until crew commission it in a watch
  // (docs/adr/0014): no power, no switch, no effect.
  | { status: "awaiting-commission"; module: ModuleKind }
  | { status: "built"; module: ModuleKind };

//  x: 0       8       16      24
//  y6 +-------+-------+-------+
//     |reactor | medbay | archive|
//  y10+-------+-------+-------+
//     | bay-1  | bay-2  | bay-3  |
//  y14+-------+-------+-------+
const LAYOUTS: Record<BayId, BayLayout> = {
  "bay-1": { id: "bay-1", x: 0, y: 10, width: 8, height: 4 },
  "bay-2": { id: "bay-2", x: 8, y: 10, width: 8, height: 4 },
  "bay-3": { id: "bay-3", x: 16, y: 10, width: 8, height: 4 },
};

for (const layout of Object.values(LAYOUTS)) {
  Object.freeze(layout);
}

export const BAYS: Readonly<Record<BayId, BayLayout>> = Object.freeze(LAYOUTS);

export function eachBay<T>(value: (bayId: BayId) => T): Record<BayId, T> {
  return {
    "bay-1": value("bay-1"),
    "bay-2": value("bay-2"),
    "bay-3": value("bay-3"),
  };
}
