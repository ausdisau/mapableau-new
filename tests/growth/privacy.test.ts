import { describe, expect, it } from "vitest";

import {
  GROWTH_FORBIDDEN_IMPORT_PREFIXES,
  validateGrowthContentText,
} from "@/lib/growth/privacy/guards";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

describe("Growth privacy guards", () => {
  it("rejects sensitive care / NDIS payloads", () => {
    const result = validateGrowthContentText(
      "Upload this participant care plan and NDIS funding package",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("sensitive_payload_rejected");
  });

  it("rejects fabricated engagement instructions", () => {
    const result = validateGrowthContentText("Please buy followers today");
    expect(result.ok).toBe(false);
  });

  it("rejects unverified registration claims", () => {
    const result = validateGrowthContentText(
      "We are an NDIS registered provider with guaranteed NDIS funding",
    );
    expect(result.ok).toBe(false);
  });

  it("allows public informational copy", () => {
    const result = validateGrowthContentText(
      "MapAble helps people explore accessibility information across Australia.",
    );
    expect(result.ok).toBe(true);
  });

  it("does not import participant or care modules from growth lib", () => {
    const root = join(process.cwd(), "lib/growth");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts") || p.endsWith(".tsx")) files.push(p);
      }
    };
    walk(root);
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const prefix of GROWTH_FORBIDDEN_IMPORT_PREFIXES) {
        expect(src.includes(`from "${prefix}`) || src.includes(`from '${prefix}`)).toBe(
          false,
        );
      }
    }
  });
});
