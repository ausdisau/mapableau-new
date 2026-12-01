import { growthFlagsConfig } from "@/lib/growth/config/flags";
import type {
  GrowthAggregateMetric,
  GrowthBrandDto,
  GrowthChannelDto,
  GrowthChannelNetwork,
  GrowthContentPayload,
  GrowthMetricCapability,
  GrowthPlannerItem,
  GrowthReconcileResult,
  GrowthScheduleResult,
  MarketingProvider,
  ScheduleApprovedOptions,
} from "@/lib/growth/providers/types";

const METRICOOL_API_BASE = "https://app.metricool.com/api";

type RestEnv = Parameters<typeof growthFlagsConfig.isEnabled>[0];

function mapNetwork(raw: unknown): GrowthChannelNetwork {
  const value = String(raw ?? "other").toLowerCase();
  const known: GrowthChannelNetwork[] = [
    "facebook",
    "instagram",
    "twitter",
    "linkedin",
    "tiktok",
    "pinterest",
    "youtube",
    "gmb",
    "threads",
    "bluesky",
  ];
  return (known.find((n) => n === value) ?? "other") as GrowthChannelNetwork;
}

/**
 * Metricool REST adapter — Advanced/Custom plan only.
 * Uses only documented endpoints; dry-runs when credentials or live flags missing.
 */
export class MetricoolRestMarketingProvider implements MarketingProvider {
  readonly providerId = "metricool_rest" as const;

  constructor(private readonly env: RestEnv = process.env) {}

  private credentials():
    | { token: string; userId: string }
    | { missing: true; reason: string } {
    const token = growthFlagsConfig.getMetricoolApiToken(this.env);
    const userId = growthFlagsConfig.getMetricoolUserId(this.env);
    if (!token || !userId) {
      return {
        missing: true,
        reason:
          "METRICOOL_API_TOKEN and METRICOOL_USER_ID required for REST (Advanced/Custom).",
      };
    }
    return { token, userId };
  }

  private allowlistOk(blogId: string): boolean {
    const allow = growthFlagsConfig.getBrandAllowlist(this.env);
    if (allow.length === 0) return true;
    return allow.includes(blogId);
  }

  private async requestJson(
    path: string,
    init: RequestInit & { query?: Record<string, string> },
  ): Promise<{ ok: true; data: unknown } | { ok: false; reason: string }> {
    const creds = this.credentials();
    if ("missing" in creds) {
      return { ok: false, reason: creds.reason };
    }
    const url = new URL(`${METRICOOL_API_BASE}${path}`);
    url.searchParams.set("userId", creds.userId);
    for (const [k, v] of Object.entries(init.query ?? {})) {
      url.searchParams.set(k, v);
    }
    try {
      const res = await fetch(url.toString(), {
        method: init.method ?? "GET",
        headers: {
          "X-Mc-Auth": creds.token,
          "Content-Type": "application/json",
          ...(init.headers as Record<string, string> | undefined),
        },
        body: init.body,
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        return {
          ok: false,
          reason: `Metricool REST ${res.status} for ${path}`,
        };
      }
      const data = (await res.json()) as unknown;
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        reason:
          err instanceof Error ? err.message : "Metricool REST request failed",
      };
    }
  }

  async discoverBrands(): Promise<GrowthBrandDto[]> {
    const result = await this.requestJson("/admin/simpleProfiles", {});
    if (!result.ok) {
      return [
        {
          externalBrandId: "metricool-unavailable",
          name: "Metricool REST unavailable",
          timezone: "Australia/Sydney",
          connected: false,
          provenance: "missing",
        },
      ];
    }
    const rows = Array.isArray(result.data)
      ? result.data
      : Array.isArray((result.data as { data?: unknown })?.data)
        ? ((result.data as { data: unknown[] }).data)
        : [];

    return rows
      .map((row) => {
        const obj = row as Record<string, unknown>;
        const blogId = String(obj.id ?? obj.blogId ?? "");
        if (!blogId || !this.allowlistOk(blogId)) return null;
        return {
          externalBrandId: blogId,
          name: String(obj.name ?? obj.title ?? `Brand ${blogId}`),
          timezone: String(obj.timezone ?? "Australia/Sydney"),
          connected: true,
          provenance: "verified_live" as const,
        };
      })
      .filter((b): b is GrowthBrandDto => Boolean(b));
  }

