# Changelog

## Unreleased

- Add `--format github` annotations and `--summary` for the job summary (#14).
- Pin workflows, confine report files and bound GitHub requests. Log imports follow one approved HTTPS redirect without the token.
- Omit raw evidence from exported reports, keep v1 baseline comparison and discard session state on Clear. Require fresh output files and an HTTPS origin for PR creation.

## 0.2.1 — 2026-11-18

- Publishable Marketplace release with versioned installation and complete Action reference.
- Default JSON report artifact, grouped-signal and baseline outputs, nested output directories.
- Bound GitHub job summaries and reject conflicting/invalid Action inputs.
- Optional development contribution link and updated security support policy.

## 0.2.0 — 2026-11-17

- Separate log positions from source locations with verified snippets and commit links.
- Inspect relative imports, package declarations and setup context; prioritize investigation evidence.
- Add failed GitHub run import, opt-in PR report updates and JSON Action output.
- Add explicit test validation and import-casing repairs in temporary worktrees, with before/after results and optional repair PRs.
- Add local source-folder inspection to the English/PT-BR workbench.
- Add captured Node diagnostics, benchmark controls and regression coverage.

## 0.1.0 — 2026-11-07

Initial implementation: shared rule engine, CLI, composite GitHub Action, bilingual browser workbench, JSON/Markdown reports, baseline comparison and best-effort credential redaction. Includes illustrative fixtures and automated tests; no adoption or production accuracy claims.
