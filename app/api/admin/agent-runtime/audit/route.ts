import { NextResponse } from "next/server";

import { getAgentRuntimeStore } from "@/lib/agent-runtime/store";
import { requireApiAdmin } from "@/lib/api/auth-handler";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;
  return NextResponse.json({
    ok: true,
    events: getAgentRuntimeStore().audits.slice(0, 100),
  });
}
