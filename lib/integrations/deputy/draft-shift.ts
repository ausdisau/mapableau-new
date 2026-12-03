import { isDeputyEnabled } from "@/lib/integrations/deputy/flags";
import type {
  DeputyDraftShiftInput,
  DeputyDraftShiftResult,
} from "@/lib/integrations/deputy/types";

/**
 * Create an unpublished Deputy roster draft.
 * Never publishes (blnPublish must remain false). No silent employee create.
 * Success requires a remote acknowledgement identifier — dry-run / not_implemented
 * never report ok:true.
 */
export async function createDeputyDraftShift(
  input: DeputyDraftShiftInput,
  options?: { dryRun?: boolean },
): Promise<DeputyDraftShiftResult> {
  if (!isDeputyEnabled()) {
    return {
      ok: false,
      denialReason: "deputy_disabled",
      state: "disabled",
      message: "DEPUTY_ENABLED is false (fail-closed).",
    };
  }

  if (input.publish !== false) {
    return {
      ok: false,
      denialReason: "publish_forbidden",
      state: "requires_review",
      message: "Automatic Deputy publish is forbidden; provider review required.",
    };
  }

  if (!Number.isFinite(input.deputyEmployeeId) || input.deputyEmployeeId <= 0) {
    return {
      ok: false,
      denialReason: "missing_employee_mapping",
      state: "not_configured",
      message: "Worker must be mapped to a Deputy employee ID before draft sync.",
    };
  }

  const dryRun =
    options?.dryRun ?? process.env.MAPABLE_INTEGRATIONS_DRY_RUN !== "false";

  if (dryRun) {
    return {
      ok: false,
      denialReason: "not_implemented",
      state: "dry_run",
      dryRun: true,
      remoteRosterId: null,
      message:
        "Deputy draft dry-run only. No remote roster id; live POST is not implemented.",
    };
  }

  // Live Deputy POST /api/v1/supervise/roster is intentionally not called until
  // OAuth + hostname allowlist land in a follow-up.
  return {
    ok: false,
    denialReason: "not_implemented",
    state: "not_implemented",
    dryRun: false,
    remoteRosterId: null,
    message:
      "Deputy live draft create is not implemented. Native MapAble remains authoritative.",
  };
}

/** Timesheet read is review-gated — never auto-approves participant billing. */
export function deputyTimesheetRequiresHumanReview(): true {
  return true;
}
