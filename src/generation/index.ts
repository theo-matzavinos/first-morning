// The generation turn: pure rules and the Solid screen between watches.

export { FULL_ARCHIVE, keepCount, type Archive, type ArchiveRecordId } from "./archive";
export {
  crewTargetRefusal,
  DEFAULT_CREW_TARGET,
  defaultCrewTarget,
  wakeRefusal,
  wakeSleepers,
} from "./cryo";
export { CURRICULUM_POINTS, evenCurriculum, type Curriculum } from "./curriculum";
export { expeditionOffers, expeditionRefusal, recoverRecord, type Recovery } from "./expedition";
export { fuelAfterTurn, YEARS_FUEL_PER_DRAW, yearsBurn } from "./fuel";
export { GenerationTurn } from "./generation-turn";
export {
  buildCapacity,
  countEngineers,
  hasModule,
  moduleRefusal,
  refitRefusal,
  type Engineers,
  type RefitPlan,
  type RefitProgress,
} from "./refit";
export { isTeachable, JOURNEYMAN, teachingSources, type Teaching } from "./teaching";
export {
  deathOdds,
  passGeneration,
  type BirthStop,
  type Death,
  type TurnChoices,
  type TurnOutcome,
} from "./turn";
