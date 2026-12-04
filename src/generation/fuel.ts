import {
  BAY_IDS,
  BURNS,
  DECK,
  EXPEDITION_FUEL_COST,
  isWorking,
  MODULES,
  reachesStar,
  type Burn,
  type ModuleKind,
  type Ship,
  type TargetKind,
} from "../sim";

// The fuel a generation turn burns. The expedition chosen is charged first,
// against the incoming fuel (expeditionRefusal refuses less than its cost),
// then the drive's burn at its full price (burnRefusal refuses a burn the fuel
// left can't pay for; docs/adr/0010), then the years' burn takes what it needs
// from what is left: the twenty years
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
  // A built hydroponics bay or air scrubber, in bay order. A module refitting,
  // finishing this turn or awaiting commissioning isn't built: it adds from
  // the turn after an engineer commissions it in a watch (docs/adr/0014).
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
  // Burned by the drive for the chosen burn: its price, 0 for coast.
  drive: number;
  // What the years actually burned: yearsBurn, or less when the tank ran dry
  // first.
  years: number;
  // The fuel the ship holds after the turn, never below 0.
  after: number;
};

// The fuel the ship holds after the turn: max(0, fuel − the expedition's 500
// − the burn's price − yearsBurn). Call it with no target or one
// expeditionRefusal accepts, and a burn burnRefusal accepts with it: it
// doesn't check that either is affordable.
export function fuelAfterTurn(
  ship: Ship,
  expedition: TargetKind | null,
  burn: Burn = "coast",
): number {
  return turnFuel(ship, expedition, burn).after;
}

// The turn's fuel ledger, the one rule passGeneration and the turn screen both
// read (fuelAfterTurn is its `after`). Same precondition: a refused target or
// burn gives a ledger that spends more than the ship holds.
export function turnFuel(
  ship: Ship,
  expedition: TargetKind | null,
  burn: Burn = "coast",
): TurnFuel {
  let fuel = ship.resources.fuel;
  let expeditionFuel = 0;

  if (expedition !== null) {
    expeditionFuel = EXPEDITION_FUEL_COST;
    fuel = Math.max(0, fuel - expeditionFuel);
  }

  const drive = BURNS[burn].fuel;

  fuel = Math.max(0, fuel - drive);

  const years = Math.min(fuel, yearsBurn(ship.bays));

  return { expedition: expeditionFuel, drive, years, after: fuel - years };
}

// Why this burn can't be this turn's, with this target, or null. Coasting
// never costs anything, so it is always possible. Cruise and push need the
// drive working as the turn starts (a drive repaired in a turn works once an
// engineer commissions it in the next watch), a turn that isn't the approach (the approach always coasts) and
// their full price in the fuel the expedition leaves (docs/adr/0010).
export function burnRefusal(ship: Ship, burn: Burn, expedition: TargetKind | null): string | null {
  if (burn === "coast") {
    return null;
  }

  if (reachesStar(ship)) {
    return "the ship is turning to brake";
  }

  const drive = ship.systems.drive;

  if (drive.status === "repairing") {
    return "the drive is still being repaired";
  }

  if (drive.status === "awaiting-commission") {
    return "the drive awaits commissioning";
  }

  if (!isWorking(drive)) {
    return "the drive is damaged";
  }

  let available = ship.resources.fuel;

  if (expedition !== null) {
    available -= EXPEDITION_FUEL_COST;
  }

  const price = BURNS[burn].fuel;

  if (available < price) {
    return `needs ${price} fuel`;
  }

  return null;
}

function roomDraw(): number {
  let draw = 0;

  for (const room of Object.values(DECK.rooms)) {
    draw += room.powerDraw;
  }

  return draw;
}
