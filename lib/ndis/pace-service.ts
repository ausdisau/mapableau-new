import { getPaceBudgetOverlay } from "@/lib/ndis/pace-endorsement-store";
import { prisma } from "@/lib/prisma";

export type PaceEndorsementStatus =
  | "ACTIVE"
  | "PENDING_APPROVAL"
  | "NOT_ENDORSED"
  | "EXPIRED";

export type PaceEndorsementVerification = {
  authorized: boolean;
  status: PaceEndorsementStatus;
  profile: {
    ndisNumber: string | null;
    supportCategoryCode: string;
    endorsedProviderId: string | null;
    expirationDate: string | null;
    remainingCategoryBudget: number | null;
    totalCategoryBudget: number | null;
    /** "declared": recorded in MapAble. "unknown": nothing recorded. Never NDIA-confirmed yet. */
    budgetEvidence: "declared" | "unknown";
  };
  warnings: string[];
};

function mapRelationshipStatus(status: string | undefined): PaceEndorsementStatus {
  if (status === "active") return "ACTIVE";
  if (status === "pending_verification") return "PENDING_APPROVAL";
  return "NOT_ENDORSED";
}

export async function verifyPaceEndorsement(
  participantId: string,
  providerId: string,
  categoryCode: string
): Promise<PaceEndorsementVerification> {
  const relationship = await prisma.participantProviderRelationship.findUnique({
    where: {
      participantId_providerOrgId: {
        participantId,
        providerOrgId: providerId,
      },
    },
  });

  // No default figures: without a recorded budget, the budget is unknown.
  const overlay = getPaceBudgetOverlay(participantId, categoryCode);

  let status = mapRelationshipStatus(relationship?.status);
  const expiration = overlay ? new Date(overlay.expirationDate) : null;
  if (expiration && Number.isFinite(expiration.getTime()) && expiration.getTime() < Date.now()) {
    status = "EXPIRED";
  }

  const warnings: string[] = [];
  if (!overlay) {
    warnings.push(
      "No plan budget is recorded for this category, so the budget is unknown. Check it with the participant or their plan manager."
    );
  } else if (
    overlay.totalCategoryBudget > 0 &&
    overlay.remainingCategoryBudget / overlay.totalCategoryBudget < 0.1
  ) {
    warnings.push(
      "Remaining category budget is below 10% — review plan funding before claiming."
    );
  }

  const authorized =
    relationship?.providerOrgId === providerId && status === "ACTIVE";

  if (!authorized) {
    if (status === "EXPIRED") {
      warnings.push("PACE endorsement has expired for this category.");
    } else if (status === "PENDING_APPROVAL") {
      warnings.push("PACE endorsement is pending approval.");
    } else {
      warnings.push(
        "Provider is not endorsed under this participant's PACE plan category."
      );
    }
  }

  return {
    authorized,
    status,
    profile: {
      ndisNumber: overlay?.ndisNumber ?? null,
      supportCategoryCode: categoryCode,
      endorsedProviderId: relationship?.providerOrgId ?? null,
      expirationDate: overlay?.expirationDate ?? null,
      remainingCategoryBudget: overlay?.remainingCategoryBudget ?? null,
      totalCategoryBudget: overlay?.totalCategoryBudget ?? null,
      budgetEvidence: overlay ? "declared" : "unknown",
    },
    warnings,
  };
}
