import Link from "next/link";

import { SourceNote } from "@/components/abs/SourceNote";
import { ConnectorError } from "@/lib/abs/abs-contract.mjs";
import {
  areaNames,
  censusComparison,
  defaultAreas,
  parseAreaCodes,
  sourceMode,
} from "@/lib/abs/census";

export const metadata = {
  title: "Western Sydney Census statistics | MapAble",
  description:
    "Compare ABS core activity assistance counts for Western Sydney council areas.",
};
export const dynamic = "force-dynamic";

const path = "/accessibility-map/statistics";
const options = Object.entries(areaNames).sort((a, b) =>
  a[1].localeCompare(b[1], "en-AU"),
);
const number = new Intl.NumberFormat("en-AU");
const percent = new Intl.NumberFormat("en-AU", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});
const selectClass =
  "mt-1 block min-h-11 w-full rounded-lg border border-slate-500 bg-white px-3 text-base";

type Params = Record<string, string | string[] | undefined>;
function one(raw: Params, key: string, fallback: string) {
  const value = raw[key];
  if (Array.isArray(value))
    throw new ConnectorError("invalid_input", "Each filter can be set once.");
  return value ?? fallback;
}
export default async function CensusPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const raw = await searchParams;
  let first = defaultAreas[0],
    second = defaultAreas[1],
    metric = "people",
    mode = "prefer_live";
  let result: Awaited<ReturnType<typeof censusComparison>> | undefined;
  let problem = "";
  try {
    first = one(raw, "first", first);
    second = one(raw, "second", second);
    metric = one(raw, "metric", metric);
    mode = sourceMode(one(raw, "source_mode", mode));
    if (!["people", "share"].includes(metric))
      throw new ConnectorError("invalid_input", "Choose people or percentage.");
    const areas = parseAreaCodes([first, second].join(","));
    result = await censusComparison(areas, sourceMode(mode));
  } catch (e) {
    problem =
      e instanceof ConnectorError
        ? e.message
        : "The Census comparison is currently unavailable.";
  }
  const compareShare = metric === "share";
  const maxCount = Math.max(
    1,
    ...(result?.areas.map((a) => a.people ?? 0) ?? []),
  );
  return (
    <>
      <header className="border-b border-slate-200 pb-6">
        <p className="text-sm font-bold text-[#005B7F]">
          2021 Census · Western Sydney
        </p>
        <h1 className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">
          Core activity need for assistance
        </h1>
        <p className="mt-3 max-w-3xl text-lg leading-7">
          Compare how many people in two council areas reported needing help
          with self-care, mobility or communication.
        </p>
      </header>
      <form
        key={JSON.stringify([first, second, metric, mode])}
        action={path}
        method="get"
        className="my-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-6"
      >
        <fieldset>
          <legend className="font-bold">Compare council areas</legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {(
              [
                ["first", "First council area", first],
                ["second", "Second council area", second],
              ] as const
            ).map(([name, label, value]) => (
              <label key={name} className="text-sm font-semibold">
                {label}
                <select
                  className={selectClass}
                  name={name}
                  defaultValue={value}
                >
                  {options.map(([code, title]) => (
                    <option key={code} value={code}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label className="text-sm font-semibold">
              Chart measure
              <select
                className={selectClass}
                name="metric"
                defaultValue={metric}
              >
                <option value="people">Number of people</option>
                <option value="share">Percentage of residents</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              Data source
              <select
                className={selectClass}
                name="source_mode"
                defaultValue={mode}
              >
                <option value="prefer_live">
                  Try live, then saved extract
                </option>
                <option value="live_only">Live only</option>
                <option value="saved_only">Saved extract only</option>
              </select>
            </label>
          </div>
        </fieldset>
        <button
          className="mt-4 min-h-11 rounded-lg bg-[#005B7F] px-5 font-bold text-white"
          type="submit"
        >
          Compare areas
        </button>
      </form>
      {problem && (
        <p
          role="alert"
          className="rounded-lg border border-amber-400 bg-amber-50 p-4"
        >
          {problem}{" "}
          <Link href={path} className="underline">
            Reset comparison
          </Link>
        </p>
      )}
      {result && (
        <section
          aria-labelledby="comparison-title"
          className="rounded-2xl border border-slate-300 p-4 sm:p-6"
        >
          <h2 id="comparison-title" className="text-2xl font-bold">
            {compareShare
              ? "Percentage of residents reporting a need"
              : "People reporting a need"}
          </h2>
          <figure aria-hidden="true" className="my-5 space-y-3">
            {result.areas.map((a) => {
              const value = compareShare ? a.share : a.people;
              return (
                <div key={a.code}>
                  <div className="flex justify-between gap-4 text-sm font-semibold">
                    <span>{a.name}</span>
                    <span>
                      {value === null
                        ? "Unavailable"
                        : compareShare
                          ? percent.format(value) + "%"
                          : number.format(value)}
                    </span>
                  </div>
                  <div className="mt-1 h-3 rounded-sm bg-slate-100">
                    <div
                      className="h-3 rounded-sm bg-[#005B7F]"
                      style={{
                        width:
                          (value === null
                            ? 0
                            : Math.min(
                                100,
                                (100 * value) / (compareShare ? 100 : maxCount),
                              )) + "%",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </figure>
          <table className="w-full table-fixed text-left text-sm sm:text-base">
            <caption className="pb-2 text-left font-semibold">
              All persons, all ages · 2021 local government boundaries
            </caption>
            <thead className="border-b border-slate-300">
              <tr>
                <th className="w-[31%] py-2" scope="col">
                  Council area
                </th>
                <th scope="col">Need for help</th>
                <th scope="col">Residents</th>
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {result.areas.map((a) => (
                <tr key={a.code} className="border-b border-slate-200">
                  <th scope="row" className="py-2 pr-1">
                    {a.name}
                  </th>
                  <td>
                    {a.people === null
                      ? "Unavailable"
                      : number.format(a.people)}
                  </td>
                  <td>
                    {a.total === null ? "Unavailable" : number.format(a.total)}
                  </td>
                  <td>
                    {a.share === null
                      ? "Unavailable"
                      : percent.format(a.share) + "%"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.areas
            .filter((a) => a.flags.length)
            .map((a) => (
              <p key={a.code}>
                {a.name} · ABS observation flags {a.flags.join(", ")}
              </p>
            ))}
          <p className="mt-3 text-sm text-slate-700">
            The share uses all residents counted in the table, including people
            who did not state an assistance need. Provider availability and NDIS
            participation are measured separately.
          </p>
          <SourceNote source={result.source} />
        </section>
      )}
      <p className="mt-5 text-sm">
        <a
          className="font-semibold text-[#005B7F] underline"
          href="https://www.abs.gov.au/census/guide-census-data/census-dictionary/2021/variables-topic/disability-and-carers/core-activity-need-assistance-assnp"
        >
          How ABS defines core activity need for assistance
        </a>
      </p>
    </>
  );
}
