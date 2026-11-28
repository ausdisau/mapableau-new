// Based on apigovau/api-descriptions, abs/DataAPI.openapi.yaml (Swagger 2.0, API 0.2.0).
export const SPEC = "https://raw.githubusercontent.com/apigovau/api-descriptions/master/abs/DataAPI.openapi.yaml";
export const BASE = "https://data.api.abs.gov.au/rest/";
export const GUIDE = "https://www.abs.gov.au/statistics/application-programming-interfaces-apis/data-api-user-guide";
export const TYPES = ["dataflow", "datastructure", "codelist", "conceptscheme", "categoryscheme", "contentconstraint", "actualconstraint", "agencyscheme", "categorisation", "hierarchicalcodelist"];
const metaDetails = ["full", "allstubs", "referencestubs", "referencepartial", "allcompletestubs", "referencecompletestubs"];
const identifier = { type: "string", minLength: 1, maxLength: 140, pattern: "^[A-Za-z0-9_][A-Za-z0-9_.-]*$" };
const id = description => ({ ...identifier, description });
const agency = { ...id("Maintaining agency, normally ABS."), default: "ABS" };
const version = id("Exact published version. Omit to request the latest available version.");
const dataset_id = id("Dataflow ID from search_datasets, e.g. C21_G18_LGA.");
const query = { type: "string", maxLength: 160, description: "Optional words or an identifier. All words must match the ID or English label." };
const paging = {
  offset: { type: "integer", minimum: 0, maximum: 1000000, default: 0, description: "Zero-based result offset; use next_offset for the next page." },
  limit: { type: "integer", minimum: 1, maximum: 100, default: 20, description: "Maximum items per page." },
};
const period = {
  type: "string", pattern: "^[0-9]{4}(?:-(?:S[12]|Q[1-4]|0[1-9]|1[0-2]))?$",
  description: "Inclusive year, semester, quarter or month, e.g. 2021, 2021-S1, 2021-Q1 or 2021-03.",
};
const choice = (values, description, fallback) => ({ type: "string", enum: values, description, ...(fallback ? { default: fallback } : {}) });
function tool(name, title, description, properties, required = []) {
  const source_mode = choice(["prefer_live", "live_only", "saved_only"], "prefer_live falls back to dated public ABS responses where available. live_only requires a fresh upstream read. saved_only restricts results to the saved catalogue and the 2021 Census G18 LGA extract for all persons and all ages.", "prefer_live");
  return { name, title, description, inputSchema: { type: "object", properties: { ...properties, source_mode }, required, additionalProperties: false },
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } };
}

export const TOOLS = [
  tool("search_datasets", "Search ABS datasets", "Search or browse ABS dataflows by title or ID. Returns real dataset IDs, versions and source provenance; use describe_dataset next.",
    { query, agency, ...paging }),
  tool("describe_dataset", "Describe an ABS dataset", "Get the published dataflow and its actual referenced data structure. Returns positional key dimensions, codelist references and separate time, measure and attribute information.",
    { dataset_id, agency, version }, ["dataset_id"]),
  tool("search_codes", "Find dimension codes", "Find or browse labelled values in a codelist returned by describe_dataset. A published code is not evidence that a particular combination has observations.",
    { codelist_id: id("Codelist ID from the dimension's codelist reference."), agency, version, query, ...paging }, ["codelist_id"]),
  tool("get_dimension_values", "Find codes used in a dataset", "Look up a dimension in its dataflow and combine published codes with an actual data constraint when it is unambiguous. Returns the evidence scope; a combination of individual codes still needs an observation check.",
    { dataset_id, dimension_id: id("Dimensional key ID returned by describe_dataset."), agency, version, query, ...paging }, ["dataset_id", "dimension_id"]),
  tool("get_observations", "Get ABS observations", "Query one ABS dataflow by ordered SDMX key and period. Returns labelled CSV columns and rows, including flags and units supplied by ABS, plus reproducible download links. Values remain source strings; empty values are not zero.",
    { dataset_id, agency, version, data_key: { type: "string", minLength: 1, maxLength: 260, description: "Ordered values separated by dots; + selects alternatives, an empty position is a wildcard. Use all with a period for small datasets." },
      start_period: period, end_period: period,
      detail: choice(["full", "dataonly", "serieskeysonly", "nodata"], "Use full to preserve reported attributes.", "full"),
      dimension_at_observation: id("Optional SDMX layout parameter, e.g. TIME_PERIOD or AllDimensions."),
      ...paging }, ["dataset_id", "data_key"]),
  tool("get_structure", "Inspect ABS metadata", "Browse any metadata family in the supplied API specification, fetch a latest or versioned structure, or request related structures. Returns a paginated inventory. Set include_definition for a small, specific definition.",
    { structure_type: choice(TYPES, "SDMX metadata family."), agency, structure_id: id("Specific structure ID. Omit for the collection."),
      version, references: choice(["none", "parents", "parentsandsiblings", "children", "descendants", "all", ...TYPES], "References to request for a specific structure."),
      detail: choice(metaDetails, "Optional level of metadata detail."), include_definition: { type: "boolean", default: false },
      query, ...paging }, ["structure_type"]),
];

export class ConnectorError extends Error {
  constructor(code, message, info = {}) {
    super(message);
    this.name = "ConnectorError";
    this.code = code;
    this.info = info;
  }
}
export function invalid(message) { throw new ConnectorError("invalid_input", message); }

export function argumentsFor(toolName, input) {
  const definition = TOOLS.find(item => item.name === toolName);
  if (!definition) throw new ConnectorError("unknown_tool", "Unknown tool. Use tools/list.");
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid("Tool arguments must be an object.");
  const { properties, required } = definition.inputSchema;
  for (const key of Object.keys(input)) if (!Object.hasOwn(properties, key)) invalid("Unknown argument: " + key);
  const values = {};
  for (const [key, rule] of Object.entries(properties)) {
    const value = Object.hasOwn(input, key) ? input[key] : rule.default;
    if (value === undefined) {
      if (required.includes(key)) invalid("Missing argument: " + key);
      continue;
    }
    if (rule.type === "integer") {
      if (!Number.isInteger(value) || value < rule.minimum || value > rule.maximum) invalid("Invalid range for " + key + ".");
    } else if (typeof value !== rule.type) invalid("Unexpected type for " + key + ".");
    if (typeof value === "string" && ((rule.minLength && value.length < rule.minLength) ||
        (rule.maxLength && value.length > rule.maxLength) || (rule.pattern && !new RegExp(rule.pattern).test(value)))) {
      invalid("Invalid value for " + key + ". " + (rule.description || ""));
    }
    if (rule.enum && !rule.enum.includes(value)) invalid("Unsupported value for " + key + ".");
    values[key] = value;
  }
  return values;
}
