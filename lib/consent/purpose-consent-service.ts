/**
 * Purpose-bound consent a participant gives for MapAble to process their own
 * information (no third-party recipient), stored as a revocable record with a
 * receipt instead of a one-off tick in a request body.
 *
 * Owned by the consent domain; other domains call these helpers rather than
 * writing consent records themselves.
 */
import { grantConsent, revokeConsent } from "@/lib/consent/consent-service";
import { consentScopeToPrisma } from "@/lib/consent/scope-map";
import { prisma } from "@/lib/prisma";
import type { ConsentScope } from "@/types/mapable";

export type PurposeConsentKey = {
  subjectUserId: string;
  scope: ConsentScope;
  purpose: string;
};

function activeWhere(key: PurposeConsentKey, now: Date) {
  return {
    subjectUserId: key.subjectUserId,
    scope: consentScopeToPrisma(key.scope),
    purpose: key.purpose,
    status: "active" as const,
    grantedToUserId: null,
    grantedToOrganisationId: null,
    OR: [{ expiryDate: null }, { expiryDate: { gt: now } }],
  };
}

/** The participant's current, unexpired self-processing consent for this purpose. */
export async function findActivePurposeConsent(
  key: PurposeConsentKey,
): Promise<{ id: string } | null> {
  return prisma.consentRecord.findFirst({
    where: activeWhere(key, new Date()),
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
}

/** Records consent the participant has just given, with an audit event and receipt. */
export async function grantPurposeConsent(
  key: PurposeConsentKey & { sourceAction: string; expiryDate?: Date },
): Promise<{ id: string }> {
  const record = await grantConsent({
    subjectUserId: key.subjectUserId,
    scope: key.scope,
    purpose: key.purpose,
    createdById: key.subjectUserId,
    sourceAction: key.sourceAction,
    expiryDate: key.expiryDate,
    // Nothing is disclosed to anyone when this consent is granted.
    recordDisclosureOnGrant: false,
  });
  return { id: record.id };
}

/** Revokes every active self-processing consent for this purpose. Returns how many. */
export async function withdrawPurposeConsent(key: PurposeConsentKey): Promise<number> {
  const active = await prisma.consentRecord.findMany({
    where: activeWhere(key, new Date()),
    select: { id: true },
  });
  for (const record of active) {
    await revokeConsent(record.id, key.subjectUserId);
  }
  return active.length;
}
