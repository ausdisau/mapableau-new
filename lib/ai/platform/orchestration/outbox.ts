import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";

export function drainRuntimeOutbox(input?: {
  limit?: number;
  store?: AgentRuntimeStore;
}): { published: number; remaining: number } {
  const store = input?.store ?? getAgentRuntimeStore();
  const limit = input?.limit ?? 50;
  let published = 0;
  for (const event of store.outbox) {
    if (published >= limit) break;
    if (event.publishedAt) continue;
    // v0.1: mark published locally (no external broker required).
    event.publishedAt = new Date().toISOString();
    published += 1;
  }
  const remaining = store.outbox.filter((e) => !e.publishedAt).length;
  return { published, remaining };
}
