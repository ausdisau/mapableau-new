import { ConnectorError, invalid } from "./abs-contract.mjs";
import { localPage, matches, metadata, summary } from "./abs-client.mjs";

function ref(urn) {
  if (typeof urn !== "string") return null;
  const match = /=([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+)\(([A-Za-z0-9_.-]+)\)$/.exec(urn);
  return match ? { agency: match[1], id: match[2], version: match[3] } : null;
}
function specific(type, agency, id, version) {
  return [type, agency, id, ...(version ? [version] : [])];
}
function matchId(x, agency, id, version) {
  return x.id === id && (!agency || agency === "all" || x.agencyID === agency) &&
    (!version || version === "latest" || x.version === version);
}
function missing(label, source) { throw new ConnectorError("metadata_not_found", "The response did not include the requested " + label + ".", source); }
function asList(v) { return Array.isArray(v) ? v : v ? [v] : []; }

export async function searchDatasets(args, fetcher) {
  const { data, source } = await metadata(["dataflow", args.agency], { detail: "allstubs" }, fetcher);
  const flows = (data.dataflows || []).map(summary).filter(x => matches(x, args.query));
  return { ...localPage(flows, args.offset, args.limit), source };
}

export async function describeDataset(args, fetcher) {
  const result = await metadata(specific("dataflow", args.agency, args.dataset_id, args.version), { references: "datastructure" }, fetcher);
  const flow = (result.data.dataflows || []).find(x => matchId(x, args.agency, args.dataset_id, args.version));
  if (!flow) missing("dataflow", result.source);
  const structureRef = ref(flow.structure);
  if (!structureRef) missing("SDMX data structure reference", result.source);
  const isDsd = x => matchId(x, structureRef.agency, structureRef.id, structureRef.version);
  let structure = (result.data.dataStructures || []).find(isDsd);
  const sources = [result.source];
  if (!structure?.dataStructureComponents) {
    const extra = await metadata(specific("datastructure", structureRef.agency, structureRef.id, structureRef.version), { references: "none" }, fetcher);
    sources.push(extra.source);
    structure = (extra.data.dataStructures || []).find(isDsd);
  }
  if (!structure?.dataStructureComponents?.dimensionList) missing("dimension list", sources.at(-1));
  const components = structure.dataStructureComponents;
  const dims = components.dimensionList;
  function component(x) {
    const format = x.localRepresentation?.format;
    const valueType = format?.dataType ?? format?.textType;
    return { id: x.id, name: x.names?.en || x.name || x.id, position: x.position ?? null,
      concept: x.conceptIdentity || null, codelist: ref(x.localRepresentation?.enumeration),
      ...(valueType ? { value_type: valueType } : {}) };
  }
  const keyDimensions = [...asList(dims.dimensions), ...asList(dims.measureDimensions || dims.measureDimension)]
    .filter(x => x.type !== "TimeDimension").sort((a, b) => Number(a.position) - Number(b.position)).map(component);
  return { dataset: summary(flow), data_structure: structureRef, key_dimensions: keyDimensions,
    time_dimensions: [...asList(dims.timeDimension || dims.timeDimensions), ...asList(dims.dimensions).filter(x => x.type === "TimeDimension")].map(component),
    measures: asList(components.measureList?.measures || components.measureList?.primaryMeasure).map(component),
    attributes: asList(components.attributeList?.attributes).map(component), sources };
}

async function codeList(agency, id, version, fetcher) {
  const result = await metadata(specific("codelist", agency, id, version), { references: "none" }, fetcher);
  const list = (result.data.codelists || []).find(x => matchId(x, agency, id, version));
  if (!list) missing("codelist", result.source);
  return { codelist: summary(list), items: asList(list.codes).map(summary), source: result.source };
}
export async function searchCodes(args, fetcher) {
  const { codelist, items, source } = await codeList(args.agency, args.codelist_id, args.version, fetcher);
  return { codelist, ...localPage(items.filter(x => matches(x, args.query)), args.offset, args.limit), source };
}

function appliesToFlow(constraint, flow, at) {
  if (constraint.role && String(constraint.role).toLowerCase() !== "actual") return false;
  const flows = asList(constraint.constraintAttachment?.dataflows);
  if (flows.length && !flows.some(urn => {
    const target = ref(urn);
    return target && target.agency === flow.agency && target.id === flow.id && target.version === flow.version;
  })) return false;
  // ABS publishes superseded and future validity windows alongside the current one.
  function instant(value) {
    return Date.parse(/T/.test(value) && !/(Z|[+-]\d\d:\d\d)$/i.test(value) ? value + "Z" : value);
  }
  return (!constraint.validFrom || instant(constraint.validFrom) <= at) &&
    (!constraint.validTo || at <= instant(constraint.validTo));
}

export async function dimensionValues(args, fetcher) {
  const schema = await describeDataset(args, fetcher);
  const dim = schema.key_dimensions.find(x => x.id === args.dimension_id);
  if (!dim) invalid("Unknown key dimension. Valid dimensions are " + schema.key_dimensions.map(x => x.id).join(", ") + ".");
  const flow = schema.dataset;
  const sources = [...schema.sources];
  let actual;
  try {
    actual = await metadata(specific("dataflow", flow.agency, flow.id, flow.version), { references: "actualconstraint" }, fetcher);
    sources.push(actual.source);
  } catch (error) {
    if (!(error instanceof ConnectorError) || !["abs_http_400", "abs_http_404", "abs_http_406"].includes(error.code)) throw error;
    sources.push({ source_url: error.info.source_url, status: error.code });
  }
  const received = actual?.data?.dataConstraints || actual?.data?.contentConstraints || [];
  const effectiveAt = Date.parse(actual?.source.retrieved_at_utc || "");
  const constraints = received.filter(c => appliesToFlow(c, flow, effectiveAt));
  // Complex or excluding cubes cannot be intersected safely without the whole key.
  const cubes = constraints.length === 1 && !asList(constraints[0].dataKeySets).length ? asList(constraints[0].cubeRegions) : [];
  const rule = cubes.length === 1 && cubes[0].include === true ? cubes[0].keyValues?.find(x => x.id === dim.id) : undefined;
  const hasSimpleValues = rule?.include !== false && Array.isArray(rule?.values) && rule.values.length > 0 &&
    rule.values.every(x => typeof x.value === "string" && x.include !== false && x.cascadeValues !== true && !x.timeRange && !x.valueRange);
  const allowed = hasSimpleValues ? new Set(rule.values.map(x => x.value)) : null;
  let codes = [], evidenceScope;
  if (dim.codelist) {
    const ref = dim.codelist;
    const list = await codeList(ref.agency, ref.id, ref.version, fetcher);
    sources.push(list.source);
    const byCode = new Map(list.items.map(x => [x.id, x]));
    codes = allowed ? [...allowed].map(id => byCode.get(id) || { id, name: id }) : list.items;
    evidenceScope = allowed ? "dataset_constraint_and_codelist" : "codelist_only";
  } else if (allowed) {
    codes = [...allowed].map(id => ({ id, name: id }));
    evidenceScope = "dataset_constraint_only";
  } else {
    throw new ConnectorError("no_enumerated_codes", "The dimension has no enumerable codelist or simple actual constraint. Inspect its representation and enter a supported value.", { sources });
  }
  return { dataset: flow, dimension: dim.id, codelist: dim.codelist, evidence_scope: evidenceScope,
    ...localPage(codes.filter(x => matches(x, args.query)), args.offset, args.limit), sources };
}

export async function getStructure(args, fetcher) {
  const specificId = args.structure_id && args.structure_id !== "all";
  if (args.version && !args.structure_id) invalid("Supply structure_id when requesting a structure version.");
  if (args.references && !args.structure_id) invalid("The agency collection path has no references parameter. Supply a structure_id.");
  if (args.include_definition && !specificId) invalid("Choose a specific structure_id for include_definition.");
  const parts = [args.structure_type, args.agency, ...[args.structure_id, args.version].filter(Boolean)];
  const { data, source } = await metadata(parts, { detail: args.detail || (specificId ? "full" : "allstubs"), references: args.references }, fetcher);
  const inventory = [];
  for (const [type, objects] of Object.entries(data)) {
    if (!Array.isArray(objects)) continue;
    for (const obj of objects) {
      if (!obj?.id) continue;
      const item = { type, ...summary(obj) };
      if (matches(item, args.query)) inventory.push({ item, obj });
    }
  }
  const page = localPage(inventory, args.offset, args.limit);
  const items = page.items.map(x => x.item);
  const payload = { ...page, items, source };
  if (args.include_definition) {
    let remaining = 36000;
    for (const [i, { obj }] of page.items.entries()) {
      const size = JSON.stringify(obj).length;
      if (size <= remaining) { items[i].definition = obj; remaining -= size; }
      else items[i].definition_status = "Definition exceeds the response size limit. Use the source URL for the complete metadata or search_codes for a codelist.";
    }
  }
  return payload;
}
