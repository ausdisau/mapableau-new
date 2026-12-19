import type { CandidateEvaluation, OrderingMode } from "./types";

/** FNV-1a: small, stable, dependency-free. Used only to rotate exposure fairly. */
function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const ORDERING_EXPLANATIONS: Record<OrderingMode, string> = {
  rotation:
    "Shown in a rotating order that changes with each request, so no worker is always first. Every option listed meets all your essentials.",
  earliest_start:
    "Shown by the earliest time each worker can start, as you chose.",
  most_preferences_met:
    "Shown by how many of your preferred (not essential) requirements each worker meets, as you chose. Ties use the rotating order.",
  familiar_first:
    "Workers who have supported you before are shown first, as you chose. Others follow in the rotating order.",
  name: "Shown alphabetically by name, as you chose.",
};

/**
 * Orders options the way the person chose. There is no composite score:
 * each mode sorts on one visible fact, and ties fall back to the seeded rotation.
 */
export function orderOptions(
  evaluations: CandidateEvaluation[],
  mode: OrderingMode,
  seed: string,
): CandidateEvaluation[] {
  const rotationKey = (evaluation: CandidateEvaluation) =>
    hash(`${seed}:${evaluation.candidate.workerProfileId}`);
  const byRotation = (a: CandidateEvaluation, b: CandidateEvaluation) =>
    rotationKey(a) - rotationKey(b) ||
    a.candidate.workerProfileId.localeCompare(b.candidate.workerProfileId);

  const sorted = [...evaluations];
  switch (mode) {
    case "earliest_start":
      return sorted.sort((a, b) => {
        const left = a.earliestProposedStartAt ?? "9999";
        const right = b.earliestProposedStartAt ?? "9999";
        return left.localeCompare(right) || byRotation(a, b);
      });
    case "most_preferences_met":
      return sorted.sort(
        (a, b) => b.preferredMetCount - a.preferredMetCount || byRotation(a, b),
      );
    case "familiar_first":
      return sorted.sort(
        (a, b) => Number(b.familiar) - Number(a.familiar) || byRotation(a, b),
      );
    case "name":
      return sorted.sort(
        (a, b) =>
          a.candidate.displayName.localeCompare(b.candidate.displayName) ||
          byRotation(a, b),
      );
    case "rotation":
    default:
      return sorted.sort(byRotation);
  }
}
