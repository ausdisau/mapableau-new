import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/api/auth-handler";
import {
  computeContentApprovalHash,
  type GrowthContentState,
} from "@/lib/growth/content/state-machine";
import { validateGrowthContentText } from "@/lib/growth/privacy/guards";
import type { GrowthContentPayload } from "@/lib/growth/providers/types";
import { appendGrowthAuditEvent } from "@/lib/growth/services/audit";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  try {
    const drafts = await prisma.growthContentDraft.findMany({
      include: { brand: true, approvals: { where: { revokedAt: null } } },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });
    return NextResponse.json({ ok: true, drafts });
  } catch {
    return NextResponse.json({
      ok: true,
      drafts: [],
      message: "Growth tables unavailable — run migration first",
    });
  }
}

export async function POST(request: Request) {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const body = (await request.json()) as {
    brandExternalId?: string;
    text?: string;
    networks?: string[];
    altTexts?: string[];
    mediaUrls?: string[];
    scheduledAtUtc?: string;
  };

  if (!body.brandExternalId || !body.text) {
    return NextResponse.json(
      { ok: false, error: "brandExternalId and text required" },
      { status: 400 },
    );
  }

  const privacy = validateGrowthContentText(body.text);
  if (!privacy.ok) {
    return NextResponse.json(
      { ok: false, error: privacy.message, code: privacy.code },
      { status: 400 },
    );
  }

  const brand = await prisma.growthBrand.findUnique({
    where: { externalBrandId: body.brandExternalId },
  });
  if (!brand) {
    return NextResponse.json(
      { ok: false, error: "Brand not found — run ingest first" },
      { status: 404 },
    );
  }

  const payload: GrowthContentPayload = {
    text: body.text,
    mediaUrls: body.mediaUrls ?? [],
    altTexts: body.altTexts ?? [],
    brandExternalId: body.brandExternalId,
    networks: (body.networks ?? ["linkedin"]) as GrowthContentPayload["networks"],
    scheduledAtUtc: body.scheduledAtUtc,
    timezone: brand.timezone,
  };
  const contentHash = computeContentApprovalHash(payload);

  const draft = await prisma.growthContentDraft.create({
    data: {
      brandId: brand.id,
      state: "draft" satisfies GrowthContentState,
      text: payload.text,
      mediaUrls: payload.mediaUrls,
      altTexts: payload.altTexts,
      networks: payload.networks,
      scheduledAtUtc: payload.scheduledAtUtc
        ? new Date(payload.scheduledAtUtc)
        : null,
      timezone: payload.timezone,
      contentHash,
      createdByUserId: user.id,
    },
  });

  await appendGrowthAuditEvent({
    action: "growth.draft.created",
    actorUserId: user.id,
    brandId: brand.id,
    draftId: draft.id,
  });

  return NextResponse.json({ ok: true, draft });
}
