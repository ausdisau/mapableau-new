/**
 * Privacy and safety guards for Growth Engine.
 * Participant, healthcare, NDIS funding, location, booking and care records
 * must stay isolated from marketing infrastructure.
 */

const SENSITIVE_PATTERNS: RegExp[] = [
  /\bparticipant\b/i,
  /\bndis\b/i,
  /\bdisability\s+(?:type|diagnosis|condition)\b/i,
  /\bdiagnos(?:is|ed)\b/i,
  /\bhealthcare\b/i,
  /\bmedical\s+record\b/i,
  /\bbooking\s+id\b/i,
  /\bcare\s+plan\b/i,
  /\bfunding\s+(?:package|amount|budget)\b/i,
  /\bssn\b/i,
  /\bmedicare\b/i,
  /\bdate\s+of\s+birth\b/i,
  /\bdob\b/i,
];

const FABRICATED_ENGAGEMENT_PATTERNS: RegExp[] = [
  /\bfake\s+(?:likes|followers|engagement)\b/i,
  /\bbuy\s+followers\b/i,
  /\bartificial\s+engagement\b/i,
  /\binflate\s+(?:metrics|engagement)\b/i,
];

const UNVERIFIED_CLAIM_PATTERNS: RegExp[] = [
  /\bguaranteed\s+ndis\s+(?:funding|approval)\b/i,
  /\b100%\s+wcag\s+compliant\b/i,
  /\bnursing\s+advice\b/i,
  /\bwe\s+are\s+an?\s+ndis\s+registered\b/i,
];

export type GrowthPrivacyCheckResult =
  | { ok: true }
  | { ok: false; code: string; message: string };

export function rejectSensitiveMarketingPayload(
  text: string,
): GrowthPrivacyCheckResult {
  for (const re of SENSITIVE_PATTERNS) {
    if (re.test(text)) {
      return {
        ok: false,
        code: "sensitive_payload_rejected",
        message:
          "Content appears to reference participant, healthcare, NDIS funding, or care data and cannot enter marketing systems.",
      };
    }
  }
  return { ok: true };
}

export function rejectFabricatedEngagement(
  text: string,
): GrowthPrivacyCheckResult {
  for (const re of FABRICATED_ENGAGEMENT_PATTERNS) {
    if (re.test(text)) {
      return {
        ok: false,
        code: "fabricated_engagement_rejected",
        message: "Fabricated or artificial engagement is prohibited.",
      };
    }
  }
  return { ok: true };
}

export function rejectUnverifiedServiceClaims(
  text: string,
): GrowthPrivacyCheckResult {
  for (const re of UNVERIFIED_CLAIM_PATTERNS) {
    if (re.test(text)) {
      return {
        ok: false,
        code: "unverified_service_claim",
        message:
          "Unverified service, compliance, or funding claims are prohibited in Growth content.",
      };
    }
  }
  return { ok: true };
}

export function validateGrowthContentText(
  text: string,
): GrowthPrivacyCheckResult {
  const checks = [
    rejectSensitiveMarketingPayload,
    rejectFabricatedEngagement,
    rejectUnverifiedServiceClaims,
  ];
  for (const check of checks) {
    const result = check(text);
    if (!result.ok) return result;
  }
  return { ok: true };
}

/** Growth code must not import participant/care domain modules. */
export const GROWTH_FORBIDDEN_IMPORT_PREFIXES = [
  "@/lib/care/",
  "@/lib/ndis/participant",
  "@/lib/participants/",
  "@/lib/safeguarding/",
  "@/lib/billing/",
  "@/lib/bookings/",
] as const;
