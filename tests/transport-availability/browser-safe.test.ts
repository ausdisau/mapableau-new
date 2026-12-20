import { describe, expect, it, vi } from "vitest";

// Browser code must never pull in the database client, even indirectly.
vi.mock("@/lib/prisma", () => {
  throw new Error("The database module was imported by browser code.");
});

describe("modules the browser loads", () => {
  it.each([
    "@/lib/transport/availability/at-a-glance",
    "@/lib/transport/availability/availability-states",
    "@/lib/transport/availability/map-model",
    "@/lib/transport/availability/map-renderers",
    "@/lib/transport/availability/operations-desk",
    "@/lib/transport/availability/geo",
    "@/lib/transport/availability/sydney-clock",
    "@/lib/transport/availability/venue-freshness",
  ])("%s doesn't import the database", async (path) => {
    await expect(import(path)).resolves.toBeTruthy();
  });
});
