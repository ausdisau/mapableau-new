"use client";

import React, { FormEvent, useId, useState } from "react";

import { Button } from "@/components/ui/button";

type Opening = {
  id: string;
  organisationId: string;
  organisationName: string;
  serviceType: string;
  servesAreas: string[];
  placeTypes: string[];
  windowStart: string;
  windowEnd: string;
  remainingCapacity: number;
  priceCents: number | null;
  currency: string;
  accessCapabilities: string[];
  availabilityLabel: string;
  listSummary: string;
  travelBufferBeforeMinutes: number;
  travelBufferAfterMinutes: number;
  travelTerms: string | null;
  confirmationMode: string;
};

type Comparison = {
  openingId: string;
  limitations: string[];
};

const DISCLOSURE_LABELS: Record<string, string> = {
  preferredName: "Your preferred name",
  placeLabel: "Where you want support",
  accessibilitySummary: "Accessibility summary",
  contactPhone: "Contact phone number",
  supportNotes: "Support notes you choose to share",
};

export function OpeningDiscoveryPanel() {
  const formId = useId();
  const statusId = useId();
  const [serviceType, setServiceType] = useState("community_support");
  const [placeType, setPlaceType] = useState("home");
  const [suburb, setSuburb] = useState("Mount Druitt");
  const [crossDistrict, setCrossDistrict] = useState(true);
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [comparison, setComparison] = useState<Comparison[]>([]);
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [disclosure, setDisclosure] = useState({
    preferredName: true,
    placeLabel: true,
    accessibilitySummary: false,
    contactPhone: false,
    supportNotes: false,
  });
  const [bookingStatus, setBookingStatus] = useState<string | null>(null);
  const [interrupted, setInterrupted] = useState<{
    bookingId: string;
    nextSteps: string[];
    reason: string;
  } | null>(null);

  async function search(event: FormEvent) {
    event.preventDefault();
    const query = new URLSearchParams({
      serviceType,
      placeType,
      suburb,
      crossDistrict: String(crossDistrict),
    });
    const response = await fetch(`/api/participant/openings?${query}`);
    const payload = await response.json();
    if (!response.ok) {
      setStatus(
        payload.error ??
          "Opening search is unavailable. You can still use provider filters above.",
      );
      setOpenings([]);
      return;
    }
    setOpenings(payload.openings ?? []);
    setComparison(payload.comparison ?? []);
    setSelectedId(null);
    setBookingStatus(null);
    setStatus(
      `${payload.openings?.length ?? 0} opening(s) for ${placeType} support in ${suburb}${crossDistrict ? " (including nearby districts)" : ""}.`,
    );
  }

  async function requestBooking() {
    const opening = openings.find((o) => o.id === selectedId);
    if (!opening) return;
    const response = await fetch("/api/participant/opening-bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        openingId: opening.id,
        placeType,
        placeLabel: suburb,
        suburb,
        disclosure,
        participantChoice: {
          requestedWindowStart: opening.windowStart,
          requestedWindowEnd: opening.windowEnd,
          accessCapabilities: opening.accessCapabilities,
          acceptedPriceCents: opening.priceCents,
        },
      }),
    });
    const payload = await response.json();
    if (!response.ok) {
      setBookingStatus(payload.error ?? "Could not request this opening.");
      return;
    }
    setBookingStatus(
      payload.booking?.statusLabel ??
        "Awaiting provider confirmation",
    );
    if (payload.booking?.status === "interrupted") {
      setInterrupted({
        bookingId: payload.booking.id,
        nextSteps: payload.booking.nextSteps ?? [],
        reason: payload.booking.interruptionReason ?? "Cancelled by provider",
      });
    }
  }

  const selected = openings.find((o) => o.id === selectedId) ?? null;
  const selectedLimitations =
    comparison.find((c) => c.openingId === selectedId)?.limitations ?? [];

  return (
    <section
      aria-labelledby={`${formId}-openings-heading`}
      className="space-y-5 rounded-xl border p-4"
    >
      <header>
        <h2
          id={`${formId}-openings-heading`}
          className="font-heading text-2xl font-bold"
        >
          Available openings near you
        </h2>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Match openings to where you want support. Transport vacancies never
          appear as community support. Uncertain availability is labelled as
          needing confirmation.
        </p>
      </header>

      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={search}
        aria-describedby={statusId}
      >
        <label className="font-bold">
          Service type
          <select
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={serviceType}
            onChange={(e) => setServiceType(e.target.value)}
          >
            <option value="community_support">Community support</option>
            <option value="transport">Transport</option>
            <option value="personal_care">Personal care</option>
            <option value="therapy">Therapy</option>
          </select>
        </label>
        <label className="font-bold">
          Place for support
          <select
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={placeType}
            onChange={(e) => setPlaceType(e.target.value)}
          >
            <option value="home">Home</option>
            <option value="work">Work</option>
            <option value="destination">Destination</option>
          </select>
        </label>
        <label className="font-bold">
          Suburb
          <input
            className="mt-1 min-h-11 w-full rounded-lg border px-3"
            value={suburb}
            onChange={(e) => setSuburb(e.target.value)}
            autoComplete="address-level2"
          />
        </label>
        <label className="flex items-center gap-3 font-bold self-end min-h-11">
          <input
            type="checkbox"
            checked={crossDistrict}
            onChange={(e) => setCrossDistrict(e.target.checked)}
          />
          Include nearby districts
        </label>
        <Button type="submit" size="default">
          Search openings
        </Button>
      </form>

      <p id={statusId} role="status" aria-live="polite">
        {status}
      </p>

      <div
        role="tablist"
        aria-label="Opening results view"
        className="flex gap-2"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={view === "list"}
          variant={view === "list" ? "default" : "outline"}
          onClick={() => setView("list")}
        >
          List
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={view === "map"}
          variant={view === "map" ? "default" : "outline"}
          onClick={() => setView("map")}
        >
          Map overview
        </Button>
      </div>

      {view === "map" ? (
        <div
          role="region"
          aria-label="Map overview of openings"
          className="rounded-lg border bg-muted/30 p-4"
        >
          <p className="text-sm">
            Map pins mirror the list. Use the list for full details and booking.
            Keyboard users should stay on the list tab.
          </p>
          <ul className="mt-3 space-y-2">
            {openings.map((opening) => (
              <li key={`map-${opening.id}`}>
                <button
                  type="button"
                  className="min-h-11 w-full rounded-lg border bg-background px-3 text-left"
                  onClick={() => {
                    setSelectedId(opening.id);
                    setView("list");
                  }}
                >
                  Pin: {opening.organisationName} ({opening.servesAreas.join(", ")})
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul className="space-y-3" aria-label="Opening results">
        {openings.map((opening) => {
          const selectedOpening = selectedId === opening.id;
          return (
            <li key={opening.id}>
              <button
                type="button"
                className={`min-h-11 w-full rounded-xl border p-4 text-left ${
                  selectedOpening ? "ring-2 ring-offset-2" : ""
                }`}
                aria-pressed={selectedOpening}
                onClick={() => setSelectedId(opening.id)}
              >
                <span className="font-heading text-lg font-bold block">
                  {opening.organisationName}
                </span>
                <span className="text-sm block">{opening.listSummary}</span>
                {opening.availabilityLabel === "requires_confirmation" ? (
                  <span className="mt-2 inline-block text-sm font-bold">
                    Requires confirmation
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {selected ? (
        <div className="space-y-4 rounded-xl border p-4" aria-live="polite">
          <h3 className="font-heading text-xl font-bold">
            Review and request — {selected.organisationName}
          </h3>
          <p className="text-sm">
            Travel buffer: {selected.travelBufferBeforeMinutes} min before /{" "}
            {selected.travelBufferAfterMinutes} min after
            {selected.travelTerms ? `. ${selected.travelTerms}` : ""}
          </p>
          {selectedLimitations.length ? (
            <ul className="list-disc pl-5 text-sm">
              {selectedLimitations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}

          <fieldset className="space-y-2">
            <legend className="font-bold">
              Information that will be shared with this provider
            </legend>
            {Object.entries(DISCLOSURE_LABELS).map(([key, label]) => (
              <label key={key} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={disclosure[key as keyof typeof disclosure]}
                  onChange={(e) =>
                    setDisclosure((current) => ({
                      ...current,
                      [key]: e.target.checked,
                    }))
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>

          <Button type="button" onClick={requestBooking}>
            Request this opening
          </Button>
          {bookingStatus ? (
            <p role="status" className="font-bold">
              {bookingStatus}
            </p>
          ) : null}
        </div>
      ) : null}

      {interrupted ? (
        <div className="rounded-xl border border-destructive/40 p-4" role="alert">
          <h3 className="font-bold">Booking interrupted</h3>
          <p className="text-sm">{interrupted.reason}</p>
          <p className="mt-2 text-sm">Choose a next step:</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {interrupted.nextSteps.map((step) => (
              <li key={step}>{step.replace(/_/g, " ")}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
