import { CareAllocationError } from "@/lib/care/allocation/errors";

/**
 * Server-side Care allocation mutation gates.
 * Mutations default OFF until explicitly enabled for supervised preview/pilot.
 */
export function isCareAllocationMutationEnabled(): boolean {
  return process.env.CARE_ALLOCATION_MUTATIONS_ENABLED === "true";
}

export function isCareAllocationMultiWorkerEnabled(): boolean {
  return process.env.CARE_ALLOCATION_MULTI_WORKER_ENABLED === "true";
}

export function assertCareAllocationMutationsEnabled(): void {
  if (!isCareAllocationMutationEnabled()) {
    throw new CareAllocationError(
      "Care allocation mutations are disabled. Set CARE_ALLOCATION_MUTATIONS_ENABLED=true for supervised preview/pilot only.",
      "FORBIDDEN",
      { reasonCode: "ALLOCATION_MUTATIONS_DISABLED" },
    );
  }
}
