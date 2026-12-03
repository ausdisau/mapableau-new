import { createHash } from "crypto";

export type MaterialShiftTerms = {
  careShiftId: string;
  organisationId: string;
  participantId: string;
  workerProfileId: string;
  startAt: string;
  endAt: string;
  location: string | null;
  tasks: unknown;
  accessRequirementsSnapshot: unknown;
  staffingSlotIndex: number;
  requiredStaffingSlots: number;
  revision: number;
  agreementRef?: string | null;
  priceRef?: string | null;
};

export function canonicalMaterialTerms(
  terms: MaterialShiftTerms,
): MaterialShiftTerms {
  return {
    careShiftId: terms.careShiftId,
    organisationId: terms.organisationId,
    participantId: terms.participantId,
    workerProfileId: terms.workerProfileId,
    startAt: terms.startAt,
    endAt: terms.endAt,
    location: terms.location ?? null,
    tasks: terms.tasks ?? [],
    accessRequirementsSnapshot: terms.accessRequirementsSnapshot ?? {},
    staffingSlotIndex: terms.staffingSlotIndex,
    requiredStaffingSlots: terms.requiredStaffingSlots,
    revision: terms.revision,
    agreementRef: terms.agreementRef ?? null,
    priceRef: terms.priceRef ?? null,
  };
}

export function hashMaterialTerms(terms: MaterialShiftTerms): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalMaterialTerms(terms)))
    .digest("hex");
}

export function hashCommandInput(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}
