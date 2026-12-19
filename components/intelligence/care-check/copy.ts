import type { VerdictTone } from "@/components/care/evidence/LedgerVerdict";

import type { Readiness } from "./types";

export const SUPPORT_OPTIONS = [
  "Personal care",
  "Community access",
  "Appointment support",
  "Household assistance",
  "Meal support",
  "Communication support",
  "Employment support",
  "Capacity building",
] as const;

export const CONTEXT_OPTIONS = [
  { value: "home", label: "At home" },
  { value: "community", label: "Out in the community" },
  { value: "health", label: "A health appointment" },
  { value: "education", label: "Study or school" },
  { value: "employment", label: "Work" },
  { value: "other", label: "Something else" },
] as const;

export const BACKUP_OPTIONS = [
  { value: "undecided", label: "Ask me before deciding" },
  { value: "same_worker_only", label: "Only the same worker" },
  { value: "known_backup", label: "A backup worker I already know" },
  {
    value: "verified_provider_pool",
    label: "Any verified worker from my provider",
  },
  { value: "participant_selects_each_time", label: "I choose each time" },
] as const;

export const VERDICTS: Record<
  Readiness,
  { tone: VerdictTone; title: string; summary: string; stamp: string }
> = {
  ready_for_participant_review: {
    tone: "ready",
    title: "Ready for you to review",
    summary:
      "Everything we checked is known and met. You still decide what happens next.",
    stamp: "Ready",
  },
  participant_review_required: {
    tone: "check",
    title: "Nearly there: some things need your eye",
    summary:
      "Most of it is in place. A few items are only said, not checked, or need your decision.",
    stamp: "Check",
  },
  needs_information: {
    tone: "missing",
    title: "Not ready yet: we need more to go on",
    summary:
      "Some facts are not known yet, so we can't say it will work. Nothing was guessed.",
    stamp: "More info",
  },
  no_safe_match: {
    tone: "blocked",
    title: "No safe match yet",
    summary:
      "Nobody we checked meets every essential need. We kept your needs exactly as you set them. A person at MapAble can help.",
    stamp: "No safe match",
  },
  human_coordination_recommended: {
    tone: "person",
    title: "A person should help with this one",
    summary:
      "This support needs checks that a coordinator should do with you. We have kept everything you told us.",
    stamp: "Ask a person",
  },
};

/** Labels for the evidence summary figures returned by the service. */
export const FIGURE_LABELS: Record<string, string> = {
  matchingProviderRecords: "Provider records found",
  verifiedProviderRecords: "Verified providers",
  providerRecordsWithCapacity: "Providers with places",
  matchingWorkerRecords: "Worker records checked",
  workersMeetingHardRequirements: "Workers meeting every essential",
  workersLeftOutByHardRequirements: "Workers left out by an essential",
  hiddenProvidersApplied: "Providers you hid",
  recentCareRequests: "Recent requests read",
  upcomingCareShifts: "Upcoming shifts read",
};

export function figureLabel(key: string): string {
  return (
    FIGURE_LABELS[key] ??
    key
      .replace(/([A-Z])/g, " $1")
      .toLowerCase()
      .replace(/^\w/, (letter) => letter.toUpperCase())
  );
}
