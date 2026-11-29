"use client";

import React, { FormEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

type Opening = {
  id: string;
  externalId: string;
  revision: number;
  serviceType: string;
  serviceAreaCode: string;
  servesAreas: string[];
  placeTypes: string[];
  windowStart: string;
  windowEnd: string;
  totalCapacity: number;
  remainingCapacity: number;
  status: string;
  confirmationMode: string;
  expiresAt: string;
  priceCents: number | null;
};

type SyncHealth = {
  mode: string;
  lastSuccessfulSyncAt: string | null;
  lastRejectedUpdateAt: string | null;
  lastRejectedReason: string | null;
  bookingsNeedingAttention: number;
};

type AttentionBooking = {
  id: string;
  status: string;
  statusLabel: string;
  suburbSlug: string;
  placeType: string;
};

export function ProviderOpeningsPanel() {
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [health, setHealth] = useState<SyncHealth | null>(null);
  const [attention, setAttention] = useState<AttentionBooking[]>([]);
  const [status, setStatus] = useState("");
  const [form, setForm] = useState({
    externalId: "",
    serviceType: "community_support",
    serviceAreaCode: "st_marys",
    servesAreas: "st_marys,mount_druitt",
    placeTypes: "home",
    totalCapacity: "1",
    priceCents: "8500",
    travelBufferBeforeMinutes: "15",
    travelBufferAfterMinutes: "15",
    confirmationMode: "confirmed",
    hoursFromNowStart: "24",
    durationHours: "2",
    expiresHours: "48",
  });

  async function refresh() {
    const [openingsRes, syncRes] = await Promise.all([
      fetch("/api/provider/openings"),
      fetch("/api/provider/openings/sync"),
    ]);
    if (openingsRes.ok) {
      const payload = await openingsRes.json();
      setOpenings(payload.openings ?? []);
    }
    if (syncRes.ok) {
      const payload = await syncRes.json();
      setHealth(payload.connection ?? null);
      setAttention(payload.bookingsNeedingAttention ?? []);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function publish(event: FormEvent) {
    event.preventDefault();
    const start = new Date(
      Date.now() + Number(form.hoursFromNowStart) * 3600_000,
    );
    const end = new Date(
      start.getTime() + Number(form.durationHours) * 3600_000,
    );
    const expiresAt = new Date(
      Date.now() + Number(form.expiresHours) * 3600_000,
    );
    const externalId =
      form.externalId.trim() || `manual-${crypto.randomUUID().slice(0, 8)}`;
    const existing = openings.find((o) => o.externalId === externalId);
    const body = {
      externalId,
      revision: (existing?.revision ?? 0) + 1,
      serviceType: form.serviceType,
      serviceAreaCode: form.serviceAreaCode,
      servesAreas: form.servesAreas
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      placeTypes: form.placeTypes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
      timezone: "Australia/Sydney",
      totalCapacity: Number(form.totalCapacity),
      remainingCapacity: Number(form.totalCapacity),
      accessCapabilities: ["step_free"],
      priceCents: Number(form.priceCents),
      currency: "AUD",
      travelBufferBeforeMinutes: Number(form.travelBufferBeforeMinutes),
      travelBufferAfterMinutes: Number(form.travelBufferAfterMinutes),
      travelTerms: "Travel time included within stated buffers",
      confirmationMode: form.confirmationMode,
      lastConfirmedAt: new Date().toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    const response = await fetch("/api/provider/openings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    setStatus(
      response.ok
        ? `Published opening ${payload.opening?.externalId}`
        : (payload.error ?? "Could not publish opening"),
    );
    if (response.ok) await refresh();
  }

  async function withdraw(opening: Opening) {
    const response = await fetch("/api/provider/openings", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        externalId: opening.externalId,
        revision: opening.revision + 1,
      }),
    });
    setStatus(
      response.ok
        ? `Withdrew ${opening.externalId}`
        : "Could not withdraw opening",
    );
    if (response.ok) await refresh();
  }

  async function staffConfirm(bookingId: string) {
    const response = await fetch("/api/provider/openings/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        bookingId,
        externalReference: `staff-${Date.now()}`,
      }),
    });
    setStatus(
      response.ok
        ? "Staff confirmed booking"
        : "Could not confirm booking",
    );
    if (response.ok) await refresh();
  }

  return (
    <section aria-labelledby="provider-openings-heading" className="space-y-6">
      <header>
        <h2
          id="provider-openings-heading"
          className="font-heading text-xl font-bold"
        >
          Service openings
        </h2>
        <p className="text-sm text-muted-foreground">
          Publish openings manually using the same rules as the partner API.
          Smaller providers can use this form without a rostering system.
        </p>
      </header>

      {health ? (
        <div className="rounded-lg border p-4 text-sm" role="status">
          <p>
            Sync mode: <strong>{health.mode}</strong>
          </p>
          <p>
            Last successful sync:{" "}
            {health.lastSuccessfulSyncAt
              ? new Date(health.lastSuccessfulSyncAt).toLocaleString("en-AU", {
                  timeZone: "Australia/Sydney",
                })
              : "never"}
          </p>
          {health.lastRejectedReason ? (
            <p>
              Last rejected update: {health.lastRejectedReason} (
              {health.lastRejectedUpdateAt
                ? new Date(health.lastRejectedUpdateAt).toLocaleString(
                    "en-AU",
                    { timeZone: "Australia/Sydney" },
                  )
                : "unknown"}
              )
            </p>
          ) : null}
          <p>Bookings needing attention: {health.bookingsNeedingAttention}</p>
        </div>
      ) : null}

      {attention.length ? (
        <div className="space-y-2">
          <h3 className="font-bold">Bookings needing attention</h3>
          <ul className="space-y-2">
            {attention.map((booking) => (
              <li
                key={booking.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
              >
                <span>
                  {booking.statusLabel} · {booking.placeType} ·{" "}
                  {booking.suburbSlug}
                </span>
                {booking.status === "awaiting_source_confirmation" ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => staffConfirm(booking.id)}
                  >
                    Confirm as staff
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form className="grid gap-3 sm:grid-cols-2" onSubmit={publish}>
        <label className="font-bold text-sm">
          External ID (optional)
          <input
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.externalId}
            onChange={(e) =>
              setForm((f) => ({ ...f, externalId: e.target.value }))
            }
          />
        </label>
        <label className="font-bold text-sm">
          Service type
          <select
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.serviceType}
            onChange={(e) =>
              setForm((f) => ({ ...f, serviceType: e.target.value }))
            }
          >
            <option value="community_support">Community support</option>
            <option value="transport">Transport</option>
            <option value="personal_care">Personal care</option>
            <option value="therapy">Therapy</option>
          </select>
        </label>
        <label className="font-bold text-sm">
          Primary area
          <input
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.serviceAreaCode}
            onChange={(e) =>
              setForm((f) => ({ ...f, serviceAreaCode: e.target.value }))
            }
          />
        </label>
        <label className="font-bold text-sm">
          Serves areas (comma-separated)
          <input
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.servesAreas}
            onChange={(e) =>
              setForm((f) => ({ ...f, servesAreas: e.target.value }))
            }
          />
        </label>
        <label className="font-bold text-sm">
          Place types
          <input
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.placeTypes}
            onChange={(e) =>
              setForm((f) => ({ ...f, placeTypes: e.target.value }))
            }
          />
        </label>
        <label className="font-bold text-sm">
          Capacity
          <input
            type="number"
            min={1}
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.totalCapacity}
            onChange={(e) =>
              setForm((f) => ({ ...f, totalCapacity: e.target.value }))
            }
          />
        </label>
        <label className="font-bold text-sm">
          Price (cents)
          <input
            type="number"
            min={0}
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.priceCents}
            onChange={(e) =>
              setForm((f) => ({ ...f, priceCents: e.target.value }))
            }
          />
        </label>
        <label className="font-bold text-sm">
          Confirmation mode
          <select
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={form.confirmationMode}
            onChange={(e) =>
              setForm((f) => ({ ...f, confirmationMode: e.target.value }))
            }
          >
            <option value="confirmed">Confirmed</option>
            <option value="requires_confirmation">Requires confirmation</option>
          </select>
        </label>
        <Button type="submit">Publish opening</Button>
      </form>

      <p role="status" aria-live="polite">
        {status}
      </p>

      <ul className="space-y-3">
        {openings.map((opening) => (
          <li
            key={opening.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
          >
            <div className="text-sm">
              <p className="font-bold">
                {opening.externalId} · rev {opening.revision} · {opening.status}
              </p>
              <p>
                {opening.serviceType} · {opening.servesAreas.join(", ")} ·{" "}
                {opening.remainingCapacity}/{opening.totalCapacity} places
              </p>
            </div>
            {opening.status === "published" ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => withdraw(opening)}
              >
                Withdraw
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
