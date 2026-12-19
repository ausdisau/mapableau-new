import { rotateBySeed, stableHash } from "@/lib/fairness/rotation";
import type { SupportNeedsLifeAreaId } from "@/lib/intake/support-needs-assessor";
import { auditSupportIntelligence } from "@/lib/support-intelligence/audit";
import {
  hardDenyOperationalActions,
  isCapabilityEnabled,
  supportIntelligenceFlags,
} from "@/lib/support-intelligence/config/feature-flags";
import { lookupRegulatoryEvidence } from "@/lib/support-intelligence/regulatory/gateway";
import { DOMAIN_SERVICE_HINTS, type SnaPrepared } from "@/lib/support-intelligence/sna/snapshot";
import { mapServicesToTaxonomy } from "@/lib/support-intelligence/spider/taxonomy";
import type { SpiderProviderRecord } from "@/lib/support-intelligence/spider/types";
import type {
  ExplainableMatchCandidate,
  HumanReviewReason,
  NeedLedgerEntry,
  SupportIntelligenceDenied,
} from "@/lib/support-intelligence/types";

export type SmaCandidateSource = {
  record: SpiderProviderRecord;
  directoryActive?: unknown;
  sourceDate?: string | null;
  /** Org hard-eligibility from MapAble onboarding (optional). */
  orgEligible?: boolean;
};

/** "rotate" is the fair default; "service_overlap" only when the participant asks for it. */
export type SmaOrdering = "rotate" | "service_overlap";

export type SmaEssentialExclusions = {
  /** The directory lists services, but none that meets an essential need. */
  essential_need_not_listed: number;
  /** The directory lists no services, so an essential need cannot be checked. */
  essential_need_unknown: number;
};

export type SmaMatchResult =
  | {
      ok: true;
      candidates: ExplainableMatchCandidate[];
      operationalActions: ReturnType<typeof hardDenyOperationalActions>;
      eligibilityBlockedCount: number;
      essentialExclusions: SmaEssentialExclusions;
      /** The participant's essential needs, kept unchanged whatever the outcome. */
      requirementsKept: SupportNeedsLifeAreaId[];
      noSafeMatch: boolean;
      ordering: { method: SmaOrdering; explanation: string };
    }
  | SupportIntelligenceDenied;

function preferenceScore(
  record: SpiderProviderRecord,
  serviceHints: string[],
): number {
  if (serviceHints.length === 0) return 0.5;
  const tax = mapServicesToTaxonomy(record.services);
  const mapped = new Set(
    tax.mapped.filter((m) => m.slug).map((m) => m.slug as string),
  );
  let hits = 0;
  for (const hint of serviceHints) {
    if (mapped.has(hint)) hits += 1;
  }
  return hits / serviceHints.length;
}

/** Answers each essential need from what the directory record declares. */
function essentialNeedLedger(
  record: SpiderProviderRecord,
  mappedSlugs: Set<string>,
  essentialAreas: SupportNeedsLifeAreaId[],
): NeedLedgerEntry[] {
  return essentialAreas.map((area) => {
    if (record.services.length === 0) {
      return {
        need: area,
        known: true,
        met: "unknown",
        evidence: "unknown",
        note: "The directory lists no services for this provider, so this need cannot be checked.",
      };
    }
    const listed = DOMAIN_SERVICE_HINTS[area].some((hint) => mappedSlugs.has(hint));
    return {
      need: area,
      known: true,
      met: listed ? "yes" : "no",
      evidence: "declared",
      note: listed
        ? "The provider's directory listing declares a matching service. Confirm directly."
        : "The provider's directory listing does not declare a matching service.",
    };
  });
}

const ORDERING_EXPLANATION: Record<SmaOrdering, string> = {
  rotate:
    "Listed in an order that changes each day, so no provider is always first. Position is not a recommendation.",
  service_overlap:
    "Listed by how many of your self-reported support areas each directory listing declares, because you chose that order. Position is not a recommendation.",
};

/**
 * Service Matching Algorithm — mandatory eligibility gates, then the participant's
 * essential needs as hard filters, then a display order the participant controls.
 * Commercial influence is excluded: no paid boost fields exist on the ranking path.
 */
