import type { AbsSource } from "@/lib/abs/census";

const formatDate = new Intl.DateTimeFormat("en-AU", {
  dateStyle: "long",
  timeZone: "Australia/Sydney",
});

export function SourceNote({ source }: { source: AbsSource }) {
  const saved = source.retrieval_mode === "saved_abs_response";
  return (
    <div className="mt-5 border-t border-slate-200 pt-4 text-sm leading-6 text-slate-700">
      <p>
        <strong>{saved ? "Saved ABS extract" : "Live ABS response"}</strong> ·
        Retrieved from ABS on{" "}
        <time dateTime={source.retrieved_at_utc}>
          {formatDate.format(new Date(source.retrieved_at_utc))}
        </time>
        {saved && source.live_attempt && source.live_attempt !== "not_requested"
          ? ". A fresh response was unavailable."
          : "."}
      </p>
      <a
        className="font-semibold text-[#005B7F] underline"
        href={source.requested_url ?? source.source_url}
      >
        Open the ABS source query
      </a>
      {source.requested_url && source.requested_url !== source.source_url && (
        <>
          {" "}
          ·{" "}
          <a className="text-[#005B7F] underline" href={source.source_url}>
            Original ABS extract
          </a>
        </>
      )}
    </div>
  );
}
