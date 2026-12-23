/**
 * MapAble Evolution v0.1 feature flags — all default fail-closed.
 * Live telemetry and autonomous production release stay disabled until
 * explicit privacy review and human authorisation.
 */

function envFlag(name: string, defaultEnabled = false): boolean {
  const raw = process.env[name];
  if (raw === undefined) return defaultEnabled;
  return raw === "true";
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export const EVOLUTION_FLAG_NAMESPACE = "MAPABLE_EVOLUTION_" as const;

/** Aggregation k-anonymity threshold (small-cell suppression). */
export const EVOLUTION_DEFAULT_K_THRESHOLD = 5;

/** Raw telemetry retention window in days. */
export const EVOLUTION_DEFAULT_RETENTION_DAYS = 14;

export const evolutionConfig = {
  /** Master switch — subsystem inert when false. */
  get enabled() {
    return envFlag("MAPABLE_EVOLUTION_ENABLED", false);
  },
  /** Emergency pause (also mirrored in EvolutionControlState). */
  get paused() {
    return envFlag("MAPABLE_EVOLUTION_PAUSED", false);
  },
  /** Real browser/server telemetry collection. Default off — synthetic only. */
  get telemetryLive() {
    return envFlag("MAPABLE_EVOLUTION_TELEMETRY_LIVE", false);
  },
  /** Allow synthetic seed / dry-run collectors. */
  get syntheticAllowed() {
    return envFlag("MAPABLE_EVOLUTION_SYNTHETIC_ALLOWED", true);
  },
  /** Read-only anomaly investigation jobs. */
  get investigationEnabled() {
    return envFlag("MAPABLE_EVOLUTION_INVESTIGATION_ENABLED", false);
  },
  /** Candidate patch generation (still draft-PR only). */
  get repairEnabled() {
    return envFlag("MAPABLE_EVOLUTION_REPAIR_ENABLED", false);
  },
  /** Autonomous production release — MUST remain false for v0.1. */
  get autonomousRelease() {
    return envFlag("MAPABLE_EVOLUTION_AUTONOMOUS_RELEASE", false);
  },
  get aggregationKThreshold() {
    return envInt(
      "MAPABLE_EVOLUTION_K_THRESHOLD",
      EVOLUTION_DEFAULT_K_THRESHOLD,
    );
  },
  get retentionDays() {
    return envInt(
      "MAPABLE_EVOLUTION_RETENTION_DAYS",
      EVOLUTION_DEFAULT_RETENTION_DAYS,
    );
  },
  /** Max wall-clock seconds for a single repair run. */
  get repairTimeoutSeconds() {
    return envInt("MAPABLE_EVOLUTION_REPAIR_TIMEOUT_SECONDS", 1800);
  },
  /** Soft spend budget units per repair run (arbitrary cost units). */
  get repairBudgetUnits() {
    return envInt("MAPABLE_EVOLUTION_REPAIR_BUDGET_UNITS", 100);
  },
  get maxRetries() {
    return envInt("MAPABLE_EVOLUTION_JOB_MAX_RETRIES", 2);
  },
};

export function isEvolutionOperational(): boolean {
  return evolutionConfig.enabled && !evolutionConfig.paused;
}

export function isEvolutionTelemetryLiveAllowed(): boolean {
  return isEvolutionOperational() && evolutionConfig.telemetryLive;
}

export function isEvolutionSyntheticAllowed(): boolean {
  return (
    evolutionConfig.enabled &&
    !evolutionConfig.paused &&
    evolutionConfig.syntheticAllowed
  );
}

export function isEvolutionInvestigationAllowed(): boolean {
  return isEvolutionOperational() && evolutionConfig.investigationEnabled;
}

export function isEvolutionRepairAllowed(): boolean {
  return isEvolutionOperational() && evolutionConfig.repairEnabled;
}

/** Always false unless an operator explicitly flips the flag after review. */
export function isEvolutionAutonomousReleaseAllowed(): boolean {
  return (
    isEvolutionOperational() &&
    evolutionConfig.repairEnabled &&
    evolutionConfig.autonomousRelease
  );
}
