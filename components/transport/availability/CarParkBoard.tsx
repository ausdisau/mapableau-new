"use client";

/**
 * Live commuter car park readings, set like a station board: one big
 * tabular number per car park, the status in words, and the time of the
 * reading. The "~" and the word "estimate" carry the uncertainty in text;
 * the occupancy bar is decorative and repeats what the words say.
 */
import { cn } from "@/app/lib/utils";
import {
  ACCESSIBLE_BAYS_NOT_IN_FEED,
  CARPARK_MAX_AGE_MS,
  CAR_PARK_STATUS_WORDS,
  type CarParkReading,
  type CarParkStatus,
} from "@/lib/transport/availability/carparks";
import { formatDistance } from "@/lib/transport/availability/geo";
import { formatSydneyClock } from "@/lib/transport/availability/sydney-clock";

import { useNow } from "./use-now";

/** Small red text fails contrast, so "full" is dark text with a red marker. */
const STATUS_INK: Record<CarParkStatus, string> = {
  free: "text-primary",
  almost_full: "text-foreground",
  full: "text-foreground",
  unknown: "text-muted-foreground",
};

function OccupancyBar({ reading }: { reading: CarParkReading }) {
  const total = reading.totalGeneralSpaces;
  const free = reading.generalSpacesFree.value;
  if (total === null || free === null || total <= 0) return null;
  const used = Math.min(100, Math.max(0, ((total - free) / total) * 100));
  return (
    <div
      aria-hidden="true"
      className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn(
          "h-full rounded-full",
          reading.status === "full"
            ? "bg-destructive"
            : reading.status === "almost_full"
              ? "bg-foreground"
              : "bg-primary",
        )}
        style={{ width: `${used}%` }}
      />
      {/* TfNSW's "almost full" line, at 90% used. */}
      <span className="absolute inset-y-0 left-[90%] w-0.5 bg-card" />
    </div>
  );
}

export function CarParkBoard({
  readings,
  enabled,
  failed,
  incomplete = false,
  headingId,
}: {
  readings: CarParkReading[];
  enabled: boolean;
  failed: boolean;
  incomplete?: boolean;
  headingId: string;
}) {
  // Readings age while the page stays open; re-check every 30 seconds.
  const now = useNow();
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="space-y-1">
        <h3
          id={headingId}
          className="font-heading text-2xl font-bold text-foreground"
        >
          Commuter car parks nearby, right now
        </h3>
        <p className="care-ledger-readable text-[0.9375rem] leading-relaxed text-muted-foreground">
          Live from TfNSW, general spaces only. {ACCESSIBLE_BAYS_NOT_IN_FEED}
        </p>
      </div>

      {!enabled ? (
        <p className="care-ledger-readable rounded-xl border border-dashed border-border bg-card p-5 text-foreground">
          Live car park data isn&apos;t switched on here yet.
        </p>
      ) : failed ? (
        <p className="care-ledger-readable rounded-xl border-2 border-border bg-card p-5 text-foreground">
          TfNSW didn&apos;t answer just now. Try again in a minute.
        </p>
      ) : readings.length === 0 && incomplete ? (
        <p className="care-ledger-readable rounded-xl border-2 border-border bg-card p-5 text-foreground">
          TfNSW didn&apos;t answer for some car parks just now, so we can&apos;t
          say whether one is nearby. Try again in a minute.
        </p>
      ) : readings.length === 0 ? (
        <p className="care-ledger-readable rounded-xl border border-dashed border-border bg-card p-5 text-foreground">
          There&apos;s no TfNSW commuter car park within 3 km of this place.
        </p>
      ) : (
        <ol className="m-0 grid list-none gap-4 p-0 md:grid-cols-3">
          {readings.map((reading) => {
            const free = reading.generalSpacesFree.value;
            const observedAt = reading.generalSpacesFree.observedAt;
            const stale =
              reading.generalSpacesFree.state === "stale" ||
              (observedAt !== null &&
                now - Date.parse(observedAt) > CARPARK_MAX_AGE_MS);
            return (
              <li
                key={reading.facilityId}
                className="care-ledger-readable flex flex-col rounded-[calc(var(--radius)+4px)] border border-border bg-card p-5 shadow-sm"
              >
                <h4 className="text-base font-bold leading-snug text-foreground">
                  {reading.name}
                </h4>
                <p className="text-sm text-muted-foreground">
                  {formatDistance(reading.distanceMetres)} away
                  {reading.suburb ? ` · ${reading.suburb}` : ""}
                </p>
                <p className="mt-4 flex items-baseline gap-2">
                  {reading.status === "full" && !stale ? (
                    <>
                      <span className="font-heading text-5xl font-bold leading-none text-foreground">
                        Full
                      </span>
                      <span className="text-sm font-bold text-foreground">
                        no general spaces
                      </span>
                    </>
                  ) : free === null ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="font-heading text-5xl font-bold leading-none text-muted-foreground"
                      >
                        —
                      </span>
                      <span className="text-sm font-bold text-foreground">
                        no count from TfNSW
                      </span>
                    </>
                  ) : (
                    <>
                      <span
                        aria-hidden="true"
                        className="font-heading text-5xl font-bold leading-none tabular-nums text-foreground"
                      >
                        ~{free}
                      </span>
                      <span className="sr-only">About {free}</span>
                      <span className="text-sm font-bold text-foreground">
                        general {free === 1 ? "space" : "spaces"} free
                      </span>
                    </>
                  )}
                </p>
                <OccupancyBar reading={reading} />
                <p
                  className={cn(
                    "mt-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider",
                    STATUS_INK[reading.status],
                  )}
                >
                  {reading.status === "full" && !stale ? (
                    <span
                      aria-hidden="true"
                      className="inline-block size-3 shrink-0 rounded-sm bg-destructive"
                    />
                  ) : null}
                  {stale
                    ? "Out of date"
                    : CAR_PARK_STATUS_WORDS[reading.status]}
                  <span className="font-normal normal-case tracking-normal text-muted-foreground">
                    {" "}
                    · estimate
                  </span>
                </p>
                <p className="mt-auto pt-3 text-xs text-muted-foreground">
                  {observedAt
                    ? `TfNSW reading at ${formatSydneyClock(observedAt)}`
                    : "No reading time from TfNSW"}
                  {stale ? ". Older than 15 minutes." : ""}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
