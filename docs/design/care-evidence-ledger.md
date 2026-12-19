# Care evidence ledger

**Code:** `components/care/evidence/` · **Styles:** `.care-ledger-*` in `app/index.css` · **First use:** the care check at `/care/check`

The evidence ledger is how MapAble Care shows facts a person relies on. Every fact answers three questions: do we know it, is it met, and what backs it up. "We have the information" never reads as "it is met", and unknown never counts as met.

## Marks

Each question has its own shape family, so the columns read apart at a glance and in Windows high-contrast (forced colours) mode. Every mark carries a word; the shape is decorative (`aria-hidden`).

| Question | Shape | Words |
| --- | --- | --- |
| Known? | Diamond: filled or hollow | Known · Not known |
| Met? | Square: tick, cross, dashed, dash | Met · Not met · Can't tell yet · Doesn't apply |
| Evidence | Circle: tick, half-filled, dashed, clock, slash; triangle for conflict | Confirmed · Said, not checked · No evidence · Out of date · Withdrawn · Conflicting |

Ink: teal (`--primary`) for confirmed and met, red (`--destructive`) only for "Not met" and "Conflicting", muted for unknown. Colour never carries meaning on its own.

## Pieces

| Component | Use |
| --- | --- |
| `EvidenceMark`, `MetMark`, `KnownMark` | A single mark with its word |
| `EvidenceLedger` | The ruled sheet: an ordered list, each entry a heading plus a description list (Known? Met? Evidence) |
| `EvidenceLedgerKey` | "What the marks mean", folded until opened |
| `LedgerVerdict` | Plain-language headline (focus target for results), the counts behind it, and a decorative double-ruled stamp |

## Rules

1. **Gold highlighter only for decisions.** `.care-ledger-highlight` marks things only the person can decide. Nothing else gets it.
2. **Readable face for facts.** Ledger text uses Atkinson Hyperlegible (`--font-readable`) with tabular figures; headings use Outfit.
3. **Results move focus.** When a result arrives, focus moves to the verdict heading and a polite status message announces it.
4. **Motion is optional.** Rows reveal in a short stagger only under `prefers-reduced-motion: no-preference`.
5. **Plain words.** Short sentences. Say what was kept, never what was "relaxed".

## Checked

Rendered in Chrome at 1280 and 390 pixels wide, in forced-colours mode and with reduced motion. axe (WCAG 2.2 AA and best practice) found no violations in the form, the error state, and both result states. `tests/a11y/care-check.spec.ts` repeats those audits in CI.
