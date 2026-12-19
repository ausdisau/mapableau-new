/**
 * MapAble NDIS evidence SDK.
 *
 * One place to ask "what do we know about this NDIS fact, how sure are we, and
 * where did it come from?" Every answer is evidence for the readiness ledger,
 * never a decision. See docs/integrations/NDIS_EVIDENCE_SDK.md.
 */
import type { NdiaGatewayEnv } from "@/lib/ndis/api-gateway/ndia-gateway-contract";

import {
  createBlockedNdiaAdapter,
  createSyntheticNdiaAdapter,
  requireConsent,
  type NdiaPorts,
  type ProductInfo,
  type SyntheticNdiaFixture,
} from "./ndia";
import { NDIS_SOURCES } from "./sources";

export * from "./evidence";
export * from "./ndia";
export * from "./register";
export * from "./screening";
export * from "./sources";

export type NdisEvidenceSdk = {
  ndia: NdiaPorts;
  sources: typeof NDIS_SOURCES;
};

/**
 * Production gets the blocked NDIA adapter, always behind the consent guard.
 * Tests and demos may pass synthetic fixtures; they are ignored in production.
 */
export function createNdisEvidenceSdk(
  options: {
    env?: NdiaGatewayEnv;
    synthetic?: {
      participants: Record<string, SyntheticNdiaFixture>;
      products?: Record<string, ProductInfo & { observedAt: string }>;
    };
  } = {},
): NdisEvidenceSdk {
  const env = options.env ?? process.env;
  const adapter =
    options.synthetic && env.NODE_ENV !== "production"
      ? createSyntheticNdiaAdapter(options.synthetic.participants, options.synthetic.products, env)
      : createBlockedNdiaAdapter(env);
  return { ndia: requireConsent(adapter), sources: NDIS_SOURCES };
}
