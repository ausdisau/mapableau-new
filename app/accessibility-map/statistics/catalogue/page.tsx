import Link from "next/link";

import { SourceNote } from "@/components/abs/SourceNote";
import { ConnectorError } from "@/lib/abs/abs-contract.mjs";
import { runTool } from "@/lib/abs/abs-mcp.mjs";
import type { AbsSource, ObservationTable } from "@/lib/abs/census";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "ABS dataset catalogue | MapAble" };
const path = "/accessibility-map/statistics/catalogue";
const control =
  "mt-1 block min-h-11 w-full rounded-lg border border-slate-500 bg-white px-3";
const button =
  "min-h-11 self-end rounded-lg bg-[#005B7F] px-5 font-semibold text-white";
const link = "font-semibold text-[#005B7F] underline";
type Params = Record<string, string | string[] | undefined>;
type Item = { id: string; name: string; agency: string; version: string };
type Inventory = {
  items: Item[];
  total_matches: number;
  next_offset: number | null;
  source: AbsSource;
};
type Schema = {
  dataset: Item;
  key_dimensions: { id: string; name: string }[];
  sources: AbsSource[];
};
type Codes = {
  items: { id: string; name: string }[];
  total_matches: number;
  next_offset: number | null;
  evidence_scope: string;
  sources: AbsSource[];
};

