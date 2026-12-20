import { z } from "zod";

import {
  CommunityReportRateLimitError,
  communityReportsEnabled,
  recordCommunityReport,
} from "@/lib/access/parking/community-reports";
import { findParkingSite } from "@/lib/access/parking/inventory";
import { requireApiSession } from "@/lib/api/auth-handler";
import { readBoundedRequestBody } from "@/lib/security/read-bounded-body";

const reportSchema = z.object({
  state: z.enum(["reported_available", "reported_full"]),
}).strict();

function reply(body: object, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!communityReportsEnabled()) {
    return reply({ error: "Community parking reports are unavailable" }, 503);
  }
  if (req.headers.get("origin") !== new URL(req.url).origin) {
    return reply({ error: "Send parking reports from the MapAble parking page" }, 403);
  }
  if (req.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return reply({ error: "Use a JSON request body" }, 415);
  }

  const session = await requireApiSession();
  if (session instanceof Response) return session;

  const { id } = await params;
  if (!findParkingSite(id)) return reply({ error: "Parking location was not found" }, 404);

  const payload = await readBoundedRequestBody(req, { maxBytes: 256 });
  if (!payload.ok) {
    return payload.error === "payload_too_large"
      ? reply({ error: "Request body too large" }, 413)
      : reply({ error: "Invalid JSON body" }, 400);
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload.bytes));
  } catch {
    return reply({ error: "Invalid JSON body" }, 400);
  }

  const parsed = reportSchema.safeParse(body);
  if (!parsed.success) {
    return reply({ error: "Choose reported available or reported full" }, 400);
  }

  try {
    const communityReport = await recordCommunityReport(id, session.id, parsed.data.state);
    return reply({ communityReport }, 201);
  } catch (error) {
    if (error instanceof CommunityReportRateLimitError) {
      return reply({ error: "Too many recent observations. Please try again later." }, 429);
    }
    if (error instanceof Error && "code" in error && error.code === "P2034") {
      return reply({ error: "The report could not be saved yet. Please try again." }, 409);
    }
    return reply({ error: "Community parking reports are unavailable" }, 503);
  }
}
