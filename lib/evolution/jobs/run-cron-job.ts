import type { EvolutionJobKind } from "@prisma/client";
import type { Prisma } from "@prisma/client";

import { evolutionConfig } from "@/lib/config/evolution";

import {
  acquireEvolutionJobLease,
  buildIdempotencyKey,
  completeEvolutionJobLease,
  hourWindowIso,
  weekWindowIso,
} from "./leases";

export async function runEvolutionCronJob<T extends Record<string, unknown>>(input: {
  jobKind: EvolutionJobKind;
  owner: string;
  execute: () => Promise<T>;
  window?: "hour" | "week";
}): Promise<
  | { ok: true; leaseId: string; result: T }
  | { ok: false; error: string; status: number }
> {
  if (!evolutionConfig.enabled) {
    return { ok: false, error: "EVOLUTION_DISABLED", status: 503 };
  }

  const windowIso =
    input.window === "week" ? weekWindowIso() : hourWindowIso();
  const idempotencyKey = buildIdempotencyKey(input.jobKind, windowIso);

  const lease = await acquireEvolutionJobLease({
    jobKind: input.jobKind,
    idempotencyKey,
    owner: input.owner,
  });

  if (!lease.ok) {
    const status =
      lease.reason === "duplicate" || lease.reason === "held_by_other"
        ? 409
        : lease.reason === "paused"
          ? 503
          : 429;
    return { ok: false, error: lease.reason.toUpperCase(), status };
  }

  try {
    const result = await input.execute();
    await completeEvolutionJobLease({
      leaseId: lease.leaseId,
      status: "succeeded",
      resultJson: result as Prisma.InputJsonValue,
    });
    return { ok: true, leaseId: lease.leaseId, result };
  } catch (err) {
    const message = err instanceof Error ? err.message : "UNKNOWN_ERROR";
    await completeEvolutionJobLease({
      leaseId: lease.leaseId,
      status: "failed",
      lastError: message,
    });
    return { ok: false, error: message, status: 500 };
  }
}
