import { BASE, ConnectorError } from "./abs-contract.mjs";
import { filterCsv } from "./abs-csv.mjs";
import { bodies, responses } from "./abs-public-snapshot.mjs";

const records = new WeakMap();
export const savedProvenance = response => records.get(response);
const censusFlow = "ABS,C21_G18_LGA,1.0.0";
const dimensions = ["SEXP", "AGEP", "ASSNP", "REGION", "REGION_TYPE", "STATE"];
const censusSlice = Object.keys(responses).find(url => url.includes("/data/" + censusFlow + "/"));
function lookup(href) {
  if (Object.hasOwn(responses, href)) return { href };
  const url = new URL(href);
  const [, flow, key] = url.pathname.slice("/rest/".length).split("/");
  if (!censusSlice || !url.pathname.startsWith("/rest/data/") ||
      ![censusFlow, "ABS,C21_G18_LGA"].includes(flow) ||
      url.searchParams.get("startPeriod") !== "2021" || url.searchParams.get("endPeriod") !== "2021" ||
      url.searchParams.get("detail") !== "full" || url.searchParams.has("dimensionAtObservation") ||
      url.searchParams.get("format") !== "csvfilewithlabels") return null;
  const parts = key.split(".");
  // The saved slice covers every value of the last four dimensions for persons of all ages.
  if (parts.length !== dimensions.length || parts[0] !== "3" || parts[1] !== "_T") return null;
  const selections = {};
  parts.forEach((part, i) => { if (part) selections[dimensions[i]] = new Set(part.split("+")); });
  return { href: censusSlice, selections };
}

async function readSaved(candidate, requested, attempt) {
  const entry = responses[candidate.href];
  const compressed = Uint8Array.from(atob(bodies[entry.sha256]), char => char.charCodeAt(0));
  const stream = new Response(compressed).body.pipeThrough(new DecompressionStream("gzip"));
  const full = await new Response(stream).text();
  const response = new Response(candidate.selections ? filterCsv(full, candidate.selections) : full, {
    headers: { "Content-Type": entry.content_type },
  });
  records.set(response, { retrieval_mode: "saved_abs_response", source_url: candidate.href,
    requested_url: requested, retrieved_at_utc: entry.retrieved_at_utc, served_at_utc: new Date().toISOString(),
    attribution: "Source: Australian Bureau of Statistics. © Commonwealth of Australia.",
    licence_url: "https://creativecommons.org/licenses/by/4.0/",
    sha256: entry.sha256, live_attempt: attempt,
    ...(candidate.selections ? { selection: "Filtered from the cited ABS table for all persons and all ages in 2021." } : {}) });
  return response;
}

// Consume the response inside the fallback boundary: fetch can resolve before its body arrives.
export async function withPublicSnapshot(href, options, { fetcher, mode }, consume) {
  if (!href.startsWith(BASE)) throw new ConnectorError("invalid_source", "Only the configured ABS origin is supported.");
  const candidate = mode === "live_only" ? null : lookup(href);
  const saved = async reason => consume(await readSaved(candidate, href, reason));
  if (mode === "saved_only") {
    if (!candidate) throw new ConnectorError("outside_snapshot", "This request is outside the saved catalogue and Census extract. Use live_only on a network with ABS access.", { source_url: href });
    return saved("not_requested");
  }

  let response;
  try {
    response = await fetcher(href, options);
  } catch (error) {
    if (!candidate) throw error;
    return saved(options.signal.aborted ? "timeout" : "unreachable");
  }
  if (candidate && ([403, 408, 429].includes(response.status) || response.status >= 500)) {
    await response.body?.cancel();
    return saved("http_" + response.status);
  }
  try {
    return await consume(response);
  } catch (error) {
    if (!candidate || !response.ok || error instanceof ConnectorError) throw error;
    return saved(options.signal.aborted ? "timeout" : "body_unavailable");
  }
}
