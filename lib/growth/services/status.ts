import { growthFlagsConfig } from "@/lib/growth/config/flags";
import { describeProviderResolution } from "@/lib/growth/providers/factory";
import { metricoolMcpConnectionGuide } from "@/lib/growth/providers/metricool-mcp-client";
import { prisma } from "@/lib/prisma";

export type GrowthDashboardStatus = {
  enabled: boolean;
  emergencyPaused: boolean;
  cronEnabled: boolean;
  livePublishEnabled: boolean;
  adSpendEnabled: boolean;
  provider: ReturnType<typeof describeProviderResolution>;
  restCredentialsConfigured: boolean;
  mcpCredentialsConfigured: boolean;
  mcpGuide: ReturnType<typeof metricoolMcpConnectionGuide>;
  brands: Array<{
    id: string;
    externalBrandId: string;
    name: string;
    connected: boolean;
    channelCount: number;
  }>;
  recentSnapshots: Array<{
    id: string;
    metricKey: string;
    value: number | null;
    provenance: string;
    asOfUtc: string;
    brandName: string;
  }>;
  drafts: Array<{
    id: string;
    state: string;
    textPreview: string;
    brandName: string;
    contentHash: string;
  }>;
  experiments: Array<{
    id: string;
    name: string;
    status: string;
    brandName: string;
  }>;
  approvals: Array<{
    id: string;
    draftId: string;
    contentHash: string;
    approvedByUserId: string;
    createdAt: string;
    revokedAt: string | null;
  }>;
  auditEvents: Array<{
    id: string;
    action: string;
    createdAt: string;
    detailJson: unknown;
  }>;
  dbAvailable: boolean;
};

export async function getGrowthDashboardStatus(): Promise<GrowthDashboardStatus> {
  const base = {
    enabled: growthFlagsConfig.isEnabled(),
    emergencyPaused: growthFlagsConfig.isEmergencyPaused(),
    cronEnabled: growthFlagsConfig.isCronEnabled(),
    livePublishEnabled: growthFlagsConfig.isLivePublishEnabled(),
    adSpendEnabled: growthFlagsConfig.isAdSpendEnabled(),
    provider: describeProviderResolution(),
    restCredentialsConfigured: growthFlagsConfig.hasRestCredentials(),
    mcpCredentialsConfigured: growthFlagsConfig.hasMcpCredentials(),
    mcpGuide: metricoolMcpConnectionGuide(),
  };

  try {
    const [brands, snapshots, drafts, experiments, approvals, auditEvents] =
      await Promise.all([
        prisma.growthBrand.findMany({
          include: { _count: { select: { channels: true } } },
          orderBy: { name: "asc" },
          take: 50,
        }),
        prisma.growthMetricSnapshot.findMany({
          include: { metric: true, brand: true },
          orderBy: { asOfUtc: "desc" },
          take: 20,
        }),
        prisma.growthContentDraft.findMany({
          include: { brand: true },
          orderBy: { updatedAt: "desc" },
          take: 30,
        }),
        prisma.growthExperiment.findMany({
          include: { brand: true },
          orderBy: { updatedAt: "desc" },
          take: 20,
        }),
        prisma.growthApproval.findMany({
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
        prisma.growthAuditEvent.findMany({
          orderBy: { createdAt: "desc" },
          take: 40,
        }),
      ]);

    return {
      ...base,
      brands: brands.map((b) => ({
        id: b.id,
        externalBrandId: b.externalBrandId,
        name: b.name,
        connected: b.connected,
        channelCount: b._count.channels,
      })),
      recentSnapshots: snapshots.map((s) => ({
        id: s.id,
        metricKey: s.metric.metricKey,
        value: s.value,
        provenance: s.provenance,
        asOfUtc: s.asOfUtc.toISOString(),
        brandName: s.brand.name,
      })),
      drafts: drafts.map((d) => ({
        id: d.id,
        state: d.state,
        textPreview: d.text.slice(0, 160),
        brandName: d.brand.name,
        contentHash: d.contentHash,
      })),
      experiments: experiments.map((e) => ({
        id: e.id,
        name: e.name,
        status: e.status,
        brandName: e.brand.name,
      })),
      approvals: approvals.map((a) => ({
        id: a.id,
        draftId: a.draftId,
        contentHash: a.contentHash,
        approvedByUserId: a.approvedByUserId,
        createdAt: a.createdAt.toISOString(),
        revokedAt: a.revokedAt?.toISOString() ?? null,
      })),
      auditEvents: auditEvents.map((e) => ({
        id: e.id,
        action: e.action,
        createdAt: e.createdAt.toISOString(),
        detailJson: e.detailJson,
      })),
      dbAvailable: true,
    };
  } catch {
    return {
      ...base,
      brands: [],
      recentSnapshots: [],
      drafts: [],
      experiments: [],
      approvals: [],
      auditEvents: [],
      dbAvailable: false,
    };
  }
}
