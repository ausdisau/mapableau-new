import type { MapAbleUserRole } from "@prisma/client";

import { safeAuthCallbackPath } from "@/lib/auth/auth-flow";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import type { UserRole } from "@/types/mapable";

/**
 * Login-time shell selection. Not a DB privilege — never elevates primaryRole.
 * Authorization remains MapAbleUserRole + permissions.
 */
export type LoginAccessIntent = "participant" | "provider";

export const LOGIN_ACCESS_INTENTS: LoginAccessIntent[] = [
  "participant",
  "provider",
];

/**
 * Provider login intent matches the shared console gate (`care:read:org`).
 * Transport-only operators are not admitted here — care pages under
 * `/provider` historically relied on that single permission.
 */
export const PROVIDER_CONSOLE_PERMISSIONS: readonly Permission[] = [
  "care:read:org",
] as const;

const PROVIDER_DENY_MESSAGE =
  "Your account is not registered as a provider. Choose Participant, or contact support if you need provider access.";

export function parseLoginAccessIntent(
  value: string | null | undefined,
): LoginAccessIntent | null {
  if (value === "participant" || value === "provider") return value;
  return null;
}

export function loginAccessIntentLabel(intent: LoginAccessIntent): string {
  switch (intent) {
    case "participant":
      return "Participant";
    case "provider":
      return "Provider";
    default: {
      const _exhaustive: never = intent;
      return _exhaustive;
    }
  }
}

export function roleHasProviderConsoleAccess(
  role: UserRole | MapAbleUserRole,
): boolean {
  return PROVIDER_CONSOLE_PERMISSIONS.some((permission) =>
    hasPermission(role, permission),
  );
}

/** True if any assigned role grants provider console access. */
export function rolesHaveProviderConsoleAccess(
  roles: readonly (UserRole | MapAbleUserRole)[],
): boolean {
  return roles.some((role) => roleHasProviderConsoleAccess(role));
}

/** Pathname only — ignore `?query` / `#hash` on callbacks. */
export function callbackPathname(path: string): string {
  const trimmed = path.trim();
  const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
  return withoutHash.split("?", 1)[0] ?? withoutHash;
}

/** Exact shell root or nested path — not `/provider-finder` or `/providers`. */
export function isProtectedShellPath(
  path: string,
  shell: "/provider" | "/admin",
): boolean {
  const pathname = callbackPathname(path);
  return pathname === shell || pathname.startsWith(`${shell}/`);
}

export type AccessIntentResolution = {
  allowed: boolean;
  redirectTo: string;
  error?: string;
};

/**
 * Resolve post-login destination from access intent + role capabilities.
 * Does not mutate roles. Provider intent without permission is denied.
 */
export function resolveAccessIntentRedirect(input: {
  intent: LoginAccessIntent;
  primaryRole: UserRole | MapAbleUserRole;
  roles?: readonly (UserRole | MapAbleUserRole)[];
  requestedCallback?: string | null;
}): AccessIntentResolution {
  const roles =
    input.roles && input.roles.length > 0
      ? input.roles
      : [input.primaryRole];

  switch (input.intent) {
    case "participant": {
      const fallback = "/dashboard";
      const requested = safeAuthCallbackPath(
        input.requestedCallback,
        fallback,
      );
      // Keep participant intent out of provider/admin shells even if URL asked.
      const redirectTo =
        isProtectedShellPath(requested, "/provider") ||
        isProtectedShellPath(requested, "/admin")
          ? fallback
          : requested;
      return { allowed: true, redirectTo };
    }
    case "provider": {
      if (!rolesHaveProviderConsoleAccess(roles)) {
        return {
          allowed: false,
          // Recovery target for a denied intent — never the provider shell.
          redirectTo: "/dashboard",
          error: PROVIDER_DENY_MESSAGE,
        };
      }
      const fallback = "/provider";
      const requested = safeAuthCallbackPath(
        input.requestedCallback,
        fallback,
      );
      const redirectTo = isProtectedShellPath(requested, "/provider")
        ? requested
        : fallback;
      return { allowed: true, redirectTo };
    }
    default: {
      const _exhaustive: never = input.intent;
      return _exhaustive;
    }
  }
}

/** Build the OAuth/credentials completion path carrying the chosen intent. */
export function accessIntentCompletionPath(
  intent: LoginAccessIntent,
  requestedCallback?: string | null,
): string {
  const params = new URLSearchParams({ intent });
  const safe = safeAuthCallbackPath(requestedCallback, "");
  if (safe && safe !== "/login/access") {
    params.set("callbackUrl", safe);
  }
  return `/login/access?${params.toString()}`;
}