function url(params: Record<string, string>) {
  return path + "?" + new URLSearchParams(params);
}
function hidden(params: Record<string, string>) {
  return Object.entries(params).map(([name, value]) => (
    <input type="hidden" key={name} name={name} value={value} />
  ));
}
function message(error: unknown) {
  return error instanceof ConnectorError
    ? error.message
    : "The ABS request could not be completed.";
}
function pageOffset(value: string) {
  if (!/^\d{1,7}$/.test(value || "0"))
    throw new ConnectorError(
      "invalid_input",
      "Invalid result offset. Start a new search.",
    );
  return Number(value || 0);
}
function sources(items: AbsSource[]) {
  return items
    .filter((s) => Boolean(s.retrieved_at_utc))
    .map((s) => <SourceNote key={s.source_url} source={s} />);
}
export default async function CataloguePage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const raw = await searchParams;
  const get = (name: string) =>
    typeof raw[name] === "string" ? (raw[name] as string) : "";
  const q = get("q"),
    dataset = get("dataset"),
    agency = get("agency") || "ABS",
    version = get("version");
  const base = { dataset, agency, ...(version ? { version } : {}) };
  const dimension = get("dimension"),
    term = get("term"),
    key = get("key"),
    start = get("start"),
    end = get("end");
  let inventory: Inventory | undefined,
    schema: Schema | undefined,
    codes: Codes | undefined,
    observations: ObservationTable | undefined;
  let problem = "";
  // Share one live-read budget across every lookup for this page.
  const deadline = AbortSignal.timeout(40000);
  const read = (operation: string, args: Record<string, unknown>) =>
    runTool(operation, args, fetch, deadline);
  try {
    if (Object.values(raw).some(Array.isArray))
      throw new ConnectorError(
        "invalid_input",
        "Each catalogue filter can be set once.",
      );
    const offset = pageOffset(get("offset"));
    if (!dataset)
      inventory = await read("search_datasets", {
        query: q,
        limit: 12,
        offset,
      });
    else {
      const selection = {
        dataset_id: dataset,
        agency,
        ...(version ? { version } : {}),
      };
      schema = await read("describe_dataset", selection);
      if (dimension)
        codes = await read("get_dimension_values", {
          ...selection,
          dimension_id: dimension,
          query: term,
          limit: 20,
          offset,
        });
      else if (key)
        observations = await read("get_observations", {
          ...selection,
          data_key: key,
          ...(start ? { start_period: start } : {}),
          ...(end ? { end_period: end } : {}),
          limit: 20,
          offset,
        });
    }
  } catch (e) {
    problem = message(e);
  }
  return (
    <>
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
        ABS dataset catalogue
      </h1>
      <form action={path} className="my-5 flex flex-wrap gap-3">
        <label className="min-w-0 flex-1 font-semibold">
          Search datasets by name or ID
          <input
            type="search"
            name="q"
            maxLength={160}
            defaultValue={q}
            className={control}
          />
        </label>
        <button className={button} type="submit">
          Search datasets
        </button>
      </form>
      {problem && (
        <p role="alert" className="my-4 rounded-lg bg-amber-50 p-4">
          {problem}
        </p>
      )}
      {inventory && (
        <section aria-label="Matching datasets">
          <p>
            {inventory.total_matches.toLocaleString("en-AU")} matching datasets.
          </p>
          <ul className="divide-y divide-slate-200">
            {inventory.items.map((item) => (
              <li className="py-3" key={item.agency + item.id + item.version}>
                <Link
                  prefetch={false}
                  className={link}
                  href={url({
                    dataset: item.id,
                    agency: item.agency,
                    version: item.version,
                  })}
                >
                  {item.name}
                </Link>
                <p className="text-sm text-slate-700">
                  {item.agency} · {item.id} · Version {item.version}
                </p>
              </li>
            ))}
          </ul>
          {inventory.next_offset !== null && (
            <Link
              className={link}
              href={url({ q, offset: String(inventory.next_offset) })}
            >
              Next datasets
            </Link>
          )}
          <SourceNote source={inventory.source} />
        </section>
      )}
      {schema && (
        <section className="space-y-5" aria-labelledby="dataset-title">
          <div>
            <h2 id="dataset-title" className="text-2xl font-bold">
              {schema.dataset.name}
            </h2>
            <p className="mt-1 text-sm">
              {schema.dataset.agency} · {schema.dataset.id} · Version{" "}
              {schema.dataset.version}
            </p>
          </div>
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer font-semibold">
              Dataset metadata sources
            </summary>
            {sources(schema.sources)}
          </details>
          <div>
            <h3 className="text-xl font-bold">Build an observation key</h3>
            <p className="mt-2">
              Enter codes in this order, separated by dots. Leave a position
              empty to include every code in that dimension.
            </p>
            <ol className="my-2 list-decimal pl-7">
              {schema.key_dimensions.map((d) => (
                <li key={d.id}>
                  <strong>{d.id}</strong>
                  {d.name !== d.id ? " · " + d.name : ""}
                </li>
              ))}
            </ol>
          </div>
          <form
            action={path}
            className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3"
          >
            {hidden(base)}
            <label className="font-semibold">
              Dimension
              <select
                className={control}
                name="dimension"
                defaultValue={dimension || schema.key_dimensions[0]?.id}
              >
                {schema.key_dimensions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="font-semibold">
              Find a code
              <input
                className={control}
                name="term"
                defaultValue={term}
                maxLength={160}
              />
            </label>
            <button type="submit" className={button}>
              Look up codes
            </button>
          </form>
          {codes && (
            <div>
              <h3 className="font-bold">
                {codes.total_matches.toLocaleString("en-AU")} matching codes for{" "}
                {dimension}
              </h3>
              <p className="text-sm">
                {codes.evidence_scope === "codelist_only"
                  ? "Codes in the published code list. Some combinations may have no observations."
                  : "Codes listed for this dataset."}
              </p>
              <ul className="my-2">
                {codes.items.map((c) => (
                  <li key={c.id}>
                    <strong>{c.id}</strong> · {c.name}
                  </li>
                ))}
              </ul>
              {codes.next_offset !== null && (
                <Link
                  className={link}
                  href={url({
                    ...base,
                    dimension,
                    term,
                    offset: String(codes.next_offset),
                  })}
                >
                  Next codes
                </Link>
              )}
              <details>
                <summary className="cursor-pointer">Code sources</summary>
                {sources(codes.sources)}
              </details>
            </div>
          )}
          <form
            action={path}
            className="grid gap-3 rounded-lg border bg-slate-50 p-4 sm:grid-cols-2"
          >
            {hidden(base)}
            <label className="font-semibold sm:col-span-2">
              Observation key
              <input
                className={control}
                required
                name="key"
                defaultValue={key}
                maxLength={260}
              />
            </label>
            <label className="font-semibold">
              Start period
              <input
                className={control}
                name="start"
                defaultValue={start}
                placeholder="2021 or 2021-Q1"
                maxLength={7}
              />
            </label>
            <label className="font-semibold">
              End period
              <input
                className={control}
                name="end"
                defaultValue={end}
                placeholder="2021 or 2021-Q4"
                maxLength={7}
              />
            </label>
            <button type="submit" className={button}>
              Get observations
            </button>
          </form>
          {observations && (
            <div>
              <h3 className="mb-2 text-xl font-bold">Observations</h3>
              {observations.rows.length ? (
                <div
                  role="region"
                  aria-label="Observation table, scroll horizontally for all columns"
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Arrow keys scroll the wide ABS table when its region receives focus.
                  tabIndex={0}
                  className="overflow-x-auto"
                >
                  <table className="min-w-full text-left text-sm">
                    <caption className="sr-only">
                      Published observations, codes, units and flags
                    </caption>
                    <thead>
                      <tr>
                        {observations.columns.map((c, i) => (
                          <th className="border-b p-2" scope="col" key={i}>
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {observations.rows.map((row, i) => (
                        <tr key={i}>
                          {row.map((v, j) => (
                            <td className="border-b p-2" key={j}>
                              {v || "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No observation rows were returned for this selection.</p>
              )}
              {observations.rows.length > 0 && (
                <p className="text-sm">A dash marks an empty ABS field.</p>
              )}
              {observations.next_offset !== null && (
                <Link
                  className={link}
                  href={url({
                    ...base,
                    key,
                    start,
                    end,
                    offset: String(observations.next_offset),
                  })}
                >
                  Next observations
                </Link>
              )}
              <SourceNote source={observations.source} />
            </div>
          )}
        </section>
      )}
    </>
  );
}
