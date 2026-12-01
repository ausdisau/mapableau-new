import { randomUUID } from "node:crypto";

import { adOneOrchestrationFlags } from "@/lib/ai/platform/orchestration/config/flags";
import {
  getAgentRuntimeStore,
  type AgentRuntimeStore,
} from "@/lib/ai/platform/orchestration/store";
import {
  engageCapabilityKillSwitch,
  isCapabilityKilled,
} from "@/lib/ai/platform/policies/kill-switches";
import { aiPlatformConfig } from "@/lib/config/ai-platform";

export type DurableKillRecord = {
  id: string;
  scope: "global_orchestration" | "capability" | "purpose_domain" | "emergency";
  key: string;
  engaged: boolean;
  reason: string;
  actor: string;
  createdAt: string;
  updatedAt: string;
};

type KillLedger = {
  records: DurableKillRecord[];
};

const ledger: KillLedger = { records: [] };

function upsert(record: Omit<DurableKillRecord, "id" | "createdAt" | "updatedAt"> & {
  id?: string;
}): DurableKillRecord {
  const existing = ledger.records.find(
    (r) => r.scope === record.scope && r.key === record.key,
  );
  const now = new Date().toISOString();
  if (existing) {
    existing.engaged = record.engaged;
    existing.reason = record.reason;
    existing.actor = record.actor;
    existing.updatedAt = now;
    return existing;
  }
  const row: DurableKillRecord = {
    id: record.id ?? randomUUID(),
    scope: record.scope,
    key: record.key,
    engaged: record.engaged,
    reason: record.reason,
    actor: record.actor,
    createdAt: now,
    updatedAt: now,
  };
  ledger.records.unshift(row);
  return row;
}

export function resetDurableKillLedgerForTests(): void {
  ledger.records = [];
}

export function listDurableKillRecords(): DurableKillRecord[] {
  return [...ledger.records];
}

/**
 * Engage emergency orchestration pause with durable ledger + in-memory store.
 * Env `MAPABLE_AGENT_RUNTIME_EMERGENCY_PAUSE` / AD One flags remain fail-closed masters.
 */
export function engageOrchestrationEmergencyPause(input: {
  actor: string;
  reason: string;
  store?: AgentRuntimeStore;
}): DurableKillRecord {
  const store = input.store ?? getAgentRuntimeStore();
  store.emergencyPaused = true;
  store.appendAudit({
    action: "orchestration.emergency_pause",
    actor: input.actor,
    detail: { reason: input.reason },
  });
  return upsert({
    scope: "emergency",
    key: "orchestration",
    engaged: true,
    reason: input.reason,
    actor: input.actor,
  });
}

export function clearOrchestrationEmergencyPause(input: {
  actor: string;
  store?: AgentRuntimeStore;
}): DurableKillRecord {
  const store = input.store ?? getAgentRuntimeStore();
  store.emergencyPaused = false;
  store.appendAudit({
    action: "orchestration.emergency_resume",
    actor: input.actor,
  });
  return upsert({
    scope: "emergency",
    key: "orchestration",
    engaged: false,
    reason: "cleared",
    actor: input.actor,
  });
}

export function engageDurableCapabilityKill(input: {
  capabilityKey: string;
  actor: string;
  reason: string;
}): DurableKillRecord {
  engageCapabilityKillSwitch(input.capabilityKey);
  return upsert({
    scope: "capability",
    key: input.capabilityKey,
    engaged: true,
    reason: input.reason,
    actor: input.actor,
  });
}

/** Distributed-persistent enforcement check (ledger + env + in-process). */
export function isOrchestrationKilled(input?: {
  capabilityKey?: string;
  store?: AgentRuntimeStore;
}): { killed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const store = input?.store ?? getAgentRuntimeStore();

  if (aiPlatformConfig.globalKillSwitch) {
    reasons.push("MAPABLE_AI_GLOBAL_KILL_SWITCH");
  }
  if (adOneOrchestrationFlags.isEmergencyPaused()) {
    reasons.push("AD_ONE_ORCHESTRATION_EMERGENCY_PAUSE");
  }
  if (store.emergencyPaused) {
    reasons.push("durable_store_emergency_paused");
  }
  const emergency = ledger.records.find(
    (r) => r.scope === "emergency" && r.key === "orchestration" && r.engaged,
  );
  if (emergency) reasons.push(`durable_kill:${emergency.id}`);

  if (input?.capabilityKey && isCapabilityKilled(input.capabilityKey)) {
    reasons.push(`capability_killed:${input.capabilityKey}`);
  }
  if (input?.capabilityKey) {
    const cap = ledger.records.find(
      (r) =>
        r.scope === "capability" &&
        r.key === input.capabilityKey &&
        r.engaged,
    );
    if (cap) reasons.push(`durable_capability_kill:${cap.key}`);
  }

  return { killed: reasons.length > 0, reasons };
}
