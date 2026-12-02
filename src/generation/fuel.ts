import {
  BAY_IDS,
  DECK,
  EXPEDITION_FUEL_COST,
  MODULES,
  type ModuleKind,
  type Ship,
  type TargetKind,
} from "../sim";

// The fuel a generation turn burns. The expedition chosen is charged first,
// against the incoming fuel (expeditionRefusal refuses less than its cost),
// then the years' burn takes what it needs from what is left: the twenty years
// keep every room and every built module that draws power running, whatever
// their switches said at the end of the watch (the turn switches them all back
// on). Fuel only: the years add no food or air (docs/adr/0004).

// Fuel per unit of power draw over one generation turn. A first guess, to tune
// by play (D5 balance: prototype-1).
export const YEARS_FUEL_PER_DRAW = 40;

// What every room draws, all of them powered through the years.
const ROOM_DRAW = roomDraw();

// The years' burn by part, for the turn screen.
export type YearsBurnParts = {
  rooms: number;
  // A built hydroponics bay or air scrubber, in bay order. A module refitting
  // or finishing this turn isn't built yet, so it adds from the next turn.
  modules: { module: ModuleKind; fuel: number }[];
  total: number;
};

// What the twenty years need, judged from the bays as the turn starts:
// 40 × (the rooms' 11 draw + the draw of every built hydroponics bay or air
// scrubber).
export function yearsBurn(bays: Ship["bays"]): number {
  return yearsBurnParts(bays).total;
}

export function yearsBurnParts(bays: Ship["bays"]): YearsBurnParts {
  const rooms = YEARS_FUEL_PER_DRAW * ROOM_DRAW;
  const modules: YearsBurnParts["modules"] = [];
  let total = rooms;

  for (const bayId of BAY_IDS) {
    const bay = bays[bayId];

    if (bay.status !== "built") {
      continue;
    }

    const fuel = moduleYearsBurn(bay.module);

    if (fuel > 0) {
      modules.push({ module: bay.module, fuel });
      total += fuel;
    }
  }

  return { rooms, modules, total };
}

// What a module adds to every turn's years' burn once it is built.
// A school or archive vault draws nothing, so it adds 0.
export function moduleYearsBurn(module: ModuleKind): number {
  return YEARS_FUEL_PER_DRAW * MODULES[module].powerDraw;
}

export type TurnFuel = {
  // Burned to meet the chosen target: EXPEDITION_FUEL_COST, or 0 for none.
  expedition: number;
  // What the years actually burned: yearsBurn, or less when the tank ran dry
  // first.
  years: number;
  // The fuel the ship holds after the turn, never below 0.
  after: number;
};

// The fuel the ship holds after the turn: max(0, fuel − the expedition's 500
// − yearsBurn). Call it with no target or one expeditionRefusal accepts: it
// doesn't check that the expedition is affordable.
export function fuelAfterTurn(ship: Ship, expedition: TargetKind | null): number {
  return turnFuel(ship, expedition).after;
}

// The turn's fuel ledger, the one rule passGeneration and the turn screen both
// read (fuelAfterTurn is its `after`). Same precondition: a refused target
// gives a ledger that spends more than the ship holds.
export function turnFuel(ship: Ship, expedition: TargetKind | null): TurnFuel {
  let fuel = ship.resources.fuel;
  let expeditionFuel = 0;

  if (expedition !== null) {
    expeditionFuel = EXPEDITION_FUEL_COST;
    fuel = Math.max(0, fuel - expeditionFuel);
  }

  const years = Math.min(fuel, yearsBurn(ship.bays));

  return { expedition: expeditionFuel, years, after: fuel - years };
}

function roomDraw(): number {
  let draw = 0;

  for (const room of Object.values(DECK.rooms)) {
    draw += room.powerDraw;
  }

  return draw;
}
