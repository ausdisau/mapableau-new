import { describe, expect, it } from "vitest";

import { GET as getOperation } from "@/app/api/abs/[operation]/route";
import { GET as getDirectory, POST as callMcp } from "@/app/api/abs/route";
import { runTool } from "@/lib/abs/abs-mcp.mjs";
import {
  censusAreas,
  censusComparison,
  defaultAreas,
  type ObservationTable,
} from "@/lib/abs/census";
import { queryArguments } from "@/lib/abs/http";

const origin = "https://mapable.com.au";
function get(
  operation: string,
  args: Record<string, string> = {},
  headers?: HeadersInit,
) {
  return getOperation(
    new Request(
      origin + "/api/abs/" + operation + "?" + new URLSearchParams(args),
      { headers },
    ),
    { params: Promise.resolve({ operation }) },
  );
}
const flow = {
  dataset_id: "C21_G18_LGA",
  version: "1.0.0",
  source_mode: "saved_only",
};
const selection = {
  ...flow,
  data_key: "3._T.1+_T.10750+16350.LGA2021.1",
  start_period: "2021",
  end_period: "2021",
};

describe("public MapAble ABS integration", () => {
  it("serves the published counts, denominators, percentages and dated original even when ABS refuses the host", async () => {
    const refused = async () => new Response(null, { status: 403 });
    const result = await censusComparison(defaultAreas, "prefer_live", refused);
    expect(result.areas.map((a) => [a.name, a.people, a.total])).toEqual([
      ["Blacktown", 21032, 396776],
      ["Penrith", 12041, 217664],
    ]);
    expect(result.areas[0].share).toBeCloseTo(5.3, 1);
    expect(result.source).toMatchObject({
      retrieval_mode: "saved_abs_response",
      live_attempt: "http_403",
    });
    expect(result.source.requested_url).toContain("10750+16350");
    expect(result.source.source_url).toContain("/3._T....?");
    expect(result.source.sha256).toMatch(/^[a-f0-9]{64}$/);
    await expect(
      censusComparison(defaultAreas, "live_only", refused),
    ).rejects.toMatchObject({ code: "abs_http_403" });
  });
  it("recovers an interrupted body for covered reads while preserving live-only and size limits", async () => {
    const interrupted = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new TypeError("Response interrupted"));
          },
        }),
        { headers: { "content-type": "text/csv" } },
      );
    const saved = await censusComparison(
      defaultAreas,
      "prefer_live",
      interrupted,
    );
    expect(saved.source).toMatchObject({
      retrieval_mode: "saved_abs_response",
      live_attempt: "body_unavailable",
    });
    expect(saved.areas[0].people).toBe(21032);
    await expect(
      censusComparison(defaultAreas, "live_only", interrupted),
    ).rejects.toMatchObject({ code: "abs_unavailable" });
    const oversized = async () =>
      new Response("", {
        headers: {
          "content-type": "text/csv",
          "content-length": String(9 * 1024 * 1024),
        },
      });
    await expect(
      censusComparison(defaultAreas, "prefer_live", oversized),
    ).rejects.toMatchObject({ code: "response_too_large" });
  });

  it("honours one deadline throughout a multi-read lookup and still delivers the saved evidence", async () => {
    const deadline = new AbortController();
    const signals: boolean[] = [];
    const expired: typeof fetch = async (_input, init) => {
      deadline.abort();
      signals.push(init?.signal?.aborted === true);
      init?.signal?.throwIfAborted();
      throw new Error("Expected a shared deadline");
    };
    const args = {
      ...flow,
      source_mode: "prefer_live",
      dimension_id: "REGION_TYPE",
    };
    const values = await runTool(
      "get_dimension_values",
      args,
      expired,
      deadline.signal,
    );
    expect(signals.length).toBeGreaterThan(1);
    expect(signals.every(Boolean)).toBe(true);
    expect(values.items[0].id).toBe("LGA2021");
    expect(
      values.sources.every(
        (source: { live_attempt: string }) => source.live_attempt === "timeout",
      ),
    ).toBe(true);
    await expect(
      runTool(
        "get_dimension_values",
        { ...args, source_mode: "live_only" },
        expired,
        deadline.signal,
      ),
    ).rejects.toMatchObject({ code: "abs_timeout" });
  });

  it("reads SDMX data types and keeps component-level exclusions out of allowed-code evidence", async () => {
    const artefact = { id: "TEST", agencyID: "ABS", version: "1.0.0" };
    const dimensions = [
      {
        id: "AREA",
        position: 1,
        localRepresentation: {
          enumeration: "Codelist=ABS:AREAS(1.0.0)",
          format: { dataType: "Integer" },
        },
      },
    ];
    const upstream: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes("/codelist/")) {
        return Response.json({
          data: {
            codelists: [
              { ...artefact, id: "AREAS", codes: [{ id: "A" }, { id: "B" }] },
            ],
          },
        });
      }
      if (url.searchParams.get("references") === "actualconstraint") {
        return Response.json({
          data: {
            dataConstraints: [
              {
                role: "actual",
                cubeRegions: [
                  {
                    include: true,
                    keyValues: [
                      { id: "AREA", include: false, values: [{ value: "A" }] },
                    ],
                  },
                ],
              },
            ],
          },
        });
      }
      return Response.json({
        data: {
          dataflows: [
            { ...artefact, structure: "DataStructure=ABS:TEST(1.0.0)" },
          ],
          dataStructures: [
            {
              ...artefact,
              dataStructureComponents: { dimensionList: { dimensions } },
            },
          ],
        },
      });
    };
    const args = {
      dataset_id: "TEST",
      version: "1.0.0",
      source_mode: "live_only",
    };
    const schema = await runTool("describe_dataset", args, upstream);
    expect(schema.key_dimensions[0].value_type).toBe("Integer");
    const result = await runTool(
      "get_dimension_values",
      { ...args, dimension_id: "AREA" },
      upstream,
    );
    expect(result.evidence_scope).toBe("codelist_only");
    expect(result.items.map((x: { id: string }) => x.id)).toEqual(["A", "B"]);
  });
  it("delivers all six operations at same-origin public routes", async () => {
    expect((await (await getDirectory()).json()).tools).toHaveLength(6);
    const dataset = await get("search_datasets", {
      query: flow.dataset_id,
      source_mode: "saved_only",
    });
    expect((await dataset.json()).items[0].id).toBe(flow.dataset_id);
    const schema = await (await get("describe_dataset", flow)).json();
    expect(schema.key_dimensions.map((x: { id: string }) => x.id)).toEqual([
      "SEXP",
      "AGEP",
      "ASSNP",
      "REGION",
      "REGION_TYPE",
      "STATE",
    ]);
    const codes = await (
      await get("search_codes", {
        codelist_id: "CL_LGA_2021",
        query: "Penrith",
        source_mode: "saved_only",
      })
    ).json();
    expect(codes.items[0].id).toBe("16350");
    const values = await (
      await get("get_dimension_values", {
        ...flow,
        dimension_id: "REGION_TYPE",
      })
    ).json();
    expect(values.items[0].id).toBe("LGA2021");
    const metadata = await (
      await get("get_structure", {
        structure_type: "dataflow",
        structure_id: flow.dataset_id,
        version: flow.version,
        source_mode: "saved_only",
      })
    ).json();
    expect(metadata.items[0].id).toBe(flow.dataset_id);
    expect(
      (await (await get("get_observations", selection)).json()).total_rows,
    ).toBe(4);
  });
  it("keeps zero, unavailable values, flags and census geography distinct", async () => {
    const table: ObservationTable = await (
      await get("get_observations", selection)
    ).json();
    const col = (key: string) => table.columns.indexOf(key);
    const row = table.rows.find(
      (r) => r[col("REGION")] === "10750" && r[col("ASSNP")] === "1",
    )!;
    row[col("OBS_VALUE")] = "0";
    table.columns.push("OBS_STATUS");
    row.push("F");
    expect(censusAreas(table, defaultAreas)[0]).toMatchObject({
      people: 0,
      share: 0,
      flags: ["F"],
    });
    row[col("OBS_VALUE")] = "";
    expect(censusAreas(table, defaultAreas)[0]).toMatchObject({
      people: null,
      share: null,
    });
    table.rows.push(row);
    expect(() => censusAreas(table, defaultAreas)).toThrow();
    table.rows.pop();
    row[col("REGION_TYPE")] = "SA3";
    expect(() => censusAreas(table, defaultAreas)).toThrow();
  });
  it("rejects invalid callers and queries and preserves empty selections", async () => {
    expect((await get("census", { areas: "../../anything" })).status).toBe(400);
    expect((await get("census", { source_mode: "silent-cache" })).status).toBe(
      400,
    );
    expect((await get("census", { url: "https://example.com" })).status).toBe(
      400,
    );
    expect(
      (await get("census", {}, { Origin: "https://example.net" })).status,
    ).toBe(403);
    expect((await get("search_datasets", { offset: "junk" })).status).toBe(400);
    expect((await get("unlisted")).status).toBe(404);
    expect(() =>
      queryArguments("search_datasets", new URLSearchParams("query=a&query=b")),
    ).toThrow();
    const single = await (
      await get("census", { source_mode: "saved_only", areas: "16350,16350" })
    ).json();
    expect(single.areas).toHaveLength(1);
    const empty = await (
      await get("search_datasets", {
        query: "xyzzzzzy",
        source_mode: "saved_only",
      })
    ).json();
    expect(empty.items).toEqual([]);
  });
  it("runs a real read over MapAble's MCP endpoint", async () => {
    const response = await callMcp(
      new Request(origin + "/api/abs", {
        method: "POST",
        body: JSON.stringify({
          id: 3,
          jsonrpc: "2.0",
          method: "tools/call",
          params: { name: "get_observations", arguments: selection },
        }),
      }),
    );
    const rpc = await response.json();
    expect(rpc.result.structuredContent.total_rows).toBe(4);
    expect(rpc.result.structuredContent.source.retrieval_mode).toBe(
      "saved_abs_response",
    );
  });
});