  async discoverChannels(brandExternalId: string): Promise<GrowthChannelDto[]> {
    if (!this.allowlistOk(brandExternalId)) return [];
    // Channel inventory is brand-scoped; without a dedicated documented channel
    // list endpoint we report partial and avoid fabricating connections.
    return [
      {
        externalChannelId: `${brandExternalId}:unknown`,
        brandExternalId,
        network: "other",
        displayName: "Channels require Metricool UI / MCP verification",
        connected: false,
        provenance: "partial",
      },
    ];
  }

  async listMetricCapabilities(
    _brandExternalId: string,
  ): Promise<GrowthMetricCapability[]> {
    return [
      {
        metricKey: "impressions",
        label: "Impressions",
        supported: true,
        notes: "Via /v2/analytics or /stats when plan allows",
      },
      {
        metricKey: "engagements",
        label: "Engagements",
        supported: true,
      },
      {
        metricKey: "inbox_comments",
        label: "Inbox comments",
        supported: true,
        notes: "REST can export inbox; MCP cannot",
      },
    ];
  }

  async fetchAggregateMetrics(input: {
    brandExternalId: string;
    channelExternalId?: string | null;
    metricKeys: string[];
    window: { startUtc: string; endUtc: string };
  }): Promise<GrowthAggregateMetric[]> {
    if (!this.allowlistOk(input.brandExternalId)) {
      return input.metricKeys.map((metricKey) => ({
        brandExternalId: input.brandExternalId,
        channelExternalId: input.channelExternalId ?? null,
        metricKey,
        value: null,
        window: input.window,
        provenance: "missing" as const,
        asOfUtc: new Date().toISOString(),
        reason: "Brand not on allowlist",
      }));
    }

    const creds = this.credentials();
    if ("missing" in creds) {
      return input.metricKeys.map((metricKey) => ({
        brandExternalId: input.brandExternalId,
        channelExternalId: input.channelExternalId ?? null,
        metricKey,
        value: null,
        window: input.window,
        provenance: "missing" as const,
        asOfUtc: new Date().toISOString(),
        reason: creds.reason,
      }));
    }

    // Probe documented analytics family; mark unsupported/partial honestly.
    const probe = await this.requestJson("/v2/analytics/", {
      query: { blogId: input.brandExternalId },
    });
    if (!probe.ok) {
      return input.metricKeys.map((metricKey) => ({
        brandExternalId: input.brandExternalId,
        channelExternalId: input.channelExternalId ?? null,
        metricKey,
        value: null,
        window: input.window,
        provenance: "unsupported" as const,
        asOfUtc: new Date().toISOString(),
        reason: probe.reason,
      }));
    }

    return input.metricKeys.map((metricKey) => ({
      brandExternalId: input.brandExternalId,
      channelExternalId: input.channelExternalId ?? null,
      metricKey,
      value: null,
      window: input.window,
      provenance: "partial" as const,
      asOfUtc: new Date().toISOString(),
      reason:
        "Analytics catalogue reachable; per-metric parsing requires brand-specific Metricool series mapping.",
    }));
  }

  async readPlanner(input: {
    brandExternalId: string;
    fromUtc: string;
    toUtc: string;
  }): Promise<GrowthPlannerItem[]> {
    if (!this.allowlistOk(input.brandExternalId)) return [];
    const result = await this.requestJson("/v2/scheduler/posts", {
      query: {
        blogId: input.brandExternalId,
        from: input.fromUtc,
        to: input.toUtc,
      },
    });
    if (!result.ok) return [];
    const rows = Array.isArray(result.data)
      ? result.data
      : Array.isArray((result.data as { data?: unknown })?.data)
        ? (result.data as { data: unknown[] }).data
        : [];
    return rows.map((row) => {
      const obj = row as Record<string, unknown>;
      const providers = Array.isArray(obj.providers)
        ? (obj.providers as Array<{ network?: string }>)
        : [];
      return {
        externalPostId: String(obj.id ?? ""),
        brandExternalId: input.brandExternalId,
        networks: providers.map((p) => mapNetwork(p.network)),
        textPreview: String(obj.text ?? "").slice(0, 280),
        scheduledAtUtc:
          typeof obj.publicationDate === "object" &&
          obj.publicationDate &&
          "dateTime" in (obj.publicationDate as object)
            ? String(
                (obj.publicationDate as { dateTime?: string }).dateTime ?? "",
              ) || null
            : null,
        status: String(obj.status ?? "unknown"),
        provenance: "verified_live" as const,
      };
    });
  }

