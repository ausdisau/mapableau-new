import { z } from "zod";

import { getParkingCatalogue } from "@/lib/access/parking/catalogue";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  centre: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,80}$/).optional(),
  q: z.string().trim().max(160).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).optional(),
});

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse(Object.fromEntries(query));
  const headers = { "Cache-Control": "no-store" };
  if (!parsed.success) {
    return Response.json({ error: "Invalid parking query" }, { status: 400, headers });
  }
  return Response.json(await getParkingCatalogue(parsed.data), { headers });
}
