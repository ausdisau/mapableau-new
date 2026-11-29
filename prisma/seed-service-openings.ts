/**
 * Seed two independent synthetic provider connections for openings demos.
 * Safe to run repeatedly (upserts by externalId).
 *
 * Requires MAPABLE_SERVICE_OPENINGS_ENABLED=true and a working DATABASE_URL.
 */

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "crypto";

const prisma = new PrismaClient();

async function upsertOrg(name: string, regions: string[]) {
  const existing = await prisma.organisation.findFirst({
    where: { name },
  });
  if (existing) return existing;
  return prisma.organisation.create({
    data: {
      id: randomUUID(),
      name,
      organisationType: "care_provider",
      serviceRegions: regions,
      status: "active",
    },
  });
}

async function main() {
  const stMarys = await upsertOrg("St Marys Community Supports (synthetic)", [
    "st_marys",
    "mount_druitt",
  ]);
  const transport = await upsertOrg("Western Sydney Transport Co (synthetic)", [
    "mount_druitt",
    "st_marys",
  ]);

  const start = new Date(Date.now() + 24 * 3600_000);
  const end = new Date(start.getTime() + 2 * 3600_000);
  const expires = new Date(Date.now() + 72 * 3600_000);

  await prisma.serviceOpening.upsert({
    where: {
      organisationId_externalId: {
        organisationId: stMarys.id,
        externalId: "sms-cs-001",
      },
    },
    create: {
      id: randomUUID(),
      organisationId: stMarys.id,
      externalId: "sms-cs-001",
      revision: 1,
      serviceType: "community_support",
      serviceAreaCode: "st_marys",
      servesAreas: ["st_marys", "mount_druitt", "colyton"],
      placeTypes: ["home", "destination"],
      windowStart: start,
      windowEnd: end,
      totalCapacity: 1,
      remainingCapacity: 1,
      accessCapabilities: ["step_free", "aac_friendly"],
      priceCents: 8500,
      travelBufferBeforeMinutes: 15,
      travelBufferAfterMinutes: 15,
      travelTerms: "Includes travel within Mount Druitt and St Marys",
      confirmationMode: "confirmed",
      lastConfirmedAt: new Date(),
      expiresAt: expires,
      sourceKind: "partner_api",
    },
    update: {
      revision: { increment: 1 },
      remainingCapacity: 1,
      status: "published",
      expiresAt: expires,
      windowStart: start,
      windowEnd: end,
    },
  });

  await prisma.serviceOpening.upsert({
    where: {
      organisationId_externalId: {
        organisationId: transport.id,
        externalId: "wst-tr-001",
      },
    },
    create: {
      id: randomUUID(),
      organisationId: transport.id,
      externalId: "wst-tr-001",
      revision: 1,
      serviceType: "transport",
      serviceAreaCode: "mount_druitt",
      servesAreas: ["mount_druitt", "st_marys"],
      placeTypes: ["home", "destination"],
      windowStart: start,
      windowEnd: end,
      totalCapacity: 2,
      remainingCapacity: 2,
      accessCapabilities: ["wheelchair"],
      priceCents: 4500,
      travelBufferBeforeMinutes: 10,
      travelBufferAfterMinutes: 10,
      confirmationMode: "requires_confirmation",
      expiresAt: expires,
      sourceKind: "partner_api",
    },
    update: {
      revision: { increment: 1 },
      remainingCapacity: 2,
      status: "published",
      expiresAt: expires,
    },
  });

  for (const org of [stMarys, transport]) {
    await prisma.providerOpeningConnection.upsert({
      where: { organisationId: org.id },
      create: {
        id: randomUUID(),
        organisationId: org.id,
        mode: "bidirectional",
        lastSuccessfulSyncAt: new Date(),
      },
      update: { lastSuccessfulSyncAt: new Date() },
    });
  }

  console.log(
    JSON.stringify(
      {
        stMarysOrgId: stMarys.id,
        transportOrgId: transport.id,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
