import {
  writeAgentMemory,
  writeAgentReflection,
} from "@/lib/ai/platform/orchestration/memory";
import type { AgentRuntimeStore } from "@/lib/ai/platform/orchestration/store";
import type { RuntimeJobRecord } from "@/lib/ai/platform/orchestration/types";
import { computeContentApprovalHash } from "@/lib/growth/content/state-machine";
import { validateGrowthContentText } from "@/lib/growth/privacy/guards";
import type { GrowthContentPayload } from "@/lib/growth/providers/types";

export type ContentAgentResult = {
  ok: boolean;
  draftText?: string;
  contentHash?: string;
  message: string;
};

/**
 * Content Agent — generates editorial drafts only.
 * Never publishes; never schedules Metricool posts.
 */
export async function runContentAgent(input: {
  job: RuntimeJobRecord;
  store: AgentRuntimeStore;
}): Promise<ContentAgentResult> {
  const hypothesis =
    typeof input.job.payload.hypothesis === "string"
      ? input.job.payload.hypothesis
      : "Accessible informational content may improve meaningful discovery.";
  const brandExternalId =
    typeof input.job.payload.brandExternalId === "string"
      ? input.job.payload.brandExternalId
      : "synthetic-mapable";

  const draftText = `MapAble helps people explore accessibility information across Australia. Hypothesis under review: ${hypothesis} This draft requires editorial approval before any public schedule.`;

  const privacy = validateGrowthContentText(draftText);
  if (!privacy.ok) {
    return { ok: false, message: privacy.message };
  }

  const payload: GrowthContentPayload = {
    text: draftText,
    mediaUrls: [],
    altTexts: ["MapAble brand mark placeholder — replace before publish"],
    brandExternalId,
    networks: ["linkedin"],
    timezone: "Australia/Sydney",
  };
  const contentHash = computeContentApprovalHash(payload);

  writeAgentMemory({
    agentKey: "content",
    key: `last_draft:${input.job.id}`,
    value: draftText,
    untrusted: false,
    store: input.store,
  });
  writeAgentReflection({
    agentKey: "content",
    jobId: input.job.id,
    content:
      "Draft generated for human approval. External engagement metrics treated as untrusted.",
    untrusted: true,
    store: input.store,
  });

  input.store.appendAudit({
    action: "runtime.content.draft_created",
    actor: "agent:content",
    agentKey: "content",
    jobId: input.job.id,
    detail: { contentHash, brandExternalId },
  });

  return {
    ok: true,
    draftText,
    contentHash,
    message: "Editorial draft ready for approval (not published)",
  };
}
