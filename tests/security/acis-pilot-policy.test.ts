import { describe, expect, it } from "vitest";
import { isAcisPilotEnabled, mayViewAcisPilot } from "@/lib/security/acis-pilot-policy";

const admin = { id: "synthetic-admin-a", primaryRole: "mapable_admin" };
const valid = { flag: "true", operatorIds: admin.id, actor: admin };

describe("ACIS restricted pilot policy", () => {
  it.each([undefined, "", "false", "TRUE", "1", " true "])("fails closed for flag %s", (flag) => {
    expect(isAcisPilotEnabled(flag)).toBe(false);
    expect(mayViewAcisPilot({ ...valid, flag })).toBe(false);
  });
  it("requires the exact enabled flag", () => {
    expect(isAcisPilotEnabled("true")).toBe(true);
  });
  it("allows an explicitly listed existing platform administrator", () => {
    expect(mayViewAcisPilot(valid)).toBe(true);
  });
  it("denies an unauthenticated actor", () => {
    expect(mayViewAcisPilot({ ...valid, actor: null })).toBe(false);
  });
  it.each(["participant", "provider_admin", "support_worker", "family_member"])(
    "denies non-platform-admin role %s even if allowlisted",
    (primaryRole) => {
      expect(mayViewAcisPilot({ ...valid, actor: { ...admin, primaryRole } })).toBe(false);
    },
  );
  it.each([undefined, "", " ", "*", "synthetic-admin-ab", "SYNTHETIC-ADMIN-A"])(
    "denies absent or nonmatching allowlist %s",
    (operatorIds) => {
      expect(mayViewAcisPilot({ ...valid, operatorIds })).toBe(false);
    },
  );
  it("matches a complete comma-separated identifier", () => {
    expect(mayViewAcisPilot({ ...valid, operatorIds: "other, synthetic-admin-a ,third" })).toBe(true);
  });
  it("denies blank actor identifiers", () => {
    expect(mayViewAcisPilot({ ...valid, actor: { ...admin, id: "" } })).toBe(false);
  });
});
