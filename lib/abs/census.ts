import { ConnectorError } from "./abs-contract.mjs";
import { runTool } from "./abs-mcp.mjs";

export const areaNames: Readonly<Record<string, string>> = {
  "10750": "Blacktown",
  "10900": "Blue Mountains",
  "11450": "Camden",
  "11500": "Campbelltown (NSW)",
  "12380": "Cumberland",
  "12850": "Fairfield",
  "13800": "Hawkesbury",
  "14900": "Liverpool",
  "16260": "Parramatta",
  "16350": "Penrith",
  "17420": "The Hills Shire",
  "18400": "Wollondilly",
};
export const defaultAreas = ["10750", "16350"];
export const censusDataset = "C21_G18_LGA";
export const censusVersion = "1.0.0";
export type SourceMode = "prefer_live" | "live_only" | "saved_only";
export type AbsSource = {
  source_url: string;
  requested_url?: string;
  retrieved_at_utc: string;
  retrieval_mode: "live" | "saved_abs_response";
  live_attempt?: string;
  sha256?: string;
};
export type ObservationTable = {
  columns: string[];
  rows: string[][];
  source: AbsSource;
  next_offset: number | null;
};
type Cell = { count: number | null; flag: string };
export type CensusArea = {
  code: string;
  name: string;
  people: number | null;
  total: number | null;
  share: number | null;
  flags: string[];
};

export function parseAreaCodes(input: string | undefined): string[] {
  if (input === undefined) return defaultAreas;
  const parts = input.split(",");
  if (
    !parts.length ||
    parts.length > 2 ||
    parts.some((code) => !Object.hasOwn(areaNames, code))
  ) {
    throw new ConnectorError(
      "invalid_input",
      "Select up to two of the listed Western Sydney council areas.",
    );
  }
  return [...new Set(parts)];
}
export function sourceMode(input?: string): SourceMode {
  if (input === undefined || input === "prefer_live") return "prefer_live";
  if (input === "live_only" || input === "saved_only") return input;
  throw new ConnectorError(
    "invalid_input",
    "Choose prefer_live, live_only or saved_only.",
  );
}

// Published total includes people who did not state an assistance need. Keep both source cells.
export function censusAreas(
  table: ObservationTable,
  areas: string[],
): CensusArea[] {
  const cells = new Map<string, Cell>();
  const column = (key: string) => table.columns.indexOf(key);
  const expected = {
    STRUCTURE_ID: "ABS:C21_G18_LGA(1.0.0)",
    SEXP: "3",
    AGEP: "_T",
    REGION_TYPE: "LGA2021",
    STATE: "1",
    TIME_PERIOD: "2021",
  };
  const required = [...Object.keys(expected), "REGION", "ASSNP", "OBS_VALUE"];
  if (table.rows.length && required.some((key) => column(key) < 0)) {
    throw new ConnectorError(
      "invalid_abs_data",
      "ABS returned an unexpected Census table.",
    );
  }
  for (const row of table.rows) {
    const field = (key: string) => row[column(key)] ?? "";
    const area = field("REGION"),
      measure = field("ASSNP");
    const key = area + "." + measure;
    if (
      !areas.includes(area) ||
      !["1", "_T"].includes(measure) ||
      cells.has(key) ||
      Object.entries(expected).some(([id, value]) => field(id) !== value)
    ) {
      throw new ConnectorError(
        "invalid_abs_data",
        "The ABS rows do not match the requested Census selection.",
      );
    }
    const raw = field("OBS_VALUE").trim();
    const count =
      /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
        ? Number(raw)
        : null;
    cells.set(key, {
      count,
      flag: [field("OBS_STATUS"), field("Observation Status")]
        .filter(Boolean)
        .join(" "),
    });
  }
  return areas.map((code) => {
    const need = cells.get(code + ".1"),
      population = cells.get(code + "._T");
    const people = need?.count ?? null,
      total = population?.count ?? null;
    const share =
      people !== null && total !== null && total > 0
        ? (people * 100) / total
        : null;
    return {
      code,
      name: areaNames[code],
      people,
      total,
      share,
      flags: [
        ...new Set(
          [need?.flag, population?.flag].filter((x): x is string => Boolean(x)),
        ),
      ],
    };
  });
}
export async function censusComparison(
  areas: string[],
  mode: SourceMode,
  fetcher = fetch,
) {
  const result: ObservationTable = await runTool(
    "get_observations",
    {
      dataset_id: censusDataset,
      version: censusVersion,
      start_period: "2021",
      end_period: "2021",
      data_key: "3._T.1+_T." + areas.join("+") + ".LGA2021.1",
      limit: areas.length * 2,
      source_mode: mode,
    },
    fetcher,
  );
  return {
    dataset: censusDataset,
    version: censusVersion,
    year: 2021,
    geography: "LGA2021",
    areas: censusAreas(result, areas),
    source: result.source,
  };
}
