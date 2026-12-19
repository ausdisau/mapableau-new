/**
 * NDIA participant and product ports.
 *
 * The value shapes below are what MapAble's ledger needs. They are NOT NDIA
 * response schemas: those arrive only in the Digital Partnership Office
 * technical pack, and mapping from them belongs in an authorised adapter built
 * after human go/no-go (docs/integrations/NDIA_ADAPTER_SECURITY_ADR.md).
 *
 * Until then every NDIA port answers "unknown" and transmits nothing.
 */
import {
  getNdiaGatewayReadiness,
  type NdiaGatewayEnv,
} from "@/lib/ndis/api-gateway/ndia-gateway-contract";

import { applyFreshness, unknownEvidence, type NdisEvidence } from "./evidence";
import type { NdisSourceId } from "./sources";

export type PlanType = "pace" | "existing";

export type CategoryBudget = {
  supportCategoryCode: string;
  allocatedAUD: number;
  remainingAUD: number;
  /** Plan-managed categories only; the NDIA limits budget views by role. */
  managedBy: "plan_managed";
};

export type ProductInfo = {
  itemNumber: string;
  unitOfMeasure: string;
  validFrom: string;
  validTo: string | null;
};

/** A stored, purpose-bound consent record that allows this read. */
export type ParticipantReadConsent = { consentId: string };

export type ParticipantRead = {
  /** MapAble participant id. Never an NDIS number in logs or notes. */
  participantId: string;
  consent: ParticipantReadConsent | null;
};

export interface NdiaPorts {
  getPlanType(read: ParticipantRead): Promise<NdisEvidence<PlanType>>;
  getPlanGoals(read: ParticipantRead): Promise<NdisEvidence<string[]>>;
  getCategoryBudget(
    read: ParticipantRead & { supportCategoryCode: string },
  ): Promise<NdisEvidence<CategoryBudget>>;
  getProduct(itemNumber: string): Promise<NdisEvidence<ProductInfo>>;
}

const NO_CONSENT_NOTE =
  "No stored consent allows MapAble to read this from the NDIA, so it is unknown.";

function blockedNote(env: NdiaGatewayEnv): string {
  const readiness = getNdiaGatewayReadiness(env);
  return `MapAble has no approved NDIA API access, so this is unknown. ${readiness.blockers[0] ?? ""}`.trim();
}

/** The only NDIA adapter that exists: it never transmits. */
export function createBlockedNdiaAdapter(env: NdiaGatewayEnv = process.env): NdiaPorts {
  const blocked = <T>(source: NdisSourceId) => async (): Promise<NdisEvidence<T>> =>
    unknownEvidence<T>(source, blockedNote(env));
  return {
    getPlanType: blocked<PlanType>("ndia_plan_type"),
    getPlanGoals: blocked<string[]>("ndia_plan"),
    getCategoryBudget: blocked<CategoryBudget>("ndia_budget"),
    getProduct: blocked<ProductInfo>("ndia_products"),
  };
}

export type SyntheticNdiaFixture = {
  observedAt: string;
  planType?: PlanType;
  goals?: string[];
  budgets?: Record<string, Omit<CategoryBudget, "supportCategoryCode" | "managedBy">>;
};

/**
 * Fixtures for demos and tests. Only ids starting "demo_", never in production,
 * and always flagged synthetic so nothing downstream treats them as real.
 */
export function createSyntheticNdiaAdapter(
  fixtures: Record<string, SyntheticNdiaFixture>,
  products: Record<string, ProductInfo & { observedAt: string }> = {},
  env: NdiaGatewayEnv = process.env,
): NdiaPorts {
  const usable = (participantId: string) =>
    env.NODE_ENV !== "production" && participantId.startsWith("demo_")
      ? fixtures[participantId]
      : undefined;
  const found = <T>(source: NdisSourceId, value: T, observedAt: string, consentId: string | null) =>
    applyFreshness<T>({
      source,
      value,
      state: "declared",
      observedAt,
      consentId,
      synthetic: true,
      note: "Synthetic fixture, not NDIA data.",
    });
  const missing = <T>(source: NdisSourceId) =>
    unknownEvidence<T>(source, "No synthetic fixture for this id.");

  return {
    async getPlanType(read) {
      const fixture = usable(read.participantId);
      return fixture?.planType
        ? found("ndia_plan_type", fixture.planType, fixture.observedAt, read.consent?.consentId ?? null)
        : missing("ndia_plan_type");
    },
    async getPlanGoals(read) {
      const fixture = usable(read.participantId);
      return fixture?.goals
        ? found("ndia_plan", fixture.goals, fixture.observedAt, read.consent?.consentId ?? null)
        : missing("ndia_plan");
    },
    async getCategoryBudget(read) {
      const budget = usable(read.participantId)?.budgets?.[read.supportCategoryCode];
      const fixture = usable(read.participantId);
      return budget && fixture
        ? found<CategoryBudget>(
            "ndia_budget",
            { ...budget, supportCategoryCode: read.supportCategoryCode, managedBy: "plan_managed" },
            fixture.observedAt,
            read.consent?.consentId ?? null,
          )
        : missing("ndia_budget");
    },
    async getProduct(itemNumber) {
      const product = env.NODE_ENV !== "production" ? products[itemNumber] : undefined;
      if (!product) return missing("ndia_products");
      const { observedAt, ...info } = product;
      return found("ndia_products", info, observedAt, null);
    },
  };
}

/**
 * Wraps any adapter so participant data is never read without stored consent.
 * Product lookups are not participant data and pass through.
 */
export function requireConsent(ports: NdiaPorts): NdiaPorts {
  return {
    async getPlanType(read) {
      return read.consent ? ports.getPlanType(read) : unknownEvidence("ndia_plan_type", NO_CONSENT_NOTE);
    },
    async getPlanGoals(read) {
      return read.consent ? ports.getPlanGoals(read) : unknownEvidence("ndia_plan", NO_CONSENT_NOTE);
    },
    async getCategoryBudget(read) {
      return read.consent
        ? ports.getCategoryBudget(read)
        : unknownEvidence("ndia_budget", NO_CONSENT_NOTE);
    },
    getProduct: (itemNumber) => ports.getProduct(itemNumber),
  };
}
