import { BASE, ConnectorError } from "./abs-contract.mjs";
import { savedProvenance, withPublicSnapshot } from "./abs-cache.mjs";

const MAX_BYTES = 8 * 1024 * 1024;
export const META_ACCEPT = "application/vnd.sdmx.structure+json;version=2.0";
export const CSV_ACCEPT = "application/vnd.sdmx.data+csv;labels=both";

export function absUrl(parts, params = {}) {
  const url = new URL(parts.join("/"), BASE);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, value);
  }
  return url;
}

async function readBounded(response, url) {
  const fail = () => new ConnectorError("response_too_large", "ABS returned more than 8 MiB. Narrow the upstream key, period or metadata references; pagination only limits the rows displayed.", { source_url: String(url) });
  if (Number(response.headers.get("content-length")) > MAX_BYTES) {
    await response.body?.cancel();
    throw fail();
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw fail(); }
      chunks.push(decoder.decode(value, { stream: true }));
    }
  } finally { reader.releaseLock(); }
  chunks.push(decoder.decode());
  return chunks.join("");
}

async function upstreamErrorTitle(response) {
  if (!response.body) return;
  const reader = response.body.getReader();
  try {
    const { value } = await reader.read();
    if (!value) return;
    const head = new TextDecoder().decode(value.subarray(0, 1800));
    const title = /<title[^>]*>([^<]{1,220})<\/title>/i.exec(head)?.[1]
      || (/^text\/plain/i.test(response.headers.get("content-type") || "") ? head.split(/[\r\n]/)[0] : "");
    return title?.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 160) || undefined;
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

async function readAbsResponse(response, url) {
  const source = { publisher: "Australian Bureau of Statistics", source_url: url.href, retrieved_at_utc: new Date().toISOString(),
    retrieval_mode: "live", ...savedProvenance(response) };
  if (!response.ok) {
    const status = response.status;
    const upstreamTitle = await upstreamErrorTitle(response);
    if (status >= 300 && status < 400) {
      throw new ConnectorError("abs_redirect", "ABS returned a redirect. The connector only reads the configured ABS endpoint.", { ...source, http_status: status });
    }
    const reasons = {
      400: "ABS rejected the selection. Check the dataset version, dimension order and allowed codes.",
      401: "The upstream service requires authentication for this request.",
      403: "The upstream service refused this request from the connector.",
      404: "ABS found no matching resource or records. Check the key, period and version. No count can be inferred.",
      406: "ABS cannot supply this resource in the requested representation. The source URL can also be opened in XML.",
      413: "ABS rejected the size of the query. Narrow the key, period or metadata references.",
      429: "ABS rate-limited this request. Retry later according to Retry-After when supplied.",
    };
    throw new ConnectorError("abs_http_" + status, reasons[status] || "The upstream request returned HTTP " + status + ".", {
      ...source, http_status: status, ...(upstreamTitle ? { upstream_title: upstreamTitle } : {}),
      ...(response.headers.has("retry-after") ? { retry_after: response.headers.get("retry-after") } : {}) });
  }
  const body = await readBounded(response, url);
  return { body, source, status: response.status, contentType: response.headers.get("content-type") || "" };
}

export async function requestAbs(url, accept, upstream) {
  const settings = typeof upstream === "function" ? { fetcher: upstream, mode: "live_only" } : upstream;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  const signal = settings.deadline ? AbortSignal.any([controller.signal, settings.deadline]) : controller.signal;
  try {
    const options = { method: "GET", cache: "no-store", headers: { Accept: accept }, redirect: "manual", signal };
    return await withPublicSnapshot(url.href, options, settings, response => readAbsResponse(response, url));
  } catch (error) {
    if (error instanceof ConnectorError) throw error;
    throw new ConnectorError(signal.aborted ? "abs_timeout" : "abs_unavailable",
      signal.aborted ? "The ABS request timed out. Narrow the query and try again." : "The ABS service could not be reached.",
      { source_url: url.href });
  } finally { clearTimeout(timer); }
}

export async function metadata(parts, params, fetcher) {
  const url = absUrl(parts, params);
  const { body, source, status } = await requestAbs(url, META_ACCEPT, fetcher);
  if (status === 204) return { data: {}, source };
  let message;
  try { message = JSON.parse(body); } catch { /* Report a clear provider response error below. */ }
  if (!message?.data || typeof message.data !== "object" || message.errors?.length) {
    throw new ConnectorError("invalid_abs_metadata", "The ABS response did not contain a usable SDMX structure message.", source);
  }
  if (message.meta?.prepared) source.message_prepared_at = message.meta.prepared;
  return { data: message.data, source };
}

export function localPage(items, offset, limit) {
  const page = items.slice(offset, offset + limit);
  return { items: page, total_matches: items.length, returned: page.length, offset,
    next_offset: offset + page.length < items.length ? offset + page.length : null };
}

export function matches(item, query = "") {
  function normalize(s) { return String(s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase(); }
  const text = normalize([item.id, item.name, item.type].filter(Boolean).join(" "));
  return normalize(query).trim().split(/\s+/).every(term => text.includes(term));
}

export function summary(item) {
  return { id: item.id, name: item.names?.en || item.name || item.id,
    ...(item.agencyID ? { agency: item.agencyID } : {}), ...(item.version ? { version: item.version } : {}) };
}
