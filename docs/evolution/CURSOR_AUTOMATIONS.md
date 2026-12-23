# Cursor Automations — intentionally disabled for v0.1 repair

Primary repair trigger: `.github/workflows/evolution-repair.yml` (schedule + workflow_dispatch).

Cursor Automations for candidate patch generation must stay **disabled** while GHA is primary, to prevent duplicate execution of the same repair job.

If Automations are introduced later:

1. Disable the GHA schedule first.
2. Document the single new primary trigger here and in `RUNBOOK.md`.
3. Keep draft-PR-only + release-control prohibitions unchanged.
