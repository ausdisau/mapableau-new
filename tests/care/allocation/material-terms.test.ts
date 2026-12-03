import { describe, expect, it } from "vitest";

import { hashMaterialTerms } from "@/lib/care/allocation/material-terms";

describe("material offer terms hash", () => {
  it("changes when start time changes", () => {
    const base = {
      careShiftId: "shift-1",
      organisationId: "org-1",
      participantId: "p-1",
      workerProfileId: "wp-1",
      startAt: "2026-07-20T09:00:00.000Z",
      endAt: "2026-07-20T11:00:00.000Z",
      location: "Home",
      tasks: [{ code: "self_care" }],
      accessRequirementsSnapshot: { ramp: true },
      staffingSlotIndex: 0,
      requiredStaffingSlots: 1,
      revision: 1,
    };
    const a = hashMaterialTerms(base);
    const b = hashMaterialTerms({
      ...base,
      startAt: "2026-07-20T10:00:00.000Z",
    });
    expect(a).not.toEqual(b);
  });

  it("includes revision and staffing arrangement", () => {
    const base = {
      careShiftId: "shift-1",
      organisationId: "org-1",
      participantId: "p-1",
      workerProfileId: "wp-1",
      startAt: "2026-07-20T09:00:00.000Z",
      endAt: "2026-07-20T11:00:00.000Z",
      location: null,
      tasks: [],
      accessRequirementsSnapshot: {},
      staffingSlotIndex: 0,
      requiredStaffingSlots: 1,
      revision: 1,
    };
    const a = hashMaterialTerms(base);
    const b = hashMaterialTerms({ ...base, revision: 2 });
    const c = hashMaterialTerms({ ...base, requiredStaffingSlots: 2 });
    expect(a).not.toEqual(b);
    expect(a).not.toEqual(c);
  });
});
