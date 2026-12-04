import { AIR_RESERVE_CAPACITY } from "./air";
import type { ArchiveRecordId, Restoring } from "./archive-records";
import { eachBay, type Bay, type BayId } from "./bays";
import { createCryoBank, type CryoBank } from "./cryo";
import { eachDoor, eachRoom, type DoorId, type RoomId } from "./deck";
import type { TargetKind } from "./expedition";
import { GENE_POOL_START } from "./gene-pool";
import { nextFloat, nextInt, pick, toSeed, type RngSource } from "./rng";
import { onlineRooms, type RoomCondition, type SystemCondition, type SystemId } from "./rooms";
import { VOYAGE_DISTANCE } from "./voyage";

// The design doc's curriculum subjects; slice 4 teaches the same list.
// Frozen like every value the sim both exports and reads.
export const SKILLS = Object.freeze([
  "engineering",
  "medicine",
  "agriculture",
  "history",
  "doctrine",
] as const);

export type SkillKind = (typeof SKILLS)[number];

export type Skill = { kind: SkillKind; level: number };

// The least skill level of a journeyman.
export const JOURNEYMAN = 0.5;

export type CrewId = `crew-${number}`;

// Shipborn: born aboard, or one of the crew the ship sets out with; they hold
// the ship's doctrine. Earthborn: woken from the cryo bank (src/generation/
// integration.ts).
export type Origin = "shipborn" | "earthborn";

export type Person = {
  id: CrewId;
  name: string;
  age: number;
  // null: no trade yet, such as a child.
  skill: Skill | null;
  origin: Origin;
  // Taken into the ship's doctrine. Shipborn always are; an earthborn is false
  // from waking until a generation turn integrates them, then true for good.
  integrated: boolean;
};

export type Resources = {
  fuel: number;
  food: number;
  water: number;
  airReserve: number;
  // Raw mass to build with: brought in by expeditions, spent on refits.
  feedstock: number;
};

// What survives between watches.
export type Ship = {
  // Living people only.
  crew: Person[];
  // The frozen cargo (cryo.ts): createShip and a generation turn write it; a
  // watch only splices a repaired pod sound (docs/adr/0014).
  cryo: CryoBank;
  // How varied the crew's lineage is, 0 to 100 (gene-pool.ts): only createShip
  // and a generation turn's births write it.
  genePool: number;
  // What the ray broke (rooms.ts, ray.ts). Rooms are repaired in a generation
  // turn; a watch only commissions a repaired one (docs/adr/0014).
  roomCondition: Record<RoomId, RoomCondition>;
  // What the ray left of the drive and navigation (rooms.ts): the ray and a
  // generation turn write them; a watch only commissions the drive and
  // splices navigation back.
  systems: Record<SystemId, SystemCondition>;
  // Archive records the ray corrupted, in archive order: never held, so they
  // don't decay, teach or score until a generation turn admits one a watch
  // spliced.
  corrupted: ArchiveRecordId[];
  // The restore a generation turn chose, until the turn after its splice
  // admits it (a record) or the splice itself brings navigation back.
  restoring: Restoring | null;
  // The next person gets `crew-${nextCrewNumber}`; ids are never reused.
  nextCrewNumber: number;
  resources: Resources;
  roomPower: Record<RoomId, boolean>;
  doorOpen: Record<DoorId, boolean>;
  // A breach that was sealed but never patched.
  breachedRoom: RoomId | null;
  // What each bay holds; the generation turn writes refits, a watch only
  // commissions a built one (docs/adr/0014).
  bays: Record<BayId, Bay>;
  // Each bay's power switch, like roomPower. It matters only for a built module
  // that draws power (canSwitchModule).
  modulePower: Record<BayId, boolean>;
  // The target the ship matched course with in a generation turn: the next
  // watch is an expedition watch. Never set together with breachedRoom.
  expedition: TargetKind | null;
  // A lost archive record EVA crew brought home from a derelict probe; the next
  // generation turn puts it back in the archive.
  recoveredRecord: boolean;
  // How far the star still is, in tenths of a light-year (voyage.ts). Only a
  // generation turn covers distance; a watch carries it unchanged.
  distance: number;
};

const STARTING_CREW = 10;

const NAMES = [
  "Ama",
  "Tobias",
  "Ines",
  "Kenji",
  "Mara",
  "Oluwaseun",
  "Petra",
  "Ravi",
  "Sofia",
  "Yusuf",
  "Elin",
  "Dario",
  "Hana",
  "Lior",
  "Noor",
  "Mateo",
  "Zofia",
  "Kofi",
  "Leila",
  "Arjun",
  "Wren",
  "Ilse",
  "Tomas",
  "Mei",
];

export function createShip(seed: number): Ship {
  const source: RngSource = { rng: toSeed(seed) };
  const unusedNames = [...NAMES];
  const crew: Person[] = [];

  for (let number = 1; number <= STARTING_CREW; number += 1) {
    const name = pick(source, unusedNames);

    unusedNames.splice(unusedNames.indexOf(name), 1);

    crew.push({
      id: `crew-${number}`,
      name,
      age: nextInt(source, 18, 60),
      skill: { kind: pick(source, SKILLS), level: 0.3 + nextFloat(source) * 0.6 },
      origin: "shipborn",
      integrated: true,
    });
  }

  // After the crew, so their draws don't depend on the bank.
  const cryo = createCryoBank(source, unusedNames);

  return {
    crew,
    cryo,
    genePool: GENE_POOL_START,
    roomCondition: onlineRooms(),
    systems: { drive: { status: "working" }, navigation: { status: "working" } },
    corrupted: [],
    restoring: null,
    nextCrewNumber: STARTING_CREW + 1,
    resources: {
      fuel: 10_000,
      food: 500,
      water: 1_000,
      airReserve: AIR_RESERVE_CAPACITY,
      feedstock: 0,
    },
    roomPower: eachRoom(() => true),
    doorOpen: eachDoor(() => true),
    breachedRoom: null,
    bays: eachBay(() => ({ status: "empty" })),
    modulePower: eachBay(() => true),
    expedition: null,
    recoveredRecord: false,
    distance: VOYAGE_DISTANCE,
  };
}
