/**
 * Scaffold in-memory PACE budget / quarterly pacing overlay.
 * No Prisma table (feature freeze).
 *
 * Values here are recorded by people in MapAble ("declared"), never NDIA data.
 * When nothing is recorded the budget is unknown: there is no default figure.
 */

export type PaceBudgetOverlay = {
  participantId: string;
  supportCategoryCode: string;
  expirationDate: string;
  remainingCategoryBudget: number;
  totalCategoryBudget: number;
  ndisNumber?: string;
  planStartDate?: string;
  planEndDate?: string;
  quarterlyAllocationAUD?: number;
  quarterSpentAUD?: number;
};

const overlays = new Map<string, PaceBudgetOverlay>();

function key(participantId: string, categoryCode: string) {
  return `${participantId}::${categoryCode}`;
}

export function seedPaceBudgetOverlay(overlay: PaceBudgetOverlay): void {
  overlays.set(key(overlay.participantId, overlay.supportCategoryCode), overlay);
}

export function clearPaceBudgetOverlays(): void {
  overlays.clear();
}

export function getPaceBudgetOverlay(
  participantId: string,
  categoryCode: string
): PaceBudgetOverlay | null {
  return overlays.get(key(participantId, categoryCode)) ?? null;
}
