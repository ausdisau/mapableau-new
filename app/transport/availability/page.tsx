import type { Metadata } from "next";

import { AvailabilityCheck } from "@/components/transport/availability/AvailabilityCheck";
import { AvailabilitySwitchedOff } from "@/components/transport/availability/AvailabilitySwitchedOff";
import { TransportAccessDenied } from "@/components/transport/TransportAccessDenied";
import { requireAuth } from "@/lib/auth/guards";
import { isTransportAvailabilityEnabled } from "@/lib/config/transport-availability";
import { canAccessParticipantTransport } from "@/lib/transport/transport-ui-access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Parking and transport, before you go | MapAble Transport",
  description:
    "See accessible parking, live car parks, vehicles providers say are free, and NDIS transport details for a place and time, with how far to trust each one.",
};

export default async function TransportAvailabilityPage() {
  const user = await requireAuth("/login?callbackUrl=/transport/availability");

  if (!isTransportAvailabilityEnabled()) {
    return (
      <AvailabilitySwitchedOff title="Parking and transport, before you go" />
    );
  }

  if (!canAccessParticipantTransport(user)) {
    return (
      <TransportAccessDenied
        title="Parking and transport check unavailable"
        description="This check is for participants and the people who support them. Providers publish availability from the provider page."
        secondaryHref="/transport/availability/provider"
        secondaryLabel="Publish availability"
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
      <AvailabilityCheck />
    </div>
  );
}
