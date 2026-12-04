// The watch simulation: pure TypeScript, no DOM, seeded and deterministic.

export {
  ARCHIVE_RECORDS,
  type ArchiveRecordId,
  type Restore,
  type Restoring,
} from "./archive-records";
export { BAY_IDS, BAYS, eachBay, type Bay, type BayId, type BayLayout } from "./bays";
export { breachStatus, isBreachResolved, type BreachStatus } from "./breach";
export { issue, type Command } from "./commands";
export {
  EMBRYO_POINTS,
  formatCryoBank,
  formatDamagedPods,
  CREW_POINTS,
  SLEEPER_POINTS,
  STARTING_EMBRYOS,
  STARTING_SLEEPERS,
  type CryoBank,
  type PodCondition,
  type Sleeper,
  type SleeperId,
} from "./cryo";
export {
  DECK,
  doorsOf,
  ROOM_IDS,
  type DoorId,
  type DoorLayout,
  type RoomId,
  type RoomLayout,
} from "./deck";
export {
  canCoverTeam,
  canDispatchDrone,
  DRONE_PHASE_TICKS,
  type Drone,
  type DroneId,
  type DronePhase,
  type DroneTask,
} from "./drones";
export { canLaunchEva, canRecall } from "./eva";
export {
  AIRLOCK,
  CROSSING_TICKS,
  EVA_TEAM_MAX,
  EXPEDITION_FUEL_COST,
  isInRange,
  isOutside,
  isTeamOut,
  SITE,
  SITE_SPOTS,
  SUIT_AIR_TICKS,
  TARGET_KINDS,
  TARGETS,
  type Eva,
  type EvaPhase,
  type Expedition,
  type Hazard,
  type HazardKind,
  type Haul,
  type TargetKind,
  type TargetSpec,
} from "./expedition";
export { FAULT, isRoomShorted, isRoomTripped } from "./fault";
export { formatAlarmedPods, POD_ALARM } from "./pod-alarm";
export { GENE_POOL_MAX, GENE_POOL_START } from "./gene-pool";
export {
  lifeSupportCapacity,
  lifeSupportParts,
  type LifeSupportParts,
  type LifeSupportSource,
} from "./life-support";
export {
  canSwitchModule,
  isModulePowered,
  MODULE_KINDS,
  MODULES,
  type ModuleKind,
  type ModuleSpec,
} from "./modules";
export { isRoomPowered, powerDraw } from "./power";
export { afterTheRay, RAY } from "./ray";
export {
  canSwitchRoom,
  canToggleRoomPower,
  DRIVE_WORK,
  isOnline,
  isWorking,
  onlineRooms,
  REPAIR_WORK,
  type RoomCondition,
  type SystemCondition,
  type SystemId,
} from "./rooms";
export {
  createShip,
  JOURNEYMAN,
  SKILLS,
  type CrewId,
  type Origin,
  type Person,
  type Resources,
  type Ship,
  type Skill,
  type SkillKind,
} from "./ship";
export { step, TICKS_PER_SECOND } from "./step";
export {
  addTask,
  blocksEndWatch,
  canRecallCrew,
  canSendCrew,
  isAtWork,
  isIncident,
  isOnSlot,
  releaseCrew,
  slotRoute,
  TASK_KINDS,
  taskHalt,
  type Task,
  type TaskHalt,
  type TaskId,
  type TaskKind,
  type TaskKindSpec,
  type TaskSeed,
  type TaskState,
} from "./tasks";
export {
  BRAKING_RESERVE,
  BURN_KINDS,
  BURNS,
  COAST_DISTANCE,
  decelerationCheck,
  formatDistance,
  LANDING_GRADES,
  reachesStar,
  travel,
  turnsToStar,
  VOYAGE_DISTANCE,
  type Arrival,
  type Burn,
  type LandingGrade,
} from "./voyage";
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
