import type {
  GrowthAggregateMetric,
  GrowthBrandDto,
  GrowthChannelDto,
  GrowthContentPayload,
  GrowthMetricCapability,
  GrowthPlannerItem,
  GrowthReconcileResult,
  GrowthScheduleResult,
  MarketingProvider,
  ScheduleApprovedOptions,
} from "@/lib/growth/providers/types";

const SYNTHETIC_BRANDS: GrowthBrandDto[] = [
  {
    externalBrandId: "synthetic-mapable",
    name: "MapAble (synthetic)",
    timezone: "Australia/Sydney",
    connected: true,
    provenance: "synthetic",
  },
  {
    externalBrandId: "synthetic-adl",
    name: "Australian Disability Ltd (synthetic)",
    timezone: "Australia/Sydney",
    connected: false,
    provenance: "synthetic",
  },
];

const SYNTHETIC_CHANNELS: Record<string, GrowthChannelDto[]> = {
  "synthetic-mapable": [
    {
      externalChannelId: "synthetic-mapable-ig",
      brandExternalId: "synthetic-mapable",
      network: "instagram",
      displayName: "MapAble Instagram (synthetic)",
      connected: true,
      provenance: "synthetic",
    },
    {
      externalChannelId: "synthetic-mapable-li",
      brandExternalId: "synthetic-mapable",
      network: "linkedin",
      displayName: "MapAble LinkedIn (synthetic)",
      connected: true,
      provenance: "synthetic",
    },
  ],
  "synthetic-adl": [
    {
      externalChannelId: "synthetic-adl-fb",
      brandExternalId: "synthetic-adl",
      network: "facebook",
      displayName: "ADL Facebook (disconnected synthetic)",
      connected: false,
      provenance: "synthetic",
    },
  ],
};

const CAPABILITIES: GrowthMetricCapability[] = [
  {
    metricKey: "impressions",
    label: "Impressions",
    supported: true,
    unit: "count",
  },
  {
    metricKey: "engagements",
    label: "Engagements",
    supported: true,
    unit: "count",
  },
  {
    metricKey: "link_clicks",
    label: "Link clicks",
    supported: true,
    unit: "count",
  },
  {
    metricKey: "fabricated_engagement",
    label: "Fabricated engagement",
    supported: false,
    notes: "Never supported — policy blocked",
  },
];

export class SyntheticMarketingProvider implements MarketingProvider {
  readonly providerId = "synthetic" as const;

  async discoverBrands(): Promise<GrowthBrandDto[]> {
    return SYNTHETIC_BRANDS.map((b) => ({ ...b }));
  }

  async discoverChannels(brandExternalId: string): Promise<GrowthChannelDto[]> {
    return (SYNTHETIC_CHANNELS[brandExternalId] ?? []).map((c) => ({ ...c }));
  }

  async listMetricCapabilities(
    _brandExternalId: string,
  ): Promise<GrowthMetricCapability[]> {
    return CAPABILITIES.map((c) => ({ ...c }));
  }

  async fetchAggregateMetrics(input: {
    brandExternalId: string;
    channelExternalId?: string | null;
    metricKeys: string[];
    window: { startUtc: string; endUtc: string };
  }): Promise<GrowthAggregateMetric[]> {
    const brand = SYNTHETIC_BRANDS.find(
      (b) => b.externalBrandId === input.brandExternalId,
    );
    if (!brand) {
      return input.metricKeys.map((metricKey) => ({
        brandExternalId: input.brandExternalId,
        channelExternalId: input.channelExternalId ?? null,
        metricKey,
        value: null,
        window: input.window,
        provenance: "missing" as const,
        asOfUtc: new Date().toISOString(),
        reason: "Unknown brand",
      }));
    }
    if (!brand.connected) {
      return input.metricKeys.map((metricKey) => ({
        brandExternalId: input.brandExternalId,
        channelExternalId: input.channelExternalId ?? null,
        metricKey,
        value: null,
        window: input.window,
        provenance: "missing" as const,
        asOfUtc: new Date().toISOString(),
        reason: "Brand channels not connected",
      }));
    }

    return input.metricKeys.map((metricKey) => {
      const capability = CAPABILITIES.find((c) => c.metricKey === metricKey);
      if (!capability?.supported) {
        return {
          brandExternalId: input.brandExternalId,
          channelExternalId: input.channelExternalId ?? null,
          metricKey,
          value: null,
          window: input.window,
          provenance: "unsupported" as const,
          asOfUtc: new Date().toISOString(),
          reason: capability?.notes ?? "Unsupported metric",
        };
      }
      const seed =
        metricKey.length +
        (input.channelExternalId?.length ?? 0) +
        input.brandExternalId.length;
      return {
        brandExternalId: input.brandExternalId,
        channelExternalId: input.channelExternalId ?? null,
        metricKey,
        value: 100 + (seed % 400),
        unit: capability.unit,
        window: input.window,
        provenance: "synthetic" as const,
        asOfUtc: new Date().toISOString(),
      };
    });
  }

  async readPlanner(input: {
    brandExternalId: string;
    fromUtc: string;
    toUtc: string;
  }): Promise<GrowthPlannerItem[]> {
    if (input.brandExternalId !== "synthetic-mapable") return [];
    return [
      {
        externalPostId: "synthetic-post-1",
        brandExternalId: "synthetic-mapable",
        networks: ["instagram"],
        textPreview: "Synthetic scheduled post — not live.",
        scheduledAtUtc: input.toUtc,
        status: "scheduled",
        provenance: "synthetic",
      },
    ];
  }

  async submitDraftForReview(
    payload: GrowthContentPayload,
  ): Promise<GrowthScheduleResult> {
    return {
      ok: true,
      dryRun: true,
      externalPostId: `synthetic-draft-${payload.brandExternalId}`,
      status: "review",
      message: "Synthetic draft held for local review (no remote write).",
      provenance: "synthetic",
    };
  }

  async scheduleApprovedContent(
    payload: GrowthContentPayload,
    options: ScheduleApprovedOptions,
  ): Promise<GrowthScheduleResult> {
    if (!options.approvalHash) {
      return {
        ok: false,
        dryRun: true,
        status: "rejected",
        message: "Missing approval hash",
        provenance: "synthetic",
      };
    }
    return {
      ok: true,
      dryRun: true,
      externalPostId: `synthetic-scheduled-${options.approvalHash.slice(0, 8)}`,
      status: "dry_run_queued",
      message:
        "Synthetic schedule only — live publish disabled in synthetic adapter.",
      provenance: "synthetic",
    };
  }

  async reconcileExternalPost(input: {
    brandExternalId: string;
    externalPostId: string;
  }): Promise<GrowthReconcileResult> {
    return {
      externalPostId: input.externalPostId,
      remoteStatus: "synthetic_verified",
      provenance: "synthetic",
      ambiguous: false,
      message: "Synthetic reconciliation",
    };
  }
}

export function createSyntheticMarketingProvider(): MarketingProvider {
  return new SyntheticMarketingProvider();
}
