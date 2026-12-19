/**
 * Deterministic hard filters and fair ordering for Care and Support worker evidence.
 *
 * Hard requirements are enforced here, outside any language model. A worker who
 * fails one is left out of the results; the failure is never converted into a
 * softer preference. Ordering is a presentation choice made by the participant
 * (or a seeded daily rotation by default), never a suitability ranking.
 */
import { dailyRotationSeed, rotateBySeed } from "@/lib/fairness/rotation";

import type { readVerifiedWorkerCapabilities } from "../capacity/live-capacity-service";

export { dailyRotationSeed, rotateBySeed };

export type WorkerEvidence = Awaited<
  ReturnType<typeof readVerifiedWorkerCapabilities>
>[number];

export type WorkerExclusionReason =
  | "service_not_offered"
  | "not_verified"
  | "screening_not_verified"
  | "high_intensity_not_verified"
  | "communication_not_listed"
  | "language_not_listed"
  | "hidden_provider"
  | "not_available_at_requested_time";

export type WorkerHardRequirements = {
  /** Every requested support activity must be offered. */
  serviceTypes: string[];
  /** Communication needs the participant marked as essential for this request. */
  essentialCommunication: string[];
  /** Languages every shown worker must list. */
  languages: string[];
  highIntensityRequired: boolean;
  /** Provider organisations the participant has hidden. */
  hiddenOrganisationIds: string[];
  /** Requested start (ISO string) and duration; time is only checked when both exist. */
  desiredStartAt: string | null;
  durationMinutes: number | null;
};

export type WorkerFilterResult = {
  passed: WorkerEvidence[];
  excluded: Array<{ workerProfileId: string; reasons: WorkerExclusionReason[] }>;
  excludedCounts: Partial<Record<WorkerExclusionReason, number>>;
  timeChecked: boolean;
};

export type WorkerOrderMethod = "rotate" | "name";

type Weekday =
  | "MONDAY"
  | "TUESDAY"
  | "WEDNESDAY"
  | "THURSDAY"
  | "FRIDAY"
  | "SATURDAY"
  | "SUNDAY";

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Accepts the JSON stored in WorkerProfile.communicationCapabilities. */
export function capabilityStrings(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value)
      .filter(([, item]) => item === true || typeof item === "string")
      .map(([key, item]) => (typeof item === "string" ? `${key}: ${item}` : key));
  }
  return [];
}

/** True when one normalised phrase contains the other, e.g. "AAC" and "AAC aware". */
export function phraseMatches(need: string, offered: string[]): boolean {
  const target = normalise(need);
  if (!target) return false;
  return offered.some((item) => {
    const candidate = normalise(item);
    return Boolean(candidate) && (candidate.includes(target) || target.includes(candidate));
  });
}

/** Local weekday, date and minutes-after-midnight of an instant in an IANA zone. */
export function zonedParts(
  instant: Date,
  timeZone: string,
): { weekday: Weekday; dateKey: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const weekday = read("weekday").toUpperCase() as Weekday;
  return {
    weekday,
    dateKey: `${read("year")}-${read("month")}-${read("day")}`,
    minutes: Number(read("hour")) * 60 + Number(read("minute")),
  };
}

function clockMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * True only when one recorded window, read in its own time zone, covers the whole
 * requested period on the same local day. Overnight requests are not assumed to fit.
 */
export function windowCovers(
  window: { dayOfWeek: string; startTime: string; endTime: string; timezone: string },
  startIso: string,
  durationMinutes: number,
): boolean {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return false;
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const zone = window.timezone || "Australia/Sydney";
  const from = zonedParts(start, zone);
  const to = zonedParts(end, zone);
  if (from.dateKey !== to.dateKey || from.weekday !== window.dayOfWeek) return false;
  const opens = clockMinutes(window.startTime);
  const closes = clockMinutes(window.endTime);
  if (opens === null || closes === null) return false;
  return opens <= from.minutes && closes >= to.minutes;
}

export function applyWorkerHardFilters(
  workers: WorkerEvidence[],
  requirements: WorkerHardRequirements,
): WorkerFilterResult {
  const hidden = new Set(requirements.hiddenOrganisationIds);
  const timeChecked = Boolean(requirements.desiredStartAt && requirements.durationMinutes);
  const passed: WorkerEvidence[] = [];
  const excluded: WorkerFilterResult["excluded"] = [];
  const excludedCounts: WorkerFilterResult["excludedCounts"] = {};

  for (const worker of workers) {
    const reasons: WorkerExclusionReason[] = [];
    const offeredServices = worker.declaredCapabilities.serviceTypes.map((item) =>
      item.trim().toLowerCase(),
    );
    if (
      requirements.serviceTypes.some(
        (service) => !offeredServices.includes(service.trim().toLowerCase()),
      )
    ) {
      reasons.push("service_not_offered");
    }
    if (
      worker.recordedChecks.workerProfileVerification !== "verified" ||
      worker.recordedChecks.organisationVerification !== "verified"
    ) {
      reasons.push("not_verified");
    }
    if (worker.recordedChecks.workerScreening !== "verified") {
      reasons.push("screening_not_verified");
    }
    if (requirements.highIntensityRequired && !worker.recordedChecks.highIntensityCompetencyVerified) {
      reasons.push("high_intensity_not_verified");
    }
    if (hidden.has(worker.organisationId)) {
      reasons.push("hidden_provider");
    }
    const offeredCommunication = capabilityStrings(
      worker.declaredCapabilities.communicationCapabilities,
    );
    if (
      requirements.essentialCommunication.some(
        (need) => !phraseMatches(need, offeredCommunication),
      )
    ) {
      reasons.push("communication_not_listed");
    }
    if (
      requirements.languages.some(
        (language) => !phraseMatches(language, worker.declaredCapabilities.languages),
      )
    ) {
      reasons.push("language_not_listed");
    }
    if (
      timeChecked &&
      !worker.availabilityWindows.some((window) =>
        windowCovers(window, requirements.desiredStartAt!, requirements.durationMinutes!),
      )
    ) {
      reasons.push("not_available_at_requested_time");
    }

    if (reasons.length === 0) {
      passed.push(worker);
    } else {
      excluded.push({ workerProfileId: worker.workerProfileId, reasons });
      for (const reason of reasons) {
        excludedCounts[reason] = (excludedCounts[reason] ?? 0) + 1;
      }
    }
  }

  return { passed, excluded, excludedCounts, timeChecked };
}

/**
 * Orders workers for display. "rotate" (default) uses a seed that changes daily,
 * so no worker is always first because of their name. "name" is A–Z by choice.
 */
export function orderWorkers(
  workers: WorkerEvidence[],
  method: WorkerOrderMethod,
  seed: string,
): { workers: WorkerEvidence[]; ordering: { method: WorkerOrderMethod; explanation: string } } {
  const copy = [...workers];
  if (method === "name") {
    copy.sort((a, b) => a.displayName.localeCompare(b.displayName, "en-AU"));
    return {
      workers: copy,
      ordering: {
        method,
        explanation: "Listed A to Z by name because you chose that order. Position is not a recommendation.",
      },
    };
  }
  return {
    workers: rotateBySeed(copy, (worker) => worker.workerProfileId, seed),
    ordering: {
      method,
      explanation:
        "Listed in an order that changes each day, so nobody is always first. Position is not a recommendation; you can choose A to Z instead.",
    },
  };
}
