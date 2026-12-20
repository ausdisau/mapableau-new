import type { Metadata } from "next";

import { AvailabilitySwitchedOff } from "@/components/transport/availability/AvailabilitySwitchedOff";
import { ProviderAvailabilityWorkspace } from "@/components/transport/availability/ProviderAvailabilityWorkspace";
import { TransportAccessDenied } from "@/components/transport/TransportAccessDenied";
import { requireAuth } from "@/lib/auth/guards";
import { isTransportAvailabilityEnabled } from "@/lib/config/transport-availability";
import { loadProviderWorkspace } from "@/lib/transport/availability/provider-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Publish availability | MapAble Transport",
  description:
    "Transport providers publish when vehicles are free; venue owners publish accessible parking. Demand is shown in groups only.",
};

export default async function ProviderAvailabilityPage({
  searchParams,
}: {
  searchParams: Promise<{ organisationId?: string | string[] }>;
}) {
  const requested = (await searchParams).organisationId;
  const user = await requireAuth(
    "/login?callbackUrl=/transport/availability/provider",
  );

  if (!isTransportAvailabilityEnabled()) {
    return <AvailabilitySwitchedOff title="Publish availability" />;
  }

  const workspace = await loadProviderWorkspace(user, {
    organisationId: typeof requested === "string" ? requested : null,
  });
  if (!workspace.operator && workspace.venues.length === 0) {
    return (
      <TransportAccessDenied
        title="Nothing to publish yet"
        description="This page is for transport providers with organisation transport permissions, and for venue owners whose venue claim on MapAble has been approved."
        secondaryHref="/transport/availability"
        secondaryLabel="Check parking and transport"
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
      <ProviderAvailabilityWorkspace workspace={workspace} />
    </div>
  );
}
