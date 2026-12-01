import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export async function appendGrowthAuditEvent(input: {
  action: string;
  actorUserId?: string | null;
  brandId?: string | null;
  draftId?: string | null;
  detail?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.growthAuditEvent.create({
      data: {
        action: input.action,
        actorUserId: input.actorUserId ?? null,
        brandId: input.brandId ?? null,
        draftId: input.draftId ?? null,
        detailJson: (input.detail ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
      },
    });
  } catch {
    // Audit must not break the primary flow in synthetic/dev without migration.
  }
}
