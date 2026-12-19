/**
 * Stored, revocable consent for Support Intelligence matching.
 *
 * Replaces the request-body tick: a tick now records consent (with a receipt),
 * later runs check the stored record, and withdrawal revokes it so a client
 * cannot simply stop sending a "withdrawn" flag.
 */
import {
  findActivePurposeConsent,
  grantPurposeConsent,
  withdrawPurposeConsent,
} from "@/lib/consent/purpose-consent-service";
import { auditSupportIntelligence } from "@/lib/support-intelligence/audit";
import type { SupportIntelligenceDenied } from "@/lib/support-intelligence/types";

/**
 * Uses the existing support-profile scope with a dedicated purpose, so no schema
 * change is needed. A dedicated scope value can replace it later.
 */
export const SI_MATCHING_CONSENT = {
  scope: "support_profile.read",
  purpose: "support_intelligence.matching",
} as const;

export type MatchingConsentDecision =
  | { ok: true; source: "stored" | "granted_now"; consentId: string }
  | SupportIntelligenceDenied;

export async function resolveMatchingConsent(input: {
  userId: string;
  consentTicked: boolean;
  withdraw: boolean;
}): Promise<MatchingConsentDecision> {
  const key = { subjectUserId: input.userId, ...SI_MATCHING_CONSENT };

  if (input.withdraw) {
    const revoked = await withdrawPurposeConsent(key);
    await auditSupportIntelligence({
      action: "support_intel.consent.withdrawn",
      actorUserId: input.userId,
      participantId: input.userId,
      entityType: "SmaMatch",
      metadata: { revokedCount: revoked },
    });
    return {
      ok: false,
      reasonCode: "consent_withdrawn",
      message: "Consent withdrawn — matching stopped and your stored consent was revoked.",
    };
  }

  const existing = await findActivePurposeConsent(key);
  if (existing) {
    return { ok: true, source: "stored", consentId: existing.id };
  }

  if (input.consentTicked) {
    const granted = await grantPurposeConsent({
      ...key,
      sourceAction: "support_intelligence.match",
    });
    return { ok: true, source: "granted_now", consentId: granted.id };
  }

  await auditSupportIntelligence({
    action: "support_intel.consent.blocked",
    actorUserId: input.userId,
    participantId: input.userId,
    entityType: "SmaMatch",
    metadata: { reason: "consent_missing" },
  });
  return {
    ok: false,
    reasonCode: "consent_missing",
    message: "Matching needs your consent first. Nothing was processed.",
  };
}
