// The watch simulation: pure TypeScript, no DOM, seeded and deterministic.

export { BAY_IDS, BAYS, eachBay, type Bay, type BayId, type BayLayout } from "./bays";
export { breachStatus, isBreachResolved, type BreachStatus } from "./breach";
export { issue, type Command } from "./commands";
export { DECK, doorsOf, type DoorId, type DoorLayout, type RoomId, type RoomLayout } from "./deck";
export {
  canDispatchDrone,
  DRONE_PHASE_TICKS,
  type Drone,
  type DroneId,
  type DronePhase,
} from "./drones";
export {
  canSwitchModule,
  isModulePowered,
  MODULE_KINDS,
  MODULES,
  type ModuleKind,
  type ModuleSpec,
} from "./modules";
export { isRoomPowered, powerDraw } from "./power";
export {
  createShip,
  SKILLS,
  type CrewId,
  type Person,
  type Resources,
  type Ship,
  type Skill,
  type SkillKind,
} from "./ship";
export { step, TICKS_PER_SECOND } from "./step";
export {
  canEndWatch,
  endWatch,
  startWatch,
  type Activity,
  type Breach,
  type CrewMember,
  type Failure,
  type Watch,
} from "./watch";
