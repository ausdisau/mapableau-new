import { randomUUID } from "node:crypto";

import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";
import type {
  RuntimeMemoryRecord,
  RuntimeReflectionRecord,
} from "@/lib/ai/platform/orchestration/types";

/** Treat all retrieved/external feedback as untrusted by default. */
export function writeAgentMemory(input: {
  agentKey: string;
  key: string;
  value: string;
  untrusted?: boolean;
  store?: AgentRuntimeStore;
}): RuntimeMemoryRecord {
  const store = input.store ?? getAgentRuntimeStore();
  const row: RuntimeMemoryRecord = {
    id: randomUUID(),
    agentKey: input.agentKey,
    key: input.key,
    value: input.value,
    untrusted: input.untrusted ?? true,
    createdAt: new Date().toISOString(),
  };
  store.memories = store.memories.filter(
    (m) => !(m.agentKey === input.agentKey && m.key === input.key),
  );
  store.memories.push(row);
  return row;
}

export function readAgentMemory(input: {
  agentKey: string;
  key: string;
  store?: AgentRuntimeStore;
}): RuntimeMemoryRecord | null {
  const store = input.store ?? getAgentRuntimeStore();
  return (
    store.memories.find(
      (m) => m.agentKey === input.agentKey && m.key === input.key,
    ) ?? null
  );
}

export function writeAgentReflection(input: {
  agentKey: string;
  jobId?: string | null;
  content: string;
  untrusted?: boolean;
  store?: AgentRuntimeStore;
}): RuntimeReflectionRecord {
  const store = input.store ?? getAgentRuntimeStore();
  const row: RuntimeReflectionRecord = {
    id: randomUUID(),
    agentKey: input.agentKey,
    jobId: input.jobId ?? null,
    content: input.content,
    untrusted: input.untrusted ?? true,
    createdAt: new Date().toISOString(),
  };
  store.reflections.unshift(row);
  return row;
}
