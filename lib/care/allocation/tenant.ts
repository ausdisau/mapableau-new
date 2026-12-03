import type { Prisma } from "@prisma/client";

/**
 * Resolve a Tenant id for Care outbox writes.
 * Prefer enterprise workspace mapping; fall back to org-scoped tenant slug.
 */
export async function resolveTenantIdForOrganisation(
  tx: Prisma.TransactionClient,
  organisationId: string,
): Promise<string | null> {
  const workspace = await tx.enterpriseProviderWorkspace.findFirst({
    where: { organisationId },
    select: { tenantId: true },
  });
  if (workspace?.tenantId) return workspace.tenantId;

  const slug = `org-${organisationId}`;
  const existing = await tx.tenant.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (existing) return existing.id;

  try {
    const created = await tx.tenant.create({
      data: {
        slug,
        name: `Organisation ${organisationId}`,
        status: "active",
      },
      select: { id: true },
    });
    return created.id;
  } catch {
    const again = await tx.tenant.findUnique({
      where: { slug },
      select: { id: true },
    });
    return again?.id ?? null;
  }
}
