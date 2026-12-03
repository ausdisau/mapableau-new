/**
 * Stable worker resource identity across linked provider profiles.
 *
 * Policy:
 * - Linked WorkerProfile (userId set) → `user:<userId>`
 * - Unlinked placeholder profile → `worker_profile:<profileId>`
 * - Never merge identities by guessing from display names
 */

export function resolveWorkerResourceKey(profile: {
  id: string;
  userId: string | null;
}): string {
  if (profile.userId) {
    return `user:${profile.userId}`;
  }
  return `worker_profile:${profile.id}`;
}

export function isLinkedWorkerResourceKey(key: string): boolean {
  return key.startsWith("user:");
}

export function parseWorkerResourceKey(key: string): {
  kind: "user" | "worker_profile";
  id: string;
} {
  if (key.startsWith("user:")) {
    return { kind: "user", id: key.slice("user:".length) };
  }
  if (key.startsWith("worker_profile:")) {
    return { kind: "worker_profile", id: key.slice("worker_profile:".length) };
  }
  throw new Error(`INVALID_WORKER_RESOURCE_KEY:${key}`);
}
