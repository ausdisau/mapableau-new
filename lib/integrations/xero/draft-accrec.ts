import { isXeroDirectEnabled } from "@/lib/integrations/xero/flags";

export type XeroDraftAccrecInput = {
  organisationId: string;
  billingInvoiceId: string;
  contactId: string;
  accountCode: string;
  itemCode?: string;
  lineDescription: string;
  quantity: number;
  /** Integer cents */
  unitAmountCents: number;
  currency: "AUD";
  taxType: string;
  /** Idempotency key — duplicate exports prohibited. */
  dedupeKey: string;
};

export type XeroAdapterState =
  | "disabled"
  | "not_configured"
  | "not_implemented"
  | "dry_run"
  | "pending"
  | "acknowledged"
  | "unknown"
  | "requires_review";

export type XeroDraftAccrecResult =
  | {
      ok: true;
      status: "DRAFT";
      type: "ACCREC";
      xeroInvoiceId: string;
      dryRun: false;
      authorised: false;
      sent: false;
      state: "acknowledged";
    }
  | {
      ok: false;
      denialReason:
        | "xero_direct_disabled"
        | "missing_account_config"
        | "missing_contact"
        | "duplicate_export"
        | "authorise_forbidden"
        | "not_implemented";
      state: XeroAdapterState;
      message: string;
      xeroInvoiceId?: null;
      dryRun?: boolean;
    };

const exportedKeys = new Set<string>();

export function resetXeroDraftDedupeForTests(): void {
  exportedKeys.clear();
}

/**
 * Create a Xero ACCREC invoice in DRAFT only.
 * Never auto-authorises or sends. Requires per-org account/contact config.
 * Success requires a remote invoice id — dry-run / not_implemented never report ok:true.
 */
export async function createXeroDraftAccrec(
  input: XeroDraftAccrecInput,
  options?: { dryRun?: boolean },
): Promise<XeroDraftAccrecResult> {
  if (!isXeroDirectEnabled()) {
    return {
      ok: false,
      denialReason: "xero_direct_disabled",
      state: "disabled",
      message: "XERO_DIRECT_ENABLED is false (fail-closed).",
    };
  }

  if (!input.contactId.trim()) {
    return {
      ok: false,
      denialReason: "missing_contact",
      state: "not_configured",
      message: "Xero Contact ID must be configured per organisation.",
    };
  }

  if (!input.accountCode.trim() || !input.taxType.trim()) {
    return {
      ok: false,
      denialReason: "missing_account_config",
      state: "not_configured",
      message: "AccountCode and tax type must be configured; never invent codes.",
    };
  }

  if (exportedKeys.has(input.dedupeKey)) {
    return {
      ok: false,
      denialReason: "duplicate_export",
      state: "requires_review",
      message: "Duplicate Xero draft export blocked by idempotency key.",
    };
  }

  const dryRun =
    options?.dryRun ?? process.env.MAPABLE_INTEGRATIONS_DRY_RUN !== "false";

  // Record dedupe intent even for dry-run / not_implemented to surface retries.
  exportedKeys.add(input.dedupeKey);

  if (dryRun) {
    return {
      ok: false,
      denialReason: "not_implemented",
      state: "dry_run",
      dryRun: true,
      xeroInvoiceId: null,
      message:
        "Xero draft dry-run only. No xeroInvoiceId; live ACCREC create is not implemented.",
    };
  }

  return {
    ok: false,
    denialReason: "not_implemented",
    state: "not_implemented",
    dryRun: false,
    xeroInvoiceId: null,
    message:
      "Xero live ACCREC create is not implemented. Native MapAble remains authoritative.",
  };
}
