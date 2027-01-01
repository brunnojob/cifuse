# Changelog

## Unreleased

- Group SQL and database migration failures from PostgreSQL (`psql`, `pg_restore`, drivers), MySQL/MariaDB (`ERROR 1064`, `ER_*`), Prisma (`P3009`, `P1001`, `P3018`, `PrismaClient*Error`) and Flyway (`Migration … failed`, `Validate failed:`) with migration file attribution and tailored hints (#175).
- Add an **Export HTML** button to the Workbench to download a single self-contained offline HTML triage report with embedded styles, strict CSP and escaped output (#187).
- Group Ansible task failures (`FAILED!`, `UNREACHABLE!`, loop items) and `ERROR!` playbook diagnostics by task and reason across hosts, preferring `stderr`, skipping `...ignoring` tasks and deduplicating loop summaries and `PLAY RECAP` rows (#173).

- Redact Slack tokens (`xoxb-`, `xoxp-`, …) and webhook URLs, Google API keys (`AIza…`) and private keys, such as the one in a service-account JSON file (#186).
- Group ShellCheck findings by `SC` code with the affected scripts, from the default and the gcc output, and report scripts that shfmt would change or cannot parse (#180).
- Add `--format ndjson` to print one JSON object per error group and line (#182).
- Group Dart and Flutter analyzer errors (`error • …`), compiler errors and `flutter test` / `dart test` failures by rule code and affected `.dart` files (#172).
- Add `--watch` to report a local log file again whenever it changes, until Ctrl+C (#185).
- Add Jenkins and Drone CI pipeline examples under `examples/` that run the local CLI on the sample log (#189).

- Add `--fail-on-count N` to exit 1 only when there are N or more failure groups (#183).
- Put the evidence of each error group in a collapsible `<details>` block with `--format markdown`, ready for a PR or issue comment (#140).
- Group Ruff and Flake8 errors by rule with the affected files.
- Add a Copy summary button to the Workbench that copies the Markdown report to the clipboard, with EN and PT-BR feedback (#146).
- Tell a stopped job, a lost runner and an API rate limit apart from errors in the code (#137).
- Detect Yarn (`YN0028`, `--frozen-lockfile`) and pnpm (`ERR_PNPM_NO_LOCKFILE`, `ERR_PNPM_PEER_DEP_ISSUES`) install/lockfile failures and provide package-manager-specific hints for npm, Yarn and pnpm (#86).
- Group unresolved imports, syntax errors and missing exports from Vite, webpack and esbuild builds with their source file and position (#78).
- Group Elixir `mix compile` errors (`CompileError`, `SyntaxError`, `TokenMissingError`) and ExUnit test failures with their file and line (#171).
- Group Zig and Nim compiler errors by message and file, and report failed or crashed Zig tests by name with their own source line (#176).
- Report invalid GitHub Actions workflow and action files with their own line, from the page of a run, runner logs and `gh workflow run` (#177).
- Group RSpec test failures by spec file and RuboCop offenses by cop rule (#83).
- Compare a baseline log with the current log in the Workbench, side by side, with New, Fixed and Unchanged badges and counts (#93).
- Group Vitest and Jest failures by test, with file, line and assertion, instead of one finding per FAIL/Expected/stack line (#76).
- Read Playwright failures from a configuration without projects, which have no `[project]` before the file.
- Read Vitest and Jest failures that name a project before the file, and Jest tests in `__tests__` folders.
- Add npm and TypeScript sample log presets to the offline Workbench (#91).

- Group C# compiler errors by code and report failed `dotnet test` tests with their message and source file (#80).
- Add `--quiet` to suppress empty Markdown reports (#90).
- Add `--format csv` to export error groups as RFC 4180 CSV for spreadsheets (#88).
- Group GCC and Clang compiler errors and linker errors by message and affected files (#81).
- Read GitLab job logs with timestamps, so that they give the same groups as the plain output.
- Do not count the pytest total as another failure when it includes subtests.
- Resolve a folder import such as `./Button` to `Button/index.jsx`, also when its case is wrong.

## 0.4.0

- Add `--format sarif` to export error groups as SARIF 2.1.0 (#54).
- Report each failing pytest test once, with its file, line and error, and group failures by exception type (#50).
- Group Go compiler errors, failed tests and panics with their file, line, test name and package (#49).

- Add an offline parser and demo catalog, color controls, and an output-file option.
- Recognize Docker build and Kotlin/Gradle compiler failures and retain file-based router paths.
- Add offline sample presets and share sanitized Workbench reports through a URL fragment.
- Add Azure Pipelines, Bitbucket Pipelines and Buildkite examples.

## 0.3.0

- Add Node, pytest, Go and Cargo demo options, plus Maven diagnostics and improved Python and Node import messages.
- Compare explicit pytest pass and fail outcomes across runs. Add compact baseline summaries and `--fail-on-new`.
- Add grouped JUnit XML, Markdown clipboard output, and `--top` for compact CLI summaries.
- Accept dropped log files in the Workbench and announce export state in English and Brazilian Portuguese.
- Include GitLab CI and CircleCI offline log examples.
- Remove terminal links, window titles and `tput` resets from logs before matching, not only colours (#56).
- Filter the workbench report by tool (Node, Python, Go, Cargo, Maven) when a log mixes several (#31).
- Add `--redact` to mask email addresses and temporary AWS key IDs in CLI output (#29).
- Add `--format github` annotations and `--summary` for the job summary (#14).
- Group Clippy errors by lint and report Rust panics with their message and source file (#25).
- Group ESLint and Biome errors by lint rule with the affected files (#32).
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
