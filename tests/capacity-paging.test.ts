import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { PAGE_SIZE, readAllPages } from "@/intelligence/capacity/live-capacity-service";

type Row = { id: string };

/** A fake keyset-paged table of `total` rows with ids r0000, r0001, ... */
function table(total: number) {
  const rows: Row[] = Array.from({ length: total }, (_, i) => ({ id: `r${String(i).padStart(4, "0")}` }));
  const calls: Array<{ afterId: string | undefined; limit: number }> = [];
  const readPage = async (afterId: string | undefined, limit: number) => {
    calls.push({ afterId, limit });
    const start = afterId ? rows.findIndex((row) => row.id === afterId) + 1 : 0;
    return rows.slice(start, start + limit);
  };
  return { readPage, calls };
}

describe("Capacity paging", () => {
  it("reads past the first page so nobody is dropped by query position", async () => {
    const { readPage, calls } = table(120);
    const result = await readAllPages(readPage, (row) => row.id);

    expect(result.items).toHaveLength(120);
    expect(result.coverage).toEqual({ checked: 120, complete: true });
    expect(calls.map((call) => call.afterId)).toEqual([undefined, "r0049", "r0099"]);
  });

  it("reads an exact multiple of the page size and stops on the empty page", async () => {
    const { readPage } = table(PAGE_SIZE * 2);
    const result = await readAllPages(readPage, (row) => row.id);
    expect(result.coverage).toEqual({ checked: PAGE_SIZE * 2, complete: true });
  });

  it("says the search was incomplete when more rows exist past the cap", async () => {
    const { readPage, calls } = table(160);
    const result = await readAllPages(readPage, (row) => row.id, 100);

    expect(result.items).toHaveLength(100);
    expect(result.coverage).toEqual({ checked: 100, complete: false });
    expect(calls.at(-1)).toEqual({ afterId: "r0099", limit: 1 });
  });

  it("says the search was complete when the cap lands exactly on the last row", async () => {
    const { readPage } = table(100);
    const result = await readAllPages(readPage, (row) => row.id, 100);
    expect(result.coverage).toEqual({ checked: 100, complete: true });
  });
});
