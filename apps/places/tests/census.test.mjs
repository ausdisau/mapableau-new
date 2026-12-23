import test from "node:test";
import assert from "node:assert/strict";
import { parseCensusResult } from "../src/census.ts";
const raw = {
  dataset: "C21_G18_LGA",
  version: "1.0.0",
  geography: "LGA2021",
  year: 2021,
  areas: [
    {
      code: "10750",
      name: "Blacktown",
      people: 0,
      total: 100,
      share: 0,
      flags: [],
    },
    {
      code: "16350",
      name: "Penrith",
      people: null,
      total: 200,
      share: null,
      flags: ["M"],
    },
  ],
  source: {
    retrieval_mode: "saved_abs_response",
    retrieved_at_utc: "2026-11-28T07:53:40Z",
    source_url: "https://data.api.abs.gov.au/rest/data/test",
  },
};
test("Census numbers, missing values and provenance reach native text unchanged", () => {
  const result = parseCensusResult(raw, "16350");
  assert.equal(result.saved, true);
  assert.equal(result.areas[0].people, 0);
  assert.equal(result.areas[1].people, null);
  assert.deepEqual(result.areas[1].flags, ["M"]);
});
test("unexpected geography, mode, selection or source does not appear as a comparison", () => {
  for (const data of [
    { ...raw, geography: "SA3" },
    { ...raw, source: { ...raw.source, retrieval_mode: "unknown" } },
    { ...raw, source: { ...raw.source, source_url: "https://example.net/" } },
    { ...raw, areas: raw.areas.slice().reverse() },
  ]) {
    assert.throws(() => parseCensusResult(data, "16350"));
  }
});
