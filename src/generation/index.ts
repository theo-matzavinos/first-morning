// The generation turn: pure rules and the Solid screen between watches.

export {
  FULL_ARCHIVE,
  keepCount,
  openingArchive,
  restoredRecord,
  restoreRefusal,
  skillReturn,
  systemsForTurn,
  type Archive,
  type ArchiveRecordId,
  type Restore,
  type SkillReturn,
} from "./archive";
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
export {
  archiveForTurn,
  expeditionOffers,
  expeditionRefusal,
  recoverRecord,
  type Recovery,
  type TurnArchive,
} from "./expedition";
export { burnRefusal, fuelAfterTurn, YEARS_FUEL_PER_DRAW, yearsBurn } from "./fuel";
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
  creditedSkills,
  INTEGRATION_HOURS,
  INTEGRATION_PLACES,
  integrationFor,
  SCHISM_ODDS_EACH,
  SCHISM_ODDS_MAX,
  schismOdds,
  type Integration,
} from "./integration";
export {
  failingPods,
  POD_FAILURE_ODDS,
  POD_REPAIR_FUEL,
  podChoicesRefusal,
  podNumber,
  podOutcomes,
  settlePods,
  type PodChoice,
  type PodChoices,
  type PodOutcome,
} from "./pods";
export {
  buildCapacity,
  countEngineers,
  DRIVE_REPAIR,
  driveRepairRefusal,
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
  type TurnIntegration,
  type TurnOutcome,
} from "./turn";
