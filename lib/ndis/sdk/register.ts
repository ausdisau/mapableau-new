/**
 * NDIS Commission register evidence.
 *
 * - The main Provider Register is a public search with no download. A person
 *   runs the search; MapAble records what they saw and when.
 * - Part 3 (unregistered transitional providers: supported independent living
 *   and NDIS digital platforms) is published as CSV, columns A–G:
 *   ABN, application submission date, progress of application, progress change
 *   date, registration group, registration group status, group removed date.
 *
 * The SDK reports statuses as published. It never works out whether a provider
 * may deliver or claim for a support: that stays with people and the NDIA.
 */
import { stripAbn, validateAbnChecksum } from "@/lib/ndis/abn-utils";

import { applyFreshness, unknownEvidence, type NdisEvidence } from "./evidence";

export type TransitionalProgress = "Ongoing" | "Approved" | "Refused" | "unrecognised";
export type TransitionalGroupStatus = "Submitted" | "Approved" | "Removed" | "unrecognised";

export type TransitionalRegisterRow = {
  abn: string;
  applicationSubmittedOn: string | null;
  progress: TransitionalProgress;
  progressChangedOn: string | null;
  registrationGroup: string;
  groupStatus: TransitionalGroupStatus;
  groupRemovedOn: string | null;
};

export type TransitionalRegisterFile = {
  list: "supported_independent_living" | "digital_platforms";
  /** The date the file was downloaded; evidence is dated from it. */
  downloadedAt: string;
  rows: TransitionalRegisterRow[];
  /** Rows that could not be read, by line number, so nothing is silently dropped. */
  skippedLines: number[];
};

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

function oneOf<T extends string>(value: string, allowed: readonly T[]): T | "unrecognised" {
  const match = allowed.find((option) => option.toLowerCase() === value.trim().toLowerCase());
  return match ?? "unrecognised";
}

function dateOrNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Reads a Part 3 CSV by column position (A–G), skipping the header row.
 * A row whose ABN fails the checksum is skipped and its line number kept.
 */
export function parseTransitionalRegisterCsv(
  text: string,
  meta: Pick<TransitionalRegisterFile, "list" | "downloadedAt">,
): TransitionalRegisterFile {
  const lines = parseCsv(text);
  const rows: TransitionalRegisterRow[] = [];
  const skippedLines: number[] = [];
  lines.forEach((cells, index) => {
    const abn = stripAbn(cells[0] ?? "");
    if (index === 0 && !/^\d{11}$/.test(abn)) return; // header row
    if (!validateAbnChecksum(abn) || cells.length < 6) {
      skippedLines.push(index + 1);
      return;
    }
    rows.push({
      abn,
      applicationSubmittedOn: dateOrNull(cells[1]),
      progress: oneOf(cells[2] ?? "", ["Ongoing", "Approved", "Refused"] as const),
      progressChangedOn: dateOrNull(cells[3]),
      registrationGroup: (cells[4] ?? "").trim(),
      groupStatus: oneOf(cells[5] ?? "", ["Submitted", "Approved", "Removed"] as const),
      groupRemovedOn: dateOrNull(cells[6]),
    });
  });
  return { ...meta, rows, skippedLines };
}

export type TransitionalStatus = {
  list: TransitionalRegisterFile["list"];
  progress: TransitionalProgress;
  groups: Array<Pick<TransitionalRegisterRow, "registrationGroup" | "groupStatus" | "groupRemovedOn">>;
};

/** What the Part 3 file says about one ABN, dated from the download. */
export function transitionalRegisterEvidence(
  file: TransitionalRegisterFile,
  abn: string,
  now: Date = new Date(),
): NdisEvidence<TransitionalStatus> {
  const wanted = stripAbn(abn);
  const rows = file.rows.filter((row) => row.abn === wanted);
  if (rows.length === 0) {
    return applyFreshness(
      {
        ...unknownEvidence<TransitionalStatus>(
          "commission_transitional_register",
          "This ABN is not in the downloaded transitional register file.",
        ),
        observedAt: file.downloadedAt,
      },
      now,
    );
  }
  const progresses = new Set(rows.map((row) => row.progress));
  const conflicting = progresses.size > 1;
  return applyFreshness(
    {
      source: "commission_transitional_register",
      value: {
        list: file.list,
        progress: conflicting ? "unrecognised" : rows[0]!.progress,
        groups: rows.map(({ registrationGroup, groupStatus, groupRemovedOn }) => ({
          registrationGroup,
          groupStatus,
          groupRemovedOn,
        })),
      },
      state: conflicting ? "conflict" : "confirmed",
      observedAt: file.downloadedAt,
      consentId: null,
      synthetic: false,
      note: conflicting
        ? "The file lists more than one application progress for this ABN. A person needs to check."
        : "As published by the NDIS Commission on the download date.",
    },
    now,
  );
}

export type RegisterSearchStatus = "Approved" | "Suspended" | "Revoked" | "Not listed";

export type RecordedRegisterCheck = {
  abn: string;
  status: RegisterSearchStatus;
  registrationGroups?: string[];
  /** When the person ran the official search. */
  checkedAt: string;
  /** MapAble user id of the person who ran it. */
  checkedBy: string;
};

/**
 * The main register has no download: a person searches it and MapAble records
 * the result. Confirmed as of that check, then stale after the freshness window.
 */
export function recordedRegisterCheckEvidence(
  check: RecordedRegisterCheck | null,
  now: Date = new Date(),
): NdisEvidence<Omit<RecordedRegisterCheck, "checkedBy">> {
  if (!check || !check.checkedBy.trim()) {
    return unknownEvidence(
      "commission_register",
      "Nobody has recorded a check of the NDIS Commission register for this provider.",
    );
  }
  const { checkedBy: _checkedBy, ...value } = check;
  return applyFreshness(
    {
      source: "commission_register",
      value,
      state: "confirmed",
      observedAt: check.checkedAt,
      consentId: null,
      synthetic: false,
      note:
        check.status === "Approved"
          ? "Shown as approved on the NDIS Commission register when checked."
          : `Shown as “${check.status}” on the NDIS Commission register when checked. A person must review this provider.`,
    },
    now,
  );
}