export async function runServiceMatching(input: {
  sna: Extract<SnaPrepared, { ok: true }>;
  sources: SmaCandidateSource[];
  actorUserId?: string | null;
  consentWithdrawn?: boolean;
  /** Needs that every shown provider must declare. Never relaxed to produce a match. */
  essentialAreas?: SupportNeedsLifeAreaId[];
  ordering?: SmaOrdering;
  /** Seeds the daily rotation; defaults to the participant id. */
  orderingSeed?: string;
}): Promise<SmaMatchResult> {
  if (!isCapabilityEnabled("sma")) {
    return {
      ok: false,
      reasonCode: supportIntelligenceFlags.killSwitch
        ? "kill_switch"
        : "capability_disabled",
      message: "Service Matching Algorithm is disabled (fail-closed).",
    };
  }

  if (input.consentWithdrawn) {
    await auditSupportIntelligence({
      action: "support_intel.consent.blocked",
      actorUserId: input.actorUserId,
      participantId: input.sna.matchInput.participantId,
      entityType: "SmaMatch",
      metadata: { reason: "consent_withdrawn" },
    });
    return {
      ok: false,
      reasonCode: "consent_withdrawn",
      message: "Consent withdrawn — matching denied.",
    };
  }

  const essentialAreas = [...new Set(input.essentialAreas ?? [])];
  const essentialExclusions: SmaEssentialExclusions = {
    essential_need_not_listed: 0,
    essential_need_unknown: 0,
  };
  const eligible: ExplainableMatchCandidate[] = [];
  let eligibilityBlockedCount = 0;

  for (const source of input.sources) {
    const record = source.record;
    const reviewReasons: HumanReviewReason[] = [];

    // --- Mandatory eligibility gates (before preference) ---
    if (record.isDemo) {
      eligibilityBlockedCount += 1;
      continue;
    }
    if (source.orgEligible === false) {
      eligibilityBlockedCount += 1;
      await auditSupportIntelligence({
        action: "support_intel.sma.eligibility_blocked",
        actorUserId: input.actorUserId,
        participantId: input.sna.matchInput.participantId,
        entityType: "SpiderProviderRecord",
        entityId: record.sourceId,
        metadata: { reason: "org_not_eligible" },
      });
      continue;
    }

    const reg = await lookupRegulatoryEvidence({
      abn: record.abn,
      providerName: record.providerName,
      directoryActive: source.directoryActive ?? record.raw.Active,
      sourceDate: source.sourceDate,
      actorUserId: input.actorUserId,
    });

    if (!reg.ok) {
      // Regulatory gateway off → treat registration as unknown, still allow
      // discovery-only ranking with human review for complex cases.
      reviewReasons.push("uncertain_entity_match");
    } else {
      if (reg.humanReviewRequired) {
        reviewReasons.push(...reg.humanReviewReasons);
      }
      if (reg.registration === "conflict") {
        // Conflict: never enter preference ranking as a recommended match.
        eligibilityBlockedCount += 1;
        continue;
      }
    }

    // --- Participant's essential needs (hard filters, never softened) ---
    const tax = mapServicesToTaxonomy(record.services);
    const mappedSlugs = new Set(
      tax.mapped.filter((m) => m.slug).map((m) => m.slug as string),
    );
    const needs = essentialNeedLedger(record, mappedSlugs, essentialAreas);
    if (needs.some((need) => need.met === "no")) {
      essentialExclusions.essential_need_not_listed += 1;
      continue;
    }
    if (needs.some((need) => need.met === "unknown")) {
      essentialExclusions.essential_need_unknown += 1;
      continue;
    }

    if (input.sna.complexSupport) {
      reviewReasons.push("complex_support_requirement");
    }

    const pref = preferenceScore(record, input.sna.requiredServiceHints);
    const confirmed: string[] = [];
    const unknown: string[] = [
      "live_commission_registration",
      "worker_screening",
      "current_vacancies",
      "access_fit",
    ];
    const needsChecking: string[] = [
      "Confirm current registration on the NDIS Commission Provider Register",
    ];

    if (record.services.length > 0) {
      confirmed.push(`Declared services in directory: ${record.services.join(", ")}`);
    } else {
      unknown.push("declared_services");
    }

    if (record.state) confirmed.push(`State in directory: ${record.state}`);

    if (tax.unknown.length > 0) {
      unknown.push(`unmapped_service_labels:${tax.unknown.join("|")}`);
    }
    if (needs.length > 0) {
      needsChecking.push("Confirm each essential need directly; directory listings are self-declared");
    }

    eligible.push({
      candidateId: `sma:${record.sourceId}`,
      entityKind: "provider_outlet",
      entityId: record.sourceId,
      title: record.providerName,
      eligibilityPassed: true,
      preferenceScore: pref,
      displayRank: null,
      needs,
      explanation: {
        whyMayWork:
          needs.length > 0
            ? "The directory listing declares a service for each need you marked essential."
            : pref > 0
              ? "Directory-declared services overlap with your self-reported support areas."
              : "Listed in the local directory for your region; service overlap is unknown.",
        confirmed,
        unknown,
        needsChecking,
        whoMustConfirm:
          "You (and any authorised supporter) must confirm fit; MapAble does not approve funding or NDIS eligibility.",
      },
      claims:
        reg.ok
          ? reg.claims
          : [
              {
                field: "commission_registration",
                value: null,
                state: "unknown",
                note: "Regulatory gateway unavailable — registration unknown.",
              },
            ],
      humanReviewRequired: reviewReasons.length > 0,
      humanReviewReasons: reviewReasons,
      provenance: [
        input.sna.provenance,
        ...(reg.ok ? reg.provenance : []),
      ],
    });
  }

  // Display order among candidates that passed every gate: the participant's choice.
  const method: SmaOrdering = input.ordering ?? "rotate";
  const seed = input.orderingSeed ?? input.sna.matchInput.participantId;
  const ordered =
    method === "service_overlap"
      ? [...eligible].sort(
          (a, b) =>
            (b.preferenceScore ?? 0) - (a.preferenceScore ?? 0) ||
            stableHash(`${seed}:${a.candidateId}`) - stableHash(`${seed}:${b.candidateId}`),
        )
      : rotateBySeed(eligible, (candidate) => candidate.candidateId, seed);
  ordered.forEach((candidate, index) => {
    candidate.displayRank = index + 1;
  });

  await auditSupportIntelligence({
    action: "support_intel.sma.match_run",
    actorUserId: input.actorUserId,
    participantId: input.sna.matchInput.participantId,
    entityType: "SmaMatch",
    metadata: {
      candidateCount: ordered.length,
      eligibilityBlockedCount,
      essentialAreaCount: essentialAreas.length,
      essentialExclusions,
      ordering: method,
      complexSupport: input.sna.complexSupport,
    },
  });

  return {
    ok: true,
    candidates: ordered,
    operationalActions: hardDenyOperationalActions(),
    eligibilityBlockedCount,
    essentialExclusions,
    requirementsKept: essentialAreas,
    noSafeMatch: ordered.length === 0,
    ordering: { method, explanation: ORDERING_EXPLANATION[method] },
  };
}
