"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type ReportState = "reported_available" | "reported_full";
type CommunityReport = { state: ReportState; observedAt: string; expiresAt: string };
type OperatorReading = {
  state: "available" | "full";
  count: number;
  observedAt: string;
  expiresAt: string;
  publisher: string;
};

const actionClass = "inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005B7F]";

function localTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
}

function fresh(expiresAt: string, now: number) {
  return Date.parse(expiresAt) > now;
}

function reportError(status: number) {
  if (status === 401) return "Sign in to submit an observation.";
  if (status === 429 || status === 409) return "A recent report was already submitted. Wait before trying again.";
  if (status === 404 || status === 503) return "Reporting is currently unavailable. Your observation was not saved.";
  return "The observation could not be confirmed. Refresh before trying again.";
}

export function ParkingObservations({
  siteId,
  operator,
  community,
  reportingEnabled,
  timeZone,
  asOf,
}: {
  siteId: string;
  operator: OperatorReading | null;
  community: CommunityReport | null;
  reportingEnabled: boolean;
  timeZone: string;
  asOf: number;
}) {
  const router = useRouter();
  const [localNow, setLocalNow] = useState(0);
  const [pending, setPending] = useState<ReportState | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const now = Math.max(localNow, asOf);
  const activeOperator = operator && fresh(operator.expiresAt, now) ? operator : null;
  const activeCommunity = community && fresh(community.expiresAt, now) ? community : null;
  const operatorExpiry = activeOperator ? Date.parse(activeOperator.expiresAt) : 0;
  const communityExpiry = activeCommunity ? Date.parse(activeCommunity.expiresAt) : 0;

  useEffect(() => {
    const sync = () => setLocalNow(Date.now());
    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  useEffect(() => {
    const nextExpiry = Math.min(operatorExpiry || Infinity, communityExpiry || Infinity);
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => setLocalNow(Date.now()), Math.max(0, nextExpiry - Date.now()) + 20);
    return () => window.clearTimeout(timer);
  }, [operatorExpiry, communityExpiry]);

  async function confirmReport() {
    if (!pending || sending) return;
    setSending(true);
    setMessage("");
    try {
      const response = await fetch(`/api/access/parking/${encodeURIComponent(siteId)}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: pending }),
      });
      if (response.ok) {
        setMessage("Observation submitted. It expires after 15 minutes.");
        setPending(null);
        router.refresh();
      } else {
        setMessage(reportError(response.status));
      }
    } catch {
      setMessage("The observation could not be confirmed. Refresh before trying again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-slate-100 p-3">
          <dt className="text-sm font-semibold text-slate-800">Verified operator reading</dt>
          <dd className="mt-1 text-sm text-slate-900">
            {activeOperator
              ? activeOperator.state === "available"
                ? `${activeOperator.count} accessible ${activeOperator.count === 1 ? "bay" : "bays"} indicated free`
                : "No monitored accessible bays indicated free"
              : "Availability unknown"}
          </dd>
          {activeOperator ? (
            <dd className="mt-1 text-sm text-slate-700">
              {activeOperator.publisher}, observed {localTime(activeOperator.observedAt, timeZone)}. Conditions can change before arrival.
            </dd>
          ) : null}
        </div>
        <div className="rounded-lg bg-slate-100 p-3">
          <dt className="text-sm font-semibold text-slate-800">Community observation</dt>
          <dd className="mt-1 text-sm text-slate-900">
            {activeCommunity?.state === "reported_available" ? "A space was reported free"
              : activeCommunity?.state === "reported_full" ? "All marked spaces were reported occupied"
              : "No current community observation"}
          </dd>
          {activeCommunity ? (
            <dd className="mt-1 text-sm text-slate-700">
              Observed {localTime(activeCommunity.observedAt, timeZone)}. Expires {localTime(activeCommunity.expiresAt, timeZone)}.
            </dd>
          ) : null}
        </div>
      </dl>
      {reportingEnabled ? (
        <details className="mt-4">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-[#005B7F]">Report what you saw</summary>
          <p className="mb-3 text-sm text-slate-700">Report only a recent observation at this exact mapped location. Reports expire after 15 minutes.</p>
          {pending ? (
            <>
              <p className="mb-3 text-sm font-semibold">{pending === "reported_available" ? "I saw a free marked space." : "I saw every marked space occupied."}</p>
              <div className="flex flex-wrap gap-2">
                <button className={actionClass} type="button" disabled={sending} onClick={() => void confirmReport()}>{sending ? "Submitting…" : "Confirm observation"}</button>
                <button className={actionClass} type="button" disabled={sending} onClick={() => { setPending(null); setMessage(""); }}>Cancel</button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button className={actionClass} type="button" onClick={() => { setPending("reported_available"); setMessage(""); }}>I saw a free space</button>
              <button className={actionClass} type="button" onClick={() => { setPending("reported_full"); setMessage(""); }}>All marked spaces occupied</button>
            </div>
          )}
          <p role="status" className="mt-2 text-sm">{message}</p>
        </details>
      ) : null}
    </>
  );
}
