export const censusWebPath = "/accessibility-map/statistics";
export const censusComparisons = [
  { value: "16350", label: "Penrith" },
  { value: "16260", label: "Parramatta" },
  { value: "14900", label: "Liverpool" },
];
type Area = {
  code: string;
  name: string;
  people: number | null;
  total: number | null;
  share: number | null;
  flags: string[];
};
export type CensusResult = {
  areas: Area[];
  retrieved: string;
  saved: boolean;
  sourceUrl: string;
};
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object";
}
function countOrMissing(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
  );
}

export function parseCensusResult(
  value: unknown,
  second: string,
): CensusResult {
  const invalid = () =>
    new Error("MapAble returned an unexpected Census comparison.");
  if (
    !isRecord(value) ||
    value.dataset !== "C21_G18_LGA" ||
    value.version !== "1.0.0" ||
    value.year !== 2021 ||
    value.geography !== "LGA2021" ||
    !Array.isArray(value.areas) ||
    value.areas.length !== 2 ||
    !isRecord(value.source)
  )
    throw invalid();
  const rows: Area[] = value.areas.map((row: unknown, i: number) => {
    if (
      !isRecord(row) ||
      row.code !== (i === 0 ? "10750" : second) ||
      typeof row.name !== "string" ||
      !countOrMissing(row.people) ||
      !countOrMissing(row.total) ||
      !(
        row.share === null ||
        (typeof row.share === "number" &&
          Number.isFinite(row.share) &&
          row.share >= 0 &&
          row.share <= 100)
      ) ||
      !Array.isArray(row.flags) ||
      !row.flags.every((flag: unknown) => typeof flag === "string")
    )
      throw invalid();
    return {
      code: String(row.code),
      name: row.name,
      people: row.people,
      total: row.total,
      share: row.share,
      flags: row.flags,
    };
  });
  const source = value.source,
    address = source.requested_url ?? source.source_url;
  if (
    typeof address !== "string" ||
    !address.startsWith("https://data.api.abs.gov.au/rest/data/") ||
    typeof source.retrieved_at_utc !== "string" ||
    !Number.isFinite(Date.parse(source.retrieved_at_utc)) ||
    !["live", "saved_abs_response"].includes(String(source.retrieval_mode))
  )
    throw invalid();
  return {
    areas: rows,
    retrieved: source.retrieved_at_utc,
    saved: source.retrieval_mode === "saved_abs_response",
    sourceUrl: address,
  };
}
