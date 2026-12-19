/**
 * Where each NDIS fact can come from, and how MapAble may reach it today.
 *
 * Facts here come from public NDIA and NDIS Commission pages (December 2026).
 * Freshness windows are MapAble defaults, not NDIA rules: review them with the
 * safeguarding lead.
 */
export type NdisSourceId =
  | "ndia_plan"
  | "ndia_budget"
  | "ndia_plan_type"
  | "ndia_products"
  | "my_provider"
  | "commission_register"
  | "commission_transitional_register"
  | "worker_screening"
  | "pricing_schedule";

export type NdisReachedBy =
  /** NDIA APIs: Digital Partnership Program only; blocked here (ADR-002). */
  | "ndia_api"
  /** A file the agency publishes for download. */
  | "public_file"
  /** A public search a person runs; MapAble records the check. */
  | "public_search"
  /** A government portal with no API; a person checks and MapAble records it. */
  | "portal_only"
  /** A record kept in MapAble, declared by a person or provider. */
  | "mapable_record";

export type NdisSource = {
  id: NdisSourceId;
  name: string;
  owner: "NDIA" | "NDIS Commission" | "MapAble";
  reachedBy: NdisReachedBy;
  /** Participant data: never read without stored, purpose-bound consent. */
  participantData: boolean;
  maxAgeDays: number;
  officialUrl: string;
};

const PACE_TECHNICAL_DOC = "https://www.ndis.gov.au/media/8000/download";

export const NDIS_SOURCES: Record<NdisSourceId, NdisSource> = {
  ndia_plan: {
    id: "ndia_plan",
    name: "NDIA Plan API v4.0",
    owner: "NDIA",
    reachedBy: "ndia_api",
    participantData: true,
    maxAgeDays: 7,
    officialUrl: PACE_TECHNICAL_DOC,
  },
  ndia_budget: {
    id: "ndia_budget",
    name: "NDIA Budget API v4.0",
    owner: "NDIA",
    reachedBy: "ndia_api",
    participantData: true,
    maxAgeDays: 1,
    officialUrl: PACE_TECHNICAL_DOC,
  },
  ndia_plan_type: {
    id: "ndia_plan_type",
    name: "NDIA Determine Participant Plan v4.0",
    owner: "NDIA",
    reachedBy: "ndia_api",
    participantData: true,
    maxAgeDays: 7,
    officialUrl: PACE_TECHNICAL_DOC,
  },
  ndia_products: {
    id: "ndia_products",
    name: "NDIS Products v3.0",
    owner: "NDIA",
    reachedBy: "ndia_api",
    participantData: false,
    maxAgeDays: 30,
    officialUrl: PACE_TECHNICAL_DOC,
  },
  my_provider: {
    id: "my_provider",
    name: "My Provider endorsement",
    owner: "MapAble",
    reachedBy: "mapable_record",
    participantData: true,
    maxAgeDays: 7,
    officialUrl: PACE_TECHNICAL_DOC,
  },
  commission_register: {
    id: "commission_register",
    name: "NDIS Commission Provider Register (search)",
    owner: "NDIS Commission",
    reachedBy: "public_search",
    participantData: false,
    maxAgeDays: 30,
    officialUrl: "https://www.ndiscommission.gov.au/provider-registration/find-registered-provider",
  },
  commission_transitional_register: {
    id: "commission_transitional_register",
    name: "NDIS Provider Register (Part 3): unregistered transitional providers",
    owner: "NDIS Commission",
    reachedBy: "public_file",
    participantData: false,
    maxAgeDays: 7,
    officialUrl: "https://www.ndiscommission.gov.au/provider-registration/find-registered-provider",
  },
  worker_screening: {
    id: "worker_screening",
    name: "NDIS Worker Screening Database",
    owner: "NDIS Commission",
    reachedBy: "portal_only",
    participantData: false,
    maxAgeDays: 30,
    officialUrl: "https://www.ndiscommission.gov.au/request-access-ndis-worker-screening-database",
  },
  pricing_schedule: {
    id: "pricing_schedule",
    name: "NDIS pricing schedule and support catalogue",
    owner: "NDIA",
    reachedBy: "public_file",
    participantData: false,
    maxAgeDays: 30,
    officialUrl: "https://www.ndis.gov.au/providers/pricing-and-payments/pricing/pricing-arrangements",
  },
};
