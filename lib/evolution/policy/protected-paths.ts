/**
 * Deterministic protected-path denylist for Evolution repair agents.
 * Paths here must never be modified by autonomous patch jobs.
 */

export const EVOLUTION_PROTECTED_PATH_PREFIXES = [
  "lib/auth/",
  "app/api/auth/",
  "middleware.ts",
  "lib/consent/",
  "app/api/consent/",
  "app/api/consents/",
  "lib/stripe/",
  "app/api/stripe/",
  "app/api/payments/",
  "app/api/payouts/",
  "app/api/webhooks/",
  "lib/billing/",
  "lib/invoices/",
  "app/api/billing/",
  "app/api/invoices/",
  "lib/ai/platform/guardian/",
  "lib/safety/",
  "lib/incidents/",
  "app/api/incidents/",
  "lib/crypto/",
  "app/api/participant-profile/",
  "app/api/data-vault/",
  "lib/documents/",
  "prisma/migrations/",
  "CODEOWNERS",
  ".github/workflows/",
  "docs/remediation/",
  "scripts/ci/",
  "security/",
  // Evolution must not rewrite its own budgets/permissions
  "lib/config/evolution.ts",
  "lib/evolution/policy/",
] as const;

/** Search vertical allowlist for v0.1 candidate patches. */
export const EVOLUTION_SEARCH_ALLOWLIST_PREFIXES = [
  "lib/search/",
  "app/api/search/",
  "components/search/",
  "components/provider/finder/",
  "tests/search/",
  "tests/evolution/",
] as const;

export type PathPolicyResult =
  | { allowed: true }
  | { allowed: false; reason: string };

function normalisePath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isProtectedEvolutionPath(filePath: string): boolean {
  const p = normalisePath(filePath);
  return EVOLUTION_PROTECTED_PATH_PREFIXES.some(
    (prefix) => p === prefix || p.startsWith(prefix),
  );
}

export function isSearchScopedPath(filePath: string): boolean {
  const p = normalisePath(filePath);
  return EVOLUTION_SEARCH_ALLOWLIST_PREFIXES.some(
    (prefix) => p === prefix || p.startsWith(prefix),
  );
}

export function evaluatePatchPathPolicy(
  filePaths: string[],
): PathPolicyResult {
  for (const filePath of filePaths) {
    if (isProtectedEvolutionPath(filePath)) {
      return {
        allowed: false,
        reason: `Protected path refused: ${normalisePath(filePath)}`,
      };
    }
    if (!isSearchScopedPath(filePath)) {
      return {
        allowed: false,
        reason: `Outside Search allowlist: ${normalisePath(filePath)}`,
      };
    }
  }
  return { allowed: true };
}
