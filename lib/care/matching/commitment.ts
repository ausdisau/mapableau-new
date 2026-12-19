import { createHash, randomUUID } from "node:crypto";

/**
 * Simulated commitment (authority ceiling L2: recommend, the person approves).
 * It records the terms the person accepted and is idempotent on a client key,
 * so a double tap creates at most one. It does not create a booking or shift.
 */
export type CommitmentTerms = {
  participantId: string;
  workerProfileId: string;
  organisationId: string;
  occurrences: Array<{ startAt: string; endAt: string }>;
  backupRule: string;
  sharedFields: string[];
};

export type SimulatedCommitment = {
  id: string;
  status: "simulated_awaiting_worker_acceptance";
  createdAt: string;
  terms: CommitmentTerms;
  notices: string[];
};

export interface CommitmentStore {
  get(key: string): { fingerprint: string; commitment: SimulatedCommitment } | undefined;
  set(key: string, value: { fingerprint: string; commitment: SimulatedCommitment }): void;
}

export function createMemoryCommitmentStore(ttlMs = 24 * 60 * 60 * 1000): CommitmentStore {
  const entries = new Map<
    string,
    { at: number; value: { fingerprint: string; commitment: SimulatedCommitment } }
  >();
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (Date.now() - entry.at > ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      entries.set(key, { at: Date.now(), value });
    },
  };
}

export class IdempotencyKeyReusedError extends Error {
  constructor() {
    super("IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_TERMS");
  }
}

function fingerprint(terms: CommitmentTerms): string {
  return createHash("sha256").update(JSON.stringify(terms)).digest("hex");
}

export function prepareSimulatedCommitment(params: {
  idempotencyKey: string;
  terms: CommitmentTerms;
  store: CommitmentStore;
  now?: Date;
}): { commitment: SimulatedCommitment; replayed: boolean } {
  // Scope keys to the participant so one person's key can never replay another's.
  const scopedKey = `${params.terms.participantId}:${params.idempotencyKey}`;
  const print = fingerprint(params.terms);
  const existing = params.store.get(scopedKey);
  if (existing) {
    if (existing.fingerprint !== print) throw new IdempotencyKeyReusedError();
    return { commitment: existing.commitment, replayed: true };
  }
  const commitment: SimulatedCommitment = {
    id: `sim-${randomUUID()}`,
    status: "simulated_awaiting_worker_acceptance",
    createdAt: (params.now ?? new Date()).toISOString(),
    terms: params.terms,
    notices: [
      "This is a simulated commitment. No booking, shift or payment has been created.",
      "The worker must accept before anything is confirmed.",
      "You can withdraw at any time before the worker accepts.",
    ],
  };
  params.store.set(scopedKey, { fingerprint: print, commitment });
  return { commitment, replayed: false };
}
