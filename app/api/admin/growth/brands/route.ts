import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/api/auth-handler";
import { resolveMarketingProvider } from "@/lib/growth/providers/factory";

export async function GET() {
  const user = await requireApiAdmin();
  if (user instanceof Response) return user;

  const provider = resolveMarketingProvider();
  const brands = await provider.discoverBrands();
  const withChannels = await Promise.all(
    brands.map(async (brand) => ({
      ...brand,
      channels: await provider.discoverChannels(brand.externalBrandId),
      metrics: await provider.listMetricCapabilities(brand.externalBrandId),
    })),
  );

  return NextResponse.json({
    ok: true,
    providerId: provider.providerId,
    brands: withChannels,
  });
}