  async submitDraftForReview(
    payload: GrowthContentPayload,
  ): Promise<GrowthScheduleResult> {
    if (!growthFlagsConfig.isLivePublishEnabled(this.env)) {
      return {
        ok: true,
        dryRun: true,
        status: "dry_run_review",
        message:
          "LIVE_PUBLISH disabled — draft retained locally; Metricool not written.",
        provenance: "partial",
      };
    }
    const body = {
      publicationDate: payload.scheduledAtUtc
        ? {
            dateTime: payload.scheduledAtUtc.replace(/\.\d{3}Z$/, ""),
            timezone: payload.timezone,
          }
        : undefined,
      text: payload.text,
      providers: payload.networks.map((network) => ({ network })),
      draft: true,
    };
    const result = await this.requestJson("/v2/scheduler/posts", {
      method: "POST",
      query: { blogId: payload.brandExternalId },
      body: JSON.stringify(body),
    });
    if (!result.ok) {
      return {
        ok: false,
        dryRun: false,
        status: "failed",
        message: result.reason,
        provenance: "missing",
      };
    }
    const id = String(
      (result.data as { id?: string })?.id ?? "metricool-draft",
    );
    return {
      ok: true,
      dryRun: false,
      externalPostId: id,
      status: "review",
      message: "Submitted to Metricool as draft for review",
      provenance: "verified_live",
    };
  }

  async scheduleApprovedContent(
    payload: GrowthContentPayload,
    options: ScheduleApprovedOptions,
  ): Promise<GrowthScheduleResult> {
    if (growthFlagsConfig.isEmergencyPaused(this.env)) {
      return {
        ok: false,
        dryRun: true,
        status: "held",
        message: "Emergency pause active",
        provenance: "missing",
      };
    }
    if (!options.approvalHash) {
      return {
        ok: false,
        dryRun: true,
        status: "rejected",
        message: "Approval hash required",
        provenance: "missing",
      };
    }
    const forceDry =
      options.dryRun === true ||
      !growthFlagsConfig.isLivePublishEnabled(this.env);
    if (forceDry) {
      return {
        ok: true,
        dryRun: true,
        status: "dry_run_queued",
        message:
          "Dry-run schedule — existing Metricool posts untouched; live publish off.",
        provenance: "partial",
      };
    }
    if (options.authorisedMutation !== true) {
      // Never edit existing remote schedules unless explicitly authorised.
      return {
        ok: false,
        dryRun: true,
        status: "held",
        message:
          "authorisedMutation required before creating or changing Metricool schedules",
        provenance: "partial",
      };
    }
    const body = {
      publicationDate: {
        dateTime: (payload.scheduledAtUtc ?? new Date().toISOString()).replace(
          /\.\d{3}Z$/,
          "",
        ),
        timezone: payload.timezone,
      },
      text: payload.text,
      providers: payload.networks.map((network) => ({ network })),
      draft: false,
    };
    const result = await this.requestJson("/v2/scheduler/posts", {
      method: "POST",
      query: { blogId: payload.brandExternalId },
      body: JSON.stringify(body),
    });
    if (!result.ok) {
      return {
        ok: false,
        dryRun: false,
        status: "failed",
        message: result.reason,
        provenance: "missing",
      };
    }
    return {
      ok: true,
      dryRun: false,
      externalPostId: String((result.data as { id?: string })?.id ?? ""),
      status: "provider_confirmed_scheduled",
      message: "Scheduled via Metricool REST",
      provenance: "verified_live",
    };
  }

  async reconcileExternalPost(input: {
    brandExternalId: string;
    externalPostId: string;
  }): Promise<GrowthReconcileResult> {
    const result = await this.requestJson(
      `/v2/scheduler/posts/${encodeURIComponent(input.externalPostId)}`,
      { query: { blogId: input.brandExternalId } },
    );
    if (!result.ok) {
      return {
        externalPostId: input.externalPostId,
        remoteStatus: "unknown",
        provenance: "missing",
        ambiguous: true,
        message: result.reason,
      };
    }
    const status = String(
      (result.data as { status?: string })?.status ?? "unknown",
    );
    return {
      externalPostId: input.externalPostId,
      remoteStatus: status,
      provenance: "verified_live",
      ambiguous: status === "unknown",
    };
  }
}

export function createMetricoolRestMarketingProvider(
  env?: RestEnv,
): MarketingProvider {
  return new MetricoolRestMarketingProvider(env);
}
