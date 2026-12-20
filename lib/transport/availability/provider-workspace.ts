/**
 * Everything the provider page shows, loaded once on the server.
 * Transport operators get vehicles, demand and NDIS standing; venue owners
 * get their venues' parking. One person can be both.
 */
import { getUserOrganisationIds } from "@/lib/api/organisation-scope";
import type { CurrentUser } from "@/lib/auth/current-user";
import { hasPermission } from "@/lib/auth/permissions";
import { prisma } from "@/lib/prisma";
import { canAccessOperatorTransport } from "@/lib/transport/transport-ui-access";

import { loadDemandSignal, type DemandSignal } from "./demand";
import type { AvailabilityLedgerRow } from "./ledger";
import {
  COMMISSION_REGISTER_URL,
  loadProviderNdisStanding,
  type ProviderNdisStanding,
} from "./ndis";
import { listOrganisationVehicles } from "./vehicles";
import {
  listPublishableVenues,
  readVenueParking,
  type VenueParkingFacts,
} from "./venue-parking";

export type ProviderWorkspace = {
  operator: null | {
    organisationId: string;
    /** Every transport organisation this person belongs to, for switching. */
    organisations: Array<{ id: string; name: string }>;
    canManage: boolean;
    vehicles: Awaited<ReturnType<typeof listOrganisationVehicles>>;
    demand: DemandSignal;
    standingRows: AvailabilityLedgerRow[];
    commissionRegisterUrl: string;
  };
  venues: Array<{
    id: string;
    name: string;
    suburb: string | null;
    facts: VenueParkingFacts;
  }>;
};

/** Pure: the provider's NDIS standing as ledger rows. */
export function buildProviderStandingRows(
  standing: ProviderNdisStanding,
): AvailabilityLedgerRow[] {
  const finder = standing.providerFinderTransport;
  const listedForTransport = (finder.value?.outlets ?? 0) > 0;
  return [
    {
      id: "provider-finder",
      label: "Listed in the NDIA Provider Finder for travel and transport",
      explanation: finder.note,
      known: finder.value !== null,
      met:
        finder.value === null ? "unknown" : listedForTransport ? "yes" : "no",
      evidence: finder.state,
      sources: ["NDIA Provider Finder"],
    },
    {
      id: "registration-claimed",
      label: "NDIS registration you've told MapAble about",
      explanation: standing.registrationClaimed.value
        ? `Registration number ${standing.registrationClaimed.value}. ${standing.registrationClaimed.note}`
        : standing.registrationClaimed.note,
      known: standing.registrationClaimed.state !== "unknown",
      met: standing.registrationClaimed.state === "unknown" ? "unknown" : "yes",
      evidence: standing.registrationClaimed.state,
      sources: ["Your organisation profile"],
    },
    {
      id: "commission-register",
      label: "NDIS Commission register",
      explanation:
        "The Commission's register has no API. Search it yourself; MapAble does not check it or claim you're registered.",
      known: false,
      met: "unknown",
      evidence: "unknown",
      sources: ["NDIS Commission Provider Register (search)"],
    },
  ];
}

export async function loadProviderWorkspace(
  user: CurrentUser,
  options: { organisationId?: string | null; now?: Date } = {},
): Promise<ProviderWorkspace> {
  const now = options.now ?? new Date();
  const venuesPromise = listPublishableVenues(user.id).then((venues) =>
    Promise.all(
      venues.map(async (venue) => ({
        ...venue,
        facts: await readVenueParking(venue.id, now),
      })),
    ),
  );

  let operator: ProviderWorkspace["operator"] = null;
  if (canAccessOperatorTransport(user)) {
    const memberships = await getUserOrganisationIds(user.id);
    // Only an organisation the person belongs to; otherwise their first one.
    const organisationId =
      options.organisationId && memberships.includes(options.organisationId)
        ? options.organisationId
        : memberships[0];
    if (organisationId) {
      const organisations = await prisma.organisation.findMany({
        where: { id: { in: memberships } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      const [vehicles, demand, standing] = await Promise.all([
        listOrganisationVehicles(organisationId, now),
        loadDemandSignal(now),
        loadProviderNdisStanding(organisationId, now),
      ]);
      operator = {
        organisationId,
        organisations,
        canManage:
          hasPermission(user.primaryRole, "transport:manage:org") ||
          hasPermission(user.primaryRole, "transport:manage:any"),
        vehicles,
        demand,
        standingRows: standing ? buildProviderStandingRows(standing) : [],
        commissionRegisterUrl:
          standing?.commissionRegisterUrl ?? COMMISSION_REGISTER_URL,
      };
    }
  }

  return { operator, venues: await venuesPromise };
}
