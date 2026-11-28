import { ConnectorError, invalid } from "./abs-contract.mjs";
import { absUrl, CSV_ACCEPT, requestAbs } from "./abs-client.mjs";
import { csvPage } from "./abs-csv.mjs";
export { csvPage } from "./abs-csv.mjs";

function monthBounds(period) {
  const [year, part] = period.split("-");
  const base = Number(year) * 12;
  if (!part) return [base, base + 11];
  const span = part[0] === "Q" ? 3 : part[0] === "S" ? 6 : 1;
  const n = Number(span === 1 ? part : part.slice(1));
  return [base + (n - 1) * span, base + n * span - 1];
}

export async function getObservations(args, fetcher) {
  if (args.start_period && args.end_period && monthBounds(args.start_period)[0] > monthBounds(args.end_period)[1]) {
    invalid("start_period is later than end_period.");
  }
  let key = args.data_key;
  if (key !== "all") {
    if (!key.split(".").every(part => !part || part.split("+").every(code => /^[A-Za-z0-9_@-]+$/.test(code)))) {
      invalid("Use dimension codes, dots and + alternatives in data_key. Empty dimension positions are wildcards.");
    }
    if (/^\.+$/.test(key)) key = "all";
  }
  if (key === "all" && !args.start_period && !args.end_period) invalid("For an all-wildcard query, specify a period or a narrower data_key.");
  const flow = [args.agency, args.dataset_id, ...(args.version ? [args.version] : [])].join(",");
  const params = { startPeriod: args.start_period, endPeriod: args.end_period, detail: args.detail,
    dimensionAtObservation: args.dimension_at_observation, format: "csvfilewithlabels" };
  const url = absUrl(["data", flow, key], params);
  const { body, source, status, contentType } = await requestAbs(url, CSV_ACCEPT, fetcher);
  if (status !== 204 && !/csv/i.test(contentType)) {
    throw new ConnectorError("unexpected_abs_format", "ABS did not return the requested labelled CSV.", source);
  }
  let result;
  try { result = csvPage(body, args.offset, args.limit); }
  catch (error) { if (error instanceof ConnectorError) Object.assign(error.info, source); throw error; }
  if (status !== 204 && !result.columns.length) throw new ConnectorError("invalid_abs_csv", "The successful response had no CSV header.", source);
  if (result.columns.length && ["full", "dataonly"].includes(args.detail) && !result.columns.includes("OBS_VALUE")) {
    throw new ConnectorError("missing_observation_column", "ABS returned a table without its observation value column.", source);
  }
  const downloads = { labelled_csv: url.href };
  for (const format of ["jsondata", "genericdata"]) {
    const link = new URL(url); link.searchParams.set("format", format); downloads[format] = link.href;
  }
  return { dataset_id: args.dataset_id, requested_version: args.version || "latest", data_key: key, detail: args.detail,
    period: { start: args.start_period || null, end: args.end_period || null },
    ...result, source, downloads };
}
