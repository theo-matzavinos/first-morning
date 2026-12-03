// The generation turn: pure rules and the Solid screen between watches.

export { FULL_ARCHIVE, keepCount, type Archive, type ArchiveRecordId } from "./archive";
export {
  birthSourceRefusal,
  crewTargetRefusal,
  DEFAULT_CREW_TARGET,
  defaultBirthSource,
  defaultCrewTarget,
  wakeRefusal,
  wakeSleepers,
} from "./cryo";
export { CURRICULUM_POINTS, evenCurriculum, type Curriculum } from "./curriculum";
export { expeditionOffers, expeditionRefusal, recoverRecord, type Recovery } from "./expedition";
export { fuelAfterTurn, YEARS_FUEL_PER_DRAW, yearsBurn } from "./fuel";
export {
  childhoodDeathOdds,
  GENE_POOL_FAILING,
  GENE_POOL_NARROW,
  GENE_POOL_STEP,
  genePoolAfter,
  genePoolTier,
  NATURAL_PARENTS,
  naturalBirthsKeepingHealthy,
  type BirthSource,
  type GenePoolTier,
} from "./gene-pool";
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
