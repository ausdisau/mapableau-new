import { TOOLS, argumentsFor, ConnectorError } from "./abs-contract.mjs";
import { searchDatasets, describeDataset, searchCodes, dimensionValues, getStructure } from "./abs-metadata.mjs";
import { getObservations } from "./abs-observations.mjs";
import { withPublicSnapshot } from "./abs-cache.mjs";

const actions = { search_datasets: searchDatasets, describe_dataset: describeDataset, search_codes: searchCodes,
  get_dimension_values: dimensionValues, get_structure: getStructure, get_observations: getObservations };
const versions = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];
const serverInfo = { name: "abs-data-connector", title: "ABS Data Connector", version: "1.0.0" };
const instructions = "Read public ABS aggregates. Search for a dataflow, inspect its ordered dimensions, look up codes, then request observations. Cite the source URL, reference period, geography and dataset version. Report the original ABS retrieval date and distinguish saved_abs_response from live. Preserve flags, missing values and units.";

export async function runTool(name, args, fetcher = fetch) {
  const checked = argumentsFor(name, args);
  return actions[name](checked, withPublicSnapshot(fetcher, checked.source_mode));
}
function blocks(structured, error = false) {
  return { content: [{ type: "text", text: JSON.stringify(structured) }], structuredContent: structured, ...(error ? { isError: true } : {}) };
}
function json(value, status = 200) {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}
function fail(id, code, message, status = 200) {
  return json({ jsonrpc: "2.0", id, error: { code, message } }, status);
}
async function parseMessage(request) {
  if (Number(request.headers.get("content-length")) > 16384) throw new RangeError();
  if (!request.body) throw new SyntaxError();
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let bytes = 0, body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 16384) { await reader.cancel(); throw new RangeError(); }
      body += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(body + decoder.decode());
}
export async function handleMcp(request, fetcher = fetch) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  let msg;
  try { msg = await parseMessage(request); }
  catch (error) { return fail(null, -32700, error instanceof RangeError ? "Request too large." : "Invalid JSON.", error instanceof RangeError ? 413 : 400); }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(null, -32600, "Invalid JSON-RPC request.", 400);
  if (!Object.hasOwn(msg, "id")) return new Response(null, { status: 202 });
  const { id, method, params = {} } = msg;
  if (id === null || !["string", "number"].includes(typeof id)) return fail(null, -32600, "Invalid request ID.", 400);
  if (params === null || typeof params !== "object" || Array.isArray(params)) return fail(id, -32602, "Expected object parameters.");
  let result;
  switch (method) {
    case "server/discover":
      result = { supportedVersions: [versions[0]], capabilities: { tools: {} }, serverInfo, instructions }; break;
    case "initialize":
      result = { protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0], capabilities: { tools: {} }, serverInfo, instructions }; break;
    case "ping": result = {}; break;
    case "tools/list": result = { tools: TOOLS }; break;
    case "tools/call":
      if (typeof params.name !== "string") return fail(id, -32602, "A tool name is required.");
      try { result = blocks(await runTool(params.name, params.arguments === undefined ? {} : params.arguments, fetcher)); }
      catch (error) {
        result = error instanceof ConnectorError ? blocks({ code: error.code, message: error.message, ...error.info }, true)
          : blocks({ code: "connector_error", message: "The connector could not process the upstream result." }, true);
      }
      break;
    default: return fail(id, -32601, "Method not found.");
  }
  return json({ jsonrpc: "2.0", id, result });
}
