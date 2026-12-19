import { buildBackupPlan } from "./schedule";
import type { BackupPreference, CandidateEvaluation, Occurrence } from "./types";

export type SelectedOccurrence = {
  occurrence: Occurrence;
  workerProfileId: string;
};

export type ScheduleChange =
  | { type: "worker_cancelled"; workerProfileId: string; occurrenceIds?: string[] }
  | { type: "worker_unavailable"; workerProfileId: string }
  | { type: "credential_lapsed"; workerProfileId: string; credential: string }
  | { type: "occurrence_moved"; occurrenceId: string; startAt: string; endAt: string };

export type ReplanItem = {
  occurrenceId: string;
  previousWorkerProfileId: string;
  status: "unchanged" | "needs_your_choice" | "no_safe_match";
  /** Suggestions under the person's backup rule. Never applied automatically. */
  suggestedWorkerProfileIds: string[];
  explanation: string;
};

function isAffected(item: SelectedOccurrence, change: ScheduleChange): boolean {
  switch (change.type) {
    case "worker_cancelled":
      return (
        item.workerProfileId === change.workerProfileId &&
        (!change.occurrenceIds || change.occurrenceIds.includes(item.occurrence.id))
      );
    case "worker_unavailable":
    case "credential_lapsed":
      return item.workerProfileId === change.workerProfileId;
    case "occurrence_moved":
      return item.occurrence.id === change.occurrenceId;
  }
}

function describe(change: ScheduleChange): string {
  switch (change.type) {
    case "worker_cancelled":
      return "Your worker cancelled this time.";
    case "worker_unavailable":
      return "Your worker is no longer available.";
    case "credential_lapsed":
      return `Your worker's ${change.credential} is no longer current, so they no longer meet an essential.`;
    case "occurrence_moved":
      return "This time moved, so it needs re-checking.";
  }
}

/**
 * Re-check only the parts a change touches. Unaffected times keep their
 * worker. Affected times are never swapped silently: the person's backup rule
 * decides who is suggested, and the person approves.
 *
 * `reevaluate` returns fresh evaluations for an affected occurrence (so the
 * caller controls data access); it is called once per affected occurrence.
 */
export function replanAfterChange(params: {
  selections: SelectedOccurrence[];
  change: ScheduleChange;
  backupRule: BackupPreference;
  reevaluate: (occurrence: Occurrence) => CandidateEvaluation[];
}): { items: ReplanItem[]; affectedCount: number; summary: string } {
  const items: ReplanItem[] = params.selections.map((selection) => {
    if (!isAffected(selection, params.change)) {
      return {
        occurrenceId: selection.occurrence.id,
        previousWorkerProfileId: selection.workerProfileId,
        status: "unchanged",
        suggestedWorkerProfileIds: [],
        explanation: "Not affected. Nothing changed.",
      };
    }

    const occurrence =
      params.change.type === "occurrence_moved"
        ? { ...selection.occurrence, startAt: params.change.startAt, endAt: params.change.endAt }
        : selection.occurrence;

    const fresh = params.reevaluate(occurrence);
    const stillFits = fresh.find(
      (evaluation) =>
        evaluation.candidate.workerProfileId === selection.workerProfileId &&
        evaluation.meetsAllEssentials,
    );
    const workerLeft =
      params.change.type === "worker_cancelled" ||
      params.change.type === "worker_unavailable" ||
      params.change.type === "credential_lapsed";

    if (!workerLeft && stillFits) {
      return {
        occurrenceId: selection.occurrence.id,
        previousWorkerProfileId: selection.workerProfileId,
        status: "needs_your_choice",
        suggestedWorkerProfileIds: [selection.workerProfileId],
        explanation: `${describe(params.change)} Your worker can still do the new time. Please confirm.`,
      };
    }

    const eligible = fresh.filter(
      (evaluation) =>
        evaluation.meetsAllEssentials &&
        evaluation.candidate.workerProfileId !== selection.workerProfileId,
    );
    const backup = buildBackupPlan({
      rule: params.backupRule,
      primaryWorkerProfileId: selection.workerProfileId,
      eligible,
    });
    const noneAtAll = eligible.length === 0;
    return {
      occurrenceId: selection.occurrence.id,
      previousWorkerProfileId: selection.workerProfileId,
      status: noneAtAll ? "no_safe_match" : "needs_your_choice",
      suggestedWorkerProfileIds: backup.candidateWorkerProfileIds,
      explanation: noneAtAll
        ? `${describe(params.change)} Nobody else meets every essential for this time. A person from MapAble can help.`
        : `${describe(params.change)} ${backup.explanation}`,
    };
  });

  const affectedCount = items.filter((item) => item.status !== "unchanged").length;
  return {
    items,
    affectedCount,
    summary:
      affectedCount === 0
        ? "This change does not affect your plan."
        : `${affectedCount} of ${items.length} time${items.length === 1 ? "" : "s"} affected. The rest are unchanged. Nothing has been swapped without you.`,
  };
}
