import { NextResponse } from "next/server";

import {
  parseLoginAccessIntent,
  resolveAccessIntentRedirect,
} from "@/lib/auth/access-intent";
import { getCurrentUser } from "@/lib/auth/current-user";

export const dynamic = "force-dynamic";

/**
 * Resolve login access intent against the signed-in user's roles.
 * Does not change primaryRole — only returns redirect / deny.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const intent = parseLoginAccessIntent(searchParams.get("intent"));
  if (!intent) {
    return NextResponse.json(
      { error: "Invalid access intent. Use participant or provider." },
      { status: 400 },
    );
  }

  const resolution = resolveAccessIntentRedirect({
    intent,
    primaryRole: user.primaryRole,
    roles: user.roles,
    requestedCallback: searchParams.get("callbackUrl"),
  });

  return NextResponse.json({
    intent,
    allowed: resolution.allowed,
    redirectTo: resolution.redirectTo,
    error: resolution.error ?? null,
  });
}
