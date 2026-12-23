import {
  readAgentMemory,
  writeAgentMemory,
} from "@/lib/ai/platform/orchestration/memory";
import {
  assertSamePurposeDomain,
  type AgentPurposeDomain,
  purposeDomainForWorkflowAgentKey,
} from "@/lib/ai/platform/orchestration/purpose-domain";
import type { AgentRuntimeStore } from "@/lib/ai/platform/orchestration/store";

/**
 * Shared memory interface with domain-specific access restrictions.
 * External/retrieved content must be marked untrusted.
 */
export type SharedMemoryWriteInput = {
  agentKey: string;
  key: string;
  value: string;
  purposeDomain: AgentPurposeDomain;
  untrusted?: boolean;
  store?: AgentRuntimeStore;
};

export type SharedMemoryReadInput = {
  agentKey: string;
  key: string;
  purposeDomain: AgentPurposeDomain;
  store?: AgentRuntimeStore;
};

export function writeDomainMemory(input: SharedMemoryWriteInput) {
  const agentDomain = purposeDomainForWorkflowAgentKey(input.agentKey);
  const boundary = assertSamePurposeDomain({
    source: input.purposeDomain,
    target: agentDomain,
  });
  if (!boundary.allowed) {
    return { ok: false as const, error: boundary.message ?? "denied" };
  }
  const row = writeAgentMemory({
    agentKey: input.agentKey,
    key: input.key,
    value: input.value,
    untrusted: input.untrusted ?? true,
    store: input.store,
  });
  return { ok: true as const, record: row };
}

export function readDomainMemory(input: SharedMemoryReadInput) {
  const agentDomain = purposeDomainForWorkflowAgentKey(input.agentKey);
  const boundary = assertSamePurposeDomain({
    source: input.purposeDomain,
    target: agentDomain,
  });
  if (!boundary.allowed) {
    return { ok: false as const, error: boundary.message ?? "denied", records: [] };
  }
  const records = readAgentMemory({
    agentKey: input.agentKey,
    key: input.key,
    store: input.store,
  });
  return { ok: true as const, records };
}
