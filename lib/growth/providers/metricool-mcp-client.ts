import { growthFlagsConfig } from "@/lib/growth/config/flags";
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

export const METRICOOL_MCP_URL = "https://ai.metricool.com/mcp";

type McpEnv = Parameters<typeof growthFlagsConfig.isEnabled>[0];

/**
 * Metricool MCP client — distinct from REST.
 * Intended for assisted interactive workflows (Cursor/ChatGPT/etc.).
 * Not used by unattended cron; OAuth/token must be configured in the client.
 *
 * Official capabilities (help centre): brands, metrics (incl. connected ad
 * analytics), scheduled posts, best time, create/edit scheduled posts, create
 * posts for review. Inbox comments and Ads campaign management are NOT available
 * via MCP.
 */
export class MetricoolMcpMarketingProvider implements MarketingProvider {
  readonly providerId = "metricool_mcp" as const;

  constructor(private readonly env: McpEnv = process.env) {}

  private unavailable(
    reason: string,
  ): GrowthBrandDto[] | GrowthChannelDto[] | never {
    void reason;
    return [];
  }

  private statusReason(): string {
    if (!growthFlagsConfig.hasMcpCredentials(this.env)) {
      return "Metricool MCP credentials unavailable (METRICOOL_USER_TOKEN + METRICOOL_USER_ID) or interactive OAuth not established. MCP is for assisted workflows only.";
    }
    return "Metricool MCP is interactive — server-side unattended tool calls are not performed in v0.1. Use REST for cron or Cursor MCP for assisted ops.";
  }

  async discoverBrands(): Promise<GrowthBrandDto[]> {
    void this.unavailable;
    return [
      {
        externalBrandId: "metricool-mcp-assisted",
        name: "Metricool MCP (assisted only)",
        timezone: "Australia/Sydney",
        connected: false,
        provenance: "partial",
      },
    ];
  }

  async discoverChannels(_brandExternalId: string): Promise<GrowthChannelDto[]> {
    return [];
  }

  async listMetricCapabilities(
    _brandExternalId: string,
  ): Promise<GrowthMetricCapability[]> {
    return [
      {
        metricKey: "impressions",
        label: "Impressions",
        supported: true,
        notes: "Available via MCP in eligible clients",
      },
      {
        metricKey: "inbox_comments",
        label: "Inbox comments",
        supported: false,
        notes: "Not available through Metricool MCP",
      },
      {
        metricKey: "ads_campaign_management",
        label: "Ads campaign management",
        supported: false,
        notes: "Not available through Metricool MCP",
      },
    ];
  }

  async fetchAggregateMetrics(input: {
    brandExternalId: string;
    channelExternalId?: string | null;
    metricKeys: string[];
    window: { startUtc: string; endUtc: string };
  }): Promise<GrowthAggregateMetric[]> {
    return input.metricKeys.map((metricKey) => ({
      brandExternalId: input.brandExternalId,
      channelExternalId: input.channelExternalId ?? null,
      metricKey,
      value: null,
      window: input.window,
      provenance: "partial" as const,
      asOfUtc: new Date().toISOString(),
      reason: this.statusReason(),
    }));
  }

  async readPlanner(_input: {
    brandExternalId: string;
    fromUtc: string;
    toUtc: string;
  }): Promise<GrowthPlannerItem[]> {
    return [];
  }

  async submitDraftForReview(
    _payload: GrowthContentPayload,
  ): Promise<GrowthScheduleResult> {
    return {
      ok: false,
      dryRun: true,
      status: "held",
      message: this.statusReason(),
      provenance: "partial",
    };
  }

  async scheduleApprovedContent(
    _payload: GrowthContentPayload,
    _options: ScheduleApprovedOptions,
  ): Promise<GrowthScheduleResult> {
    return {
      ok: false,
      dryRun: true,
      status: "held",
      message:
        "MCP must not be used for unattended publish. Use REST after editorial approval with LIVE_PUBLISH.",
      provenance: "partial",
    };
  }

  async reconcileExternalPost(input: {
    brandExternalId: string;
    externalPostId: string;
  }): Promise<GrowthReconcileResult> {
    return {
      externalPostId: input.externalPostId,
      remoteStatus: "mcp_assisted_only",
      provenance: "partial",
      ambiguous: true,
      message: this.statusReason(),
    };
  }
}

export function createMetricoolMcpMarketingProvider(
  env?: McpEnv,
): MarketingProvider {
  return new MetricoolMcpMarketingProvider(env);
}

/** Connection instructions for ops docs / dashboard. */
export function metricoolMcpConnectionGuide(): {
  url: string;
  cursorConfig: Record<string, unknown>;
  notes: string[];
} {
  return {
    url: METRICOOL_MCP_URL,
    cursorConfig: {
      mcpServers: {
        "metricool-mcp": {
          url: METRICOOL_MCP_URL,
          type: "http",
        },
      },
    },
    notes: [
      "MCP works on any Metricool plan including Free.",
      "REST API requires Advanced or Custom.",
      "Do not use MCP for unattended cron.",
      "Authorize only trusted clients; MCP grants broad brand and publishing access.",
    ],
  };
}
