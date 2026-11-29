import { redirect } from "next/navigation";

import {
  getCurrentUser,
  requireCurrentUser,
  type CurrentUser,
} from "@/lib/auth/current-user";
import type { Permission } from "@/lib/auth/permissions";
import {
  hasAnyAdminScopePermission,
  hasPermission,
} from "@/lib/auth/permissions";
import { isAdminRole } from "@/lib/auth/roles";
import type { UserRole } from "@/types/mapable";

export async function requireAuth(redirectTo = "/login"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(redirectTo);
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireAuth();
  if (!isAdminRole(user.primaryRole)) redirect("/dashboard");
  return user;
}

/** Platform admin or any back-of-house ops permission (for /admin/ops pages). */
export async function requireAdminOpsAccess(): Promise<CurrentUser> {
  const user = await requireAuth();
  if (
    !isAdminRole(user.primaryRole) &&
    !hasAnyAdminScopePermission(user.primaryRole)
  ) {
    redirect("/dashboard");
  }
  return user;
}

function rolesForPermissionCheck(user: CurrentUser): UserRole[] {
  return user.roles.length > 0
    ? user.roles
    : ([user.primaryRole] as UserRole[]);
}

/** True when primaryRole or any assigned role grants the permission. */
export function userHasPermission(
  user: CurrentUser,
  permission: Permission,
): boolean {
  return rolesForPermissionCheck(user).some((role) =>
    hasPermission(role, permission),
  );
}

export async function requireAdminScope(
  permission: Permission
): Promise<CurrentUser> {
  const user = await requireAuth();
  if (!userHasPermission(user, permission)) {
    redirect("/dashboard");
  }
  return user;
}

export async function requirePermission(
  permission: Permission
): Promise<CurrentUser> {
  const user = await requireAuth();
  if (!userHasPermission(user, permission)) {
    redirect("/dashboard");
  }
  return user;
}

/** Pass when any listed permission is granted on primaryRole or any assigned role. */
export async function requireAnyPermission(
  ...permissions: Permission[]
): Promise<CurrentUser> {
  const user = await requireAuth();
  const allowed = permissions.some((permission) =>
    userHasPermission(user, permission),
  );
  if (!allowed) {
    redirect("/dashboard");
  }
  return user;
}

export async function requireParticipantOrAdmin(
  participantUserId: string
): Promise<CurrentUser> {
  const user = await requireAuth();
  if (user.id === participantUserId) return user;
  if (isAdminRole(user.primaryRole)) return user;
  redirect("/dashboard");
}

export function apiUnauthorized() {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

export function apiForbidden(message = "Forbidden") {
  return Response.json({ error: message }, { status: 403 });
}

export async function getApiUser(): Promise<CurrentUser | null> {
  try {
    return await requireCurrentUser();
  } catch {
    return null;
  }
}

export function apiRequireRole(
  user: CurrentUser,
  ...roles: UserRole[]
): boolean {
  return roles.some((r) => user.roles.includes(r));
}
