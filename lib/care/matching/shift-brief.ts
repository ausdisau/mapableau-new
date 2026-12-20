import { checkExactPurposeConsent } from "@/lib/consent/exact-purpose-check";
import { prisma } from "@/lib/prisma";
import { recordDisclosureReceipt } from "@/lib/trust/fabric/receipt-service";
import type { AccessFieldCategory } from "@/lib/trust/fabric/types";

import { SHIFT_BRIEF_SCOPE } from "./live-commitment";
import { SHAREABLE_FIELDS, type ShareableField } from "./sharing";

/**
 * Read side of a live commitment: the worker's shift-ready brief.
 * Kept apart from live-commitment.ts because it only reads care data and
 * goes through the consent package for every disclosure.
 */

const FIELD_CATEGORY: Record<ShareableField, AccessFieldCategory> = {
  preferred_name: "identity_contact",
  communication_summary: "communication_preferences",
  what_matters_today: "other_support_profile",
  access_requirements: "access_requirements",
  meeting_point: "identity_contact",
  phone_number: "identity_contact",
};

export type ShiftBrief =
  | { allowed: false; reason: string }
  | {
      allowed: true;
      fields: Array<{ key: ShareableField; label: string; value: string }>;
      expiresAt: string;
    };

/**
 * The worker's shift-ready brief. Shown only to the offered worker, only while
 * the offer is open or accepted and before the shift ends, and only for fields
 * an active exact-purpose consent still covers. Each read records a receipt.
 */
export async function readShiftBriefForWorker(params: {
  offerId: string;
  workerUserId: string;
  now?: Date;
}): Promise<ShiftBrief> {
  const now = params.now ?? new Date();
  const offer = await prisma.shiftOffer.findFirst({
    where: {
      id: params.offerId,
      status: { in: ["awaiting_worker", "accepted"] },
      workerProfile: { userId: params.workerUserId, active: true },
    },
    select: {
      participantId: true,
      status: true,
      expiresAt: true,
      careShift: { select: { endAt: true, organisationId: true, accessRequirementsSnapshot: true } },
    },
  });
  if (!offer) return { allowed: false, reason: "No open offer for you." };
  if (offer.status === "awaiting_worker" && offer.expiresAt <= now) {
    return { allowed: false, reason: "This offer has expired." };
  }
  if (offer.careShift.endAt <= now) return { allowed: false, reason: "The shift has ended, so the brief has expired." };

  const snapshot = offer.careShift.accessRequirementsSnapshot as
    | { shiftBrief?: { fields?: Record<string, string>; consentPurpose?: string } }
    | null;
  const stored = snapshot?.shiftBrief;
  if (!stored?.consentPurpose || !stored.fields) return { allowed: false, reason: "No brief was shared for this shift." };

  const keys = Object.keys(stored.fields).filter(
    (key): key is ShareableField => key in SHAREABLE_FIELDS,
  );
  const consent = await checkExactPurposeConsent({
    subjectUserId: offer.participantId,
    scope: SHIFT_BRIEF_SCOPE,
    purpose: stored.consentPurpose,
    grantedToOrganisationId: offer.careShift.organisationId,
    requestedFields: keys,
  });
  if (!consent.allowed) return { allowed: false, reason: "The participant's permission to share this brief is not active." };

  await recordDisclosureReceipt({
    actorUserId: params.workerUserId,
    participantId: offer.participantId,
    organisationId: offer.careShift.organisationId,
    purpose: stored.consentPurpose,
    fieldCategories: [...new Set(keys.map((key) => FIELD_CATEGORY[key]))],
    consentRecordId: consent.consentRecordId,
    expiresAt: offer.careShift.endAt,
  });

  return {
    allowed: true,
    fields: keys.map((key) => ({ key, label: SHAREABLE_FIELDS[key].label, value: stored.fields![key] })),
    expiresAt: offer.careShift.endAt.toISOString(),
  };
}
