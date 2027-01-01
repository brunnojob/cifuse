# Rule catalog

| Rule | Representative signal |
| --- | --- |
| dependency-conflict | ERESOLVE, ERR_PNPM_PEER_DEP_ISSUES, ResolutionImpossible |
| lockfile-drift | ERR_PNPM_OUTDATED_LOCKFILE, ERR_PNPM_NO_LOCKFILE, Yarn `YN0028` / `--frozen-lockfile`, `npm ci` lockfile sync errors |
| missing-module | ModuleNotFoundError, Cannot find module, unresolved imports of Vite, webpack and esbuild |
| type-error | TS2322, Rust error[E0308], Clippy lints |
| maven-compilation | `[ERROR] COMPILATION ERROR`, Maven compiler goal with `Compilation failure`. A `BUILD FAILURE` footer alone provides no compiler evidence. |
| cpp-compilation | `src/a.cpp:3:5: error: …` from GCC or Clang, `undefined reference to …`, `ld: cannot find -lfoo` |
| dart-compilation | `dart analyze` / `flutter analyze` `error • … • lib/app.dart:12:5 • code` and `flutter build` `lib/app.dart:12:5: Error: …` |
| dotnet-compilation | `src/Cart.cs(10,17): error CS0103: …` from `dotnet build` or `dotnet test` |
| zig-compilation | `src/main.zig:5:23: error: …` |
| nim-compilation | `src/cart.nim(12, 10) Error: …` |
| workflow-error | `.github/workflows/ci.yml (Line: 7, Col: 14): Unrecognized named-value: 'secret'…` from GitHub Actions |
| ansible-failure | `fatal: [web1]: FAILED! => {"msg": "…", "stderr": "…"}`, `UNREACHABLE!`, and `ERROR!` YAML or missing-module playbook errors |
| database-migration | Postgres `ERROR: relation "…" does not exist` / `syntax error at or near` / constraint violations, MySQL `ERROR 1064 (42000): …`, Prisma `Error: P3009` / `P1001` / `P3018`, Flyway `Migration … failed` and `Validate failed:` |
| e2e-failure | Numbered Playwright/Cypress assertion or timeout failure with its spec and test title |
| bundler-error | esbuild `✘ [ERROR] Unexpected ";"` with its source position, webpack `Module parse failed: …` below `ERROR in ./src/a.js`, Vite `error during build:` with a source file |
| test-failure | AssertionError, FAIL test/path |
| test-error | pytest `E   KeyError: 'total'` below the heading of a failing test |
| permission-denied | EACCES, Permission denied |
| network-failure | ECONNREFUSED, ENOTFOUND |
| disk-full | ENOSPC |
| memory-limit | JavaScript heap out of memory |
| command-missing | command not found |
| runner-stopped | `The operation was canceled.`, `The hosted runner: … lost communication with the server`, `The runner has received a shutdown signal`, `… has exceeded the maximum execution time of 360 minutes` |
| api-rate-limit | `API rate limit exceeded for …`, `You have exceeded a secondary rate limit` |
| timeout | TimeoutError |
| runner-failure | `Error: The operation was canceled`, `Lost communication with the server` |
| helm-kubernetes-validation | Helm template locations, `[ERROR] templates/…` lint diagnostics, Kubernetes YAML parse and validation failures |
| go-compilation | `cart/cart.go:6:10: undefined: Discount` below `# package`, `FAIL package [build failed]` |
| go-panic | `panic: …` or `fatal error: …` followed by a goroutine trace |
| rust-panic | `thread 'name' panicked at src/lib.rs:4:5:` |
| lint-error | ESLint `1:7  error  …  no-unused-vars` below its file, Biome `src/a.ts:1:7 lint/style/useConst`, RuboCop `app/order.rb:12:5: C: Style/StringLiterals: …`, Ruff and Flake8 `shop/cart.py:1:8: F401 …`, ShellCheck `^-- SC2086 (info): …` below `In deploy.sh line 3:` or `deploy.sh:3:6: note: … [SC2086]`, shfmt `deploy.sh:5:1: …` and its diff |
| generic-error | error:, fatal:, nonzero GitHub exit wrapper |

Rules are evaluated in this order. Add a sanitized positive fixture, a negative example and both language messages when contributing a rule. Keep general wrapper failures visible: a final nonzero exit message may be useful even when a more specific diagnostic also appears.

## Package manager install coverage

- **npm**: `ERESOLVE` conflicts (`dependency-conflict`, code `ERESOLVE`) and `npm ci` / `package-lock.json` sync errors (`lockfile-drift`) include npm-specific next steps.
- **pnpm**: `ERR_PNPM_OUTDATED_LOCKFILE` and `ERR_PNPM_NO_LOCKFILE` (`lockfile-drift`), and `ERR_PNPM_PEER_DEP_ISSUES` (`dependency-conflict`), are grouped by error code with pnpm-specific next steps.
- **Yarn**: Berry `YN0028:` lockfile modification errors (code `YN0028`) and Yarn Classic `Your lockfile needs to be updated, but yarn was run with --frozen-lockfile` errors (`lockfile-drift`) include Yarn-specific next steps.
- Progress lines, informational or warning Yarn codes (`YN0000`, `YN0002`, `YN0007`), and error codes mentioned in prose are skipped. Generic hints remain for other ecosystems such as Python `ResolutionImpossible`.

## missing-module coverage

The Python forms must start the log line after timestamp and whitespace cleanup. They include `ModuleNotFoundError: …`, a bare `No module named …`, and `ImportError: No module named …` or another `…Error: No module named …` exception. Qualified names such as `builtins.ModuleNotFoundError` are supported. The rule skips exception text embedded in prose and `ImportError: cannot import name 'X' from 'Y'`.

## Rust coverage

- Compiler errors are grouped by code, such as `E0308`. A Clippy error is grouped by its lint, such as `clippy::ptr_arg`, read from the help link in the same block. Other errors with a `-->` source line use `type-error` without a code.
- Each panic records the test or thread name, the source file and the panic message. Both the current two-line format and the older one-line format are read. A `should_panic` test that did not panic is a `test-failure`.
- `warning:` lines are not failures and are skipped. Under `-D warnings` Rust prints them as errors, so they are included.

## pytest coverage

- A failing test is one finding, read from its traceback (`--tb=auto`, `long` or `short`) in the `FAILURES` or `ERRORS` section. The finding names the test, the last file and line in the project, and the error. The verbose line and the summary line of the same test are not counted again.
- Findings are grouped by exception type, such as `KeyError`. A failed `assert` is an `AssertionError`, and `pytest.fail()` and `pytest.raises()` give `Failed`. In a chain of exceptions the last one counts.
- `test-failure` stands for a failed assertion, `test-error` for any other exception, also in a fixture. A more specific rule wins, such as `missing-module` for `ModuleNotFoundError`.
- Without a traceback, the `short test summary info` section gives the test file and the exception type.
- Output captured from a test is read line by line, like the rest of the log. So are tracebacks with `--tb=line` and `--tb=native`, which can repeat a failure of the summary.
## Browser E2E coverage

- Numbered Playwright failure blocks and Cypress's default failing-test summary are grouped by spec and test title. Playwright browser/project names keep different projects separate. Failures without a project name are grouped too.
- A finding includes the first assertion/timeout reason in the block and explicitly observed retry numbers. Progress and repeated retry details are not counted as additional findings.
- Other reporter formats and retry counts not printed in the log are not inferred.

## Go coverage

- Compiler and `go vet` errors are read below their `# package` line. An error that the test build of the package repeats is counted once more, not listed twice. `FAIL package [build failed]` is listed only when the log has no error for that package.
- Each `--- FAIL:` is a `test-failure` with the test name, its first message and the package. The message is read with and without `-v`, also from testify. A test that has failing subtests is reported through them. Go prints only the file name in a test message, so the path has no folder.
- A panic needs its goroutine trace. The reported place is the first frame outside the Go runtime and `testing`. `panic: test timed out` stays a `timeout`.
- The closing `FAIL package 0.004s` line is skipped when a failure of that package was reported. In a baseline from an older version, that line stands for the first failure of the package.

## C and C++ coverage

- GCC and Clang `error:` and `fatal error:` lines are read with their file, line and column. Warnings and notes are skipped.
- Linker errors are read from GNU ld, gold, LLD and Apple ld: undefined symbols, multiple definitions and missing libraries.
- Findings are grouped by message, so one missing header or symbol is one finding with every file that reports it.
- Closing lines such as `collect2: error: ld returned 1 exit status` stay a `generic-error`. MSVC output and source paths with spaces are not read by this rule.

## .NET coverage

- C# compiler errors are read with their file, line and column and grouped by code, such as `CS0103`, with the most frequent code first. Analyzer errors in `.cs` files, such as `CA1822`, use the same format and rule. Warnings are skipped.
- MSBuild lists every error again below `Build FAILED.`. Those lines are not counted again. A project with several target frameworks reports an error once per framework, and each one counts.
- A failed test of `dotnet test` is a `test-failure` with the test name, the first line of its message and the first source file in its stack trace. It needs the `Error Message:` heading below it.
- Errors without a C# file, such as `NU1101` or `MSB1003`, and localized .NET output are not read by this rule.

## Vite, webpack and esbuild coverage

- An unresolved import is a `missing-module` with the importing file, the position and the missing target. Vite with Rollup prints no line for it. A missing package is one finding for all files that import it. A relative import is one finding per file.
- Syntax errors, missing exports and loader failures are a `bundler-error`, one per file and message. When a loader fails for a reason with its own rule, only that rule is reported.
- The reader was checked with the output of Vite 5, 6 and 7 (Rollup), Vite 8 (Rolldown), webpack 4 and 5, and esbuild 0.28.
- The error that the esbuild API throws lists every message again. Those lines are not counted again. Neither are `Build failed in …` and `Build failed with … errors:` when an error of that build was read. Source code quoted below a message is read line by line, like the rest of the log.
- Warnings are skipped. An `[ERROR]` block without a source position is read only for an unresolved entry point, because other tools print the same heading. TypeScript errors in bundler output keep `type-error`. Sass errors have no position in the finding. The Rollup command line is not read by this rule.

## Lint coverage

- ESLint's default `stylish` output, Biome's default output, RuboCop's default offense output, Ruff's `full` and `concise` output and Flake8's default output, ShellCheck's default (`tty`) and `gcc` output and shfmt's `-d` output are read. Errors are grouped by rule, such as `no-unused-vars`, `lint/style/useConst`, `Style/StringLiterals`, `F401` or `SC2086`.
- An ESLint row counts only below the line with its file. A `Parsing error:` has no rule and uses `lint-error` without a code, unless a more specific rule such as `missing-module` matches. In a message of many lines, as from React Compiler rules, the rule is read from the last line.
- Warnings are skipped for ESLint and Biome, also when the run fails because of `--max-warnings` or `--error-on-warnings`. For RuboCop, active `C`, `R`, `W`, `E` and `F` offenses are read (`[Correctable]` tags are stripped); `I` (Info) and `[Corrected]` lines are skipped.
- Ruff and Flake8 errors need a `.py` or `.pyi` file. Ruff's `[*]` fix marker is not part of the message, so its `full` and `concise` output give the same signatures. Ruff reports syntax errors as `invalid-syntax`, and older versions as `SyntaxError` or `E999`. Flake8 statistics are not counted again. Notebooks, rule names from `ruff check --preview`, unformatted files from `ruff format --check` and other output formats, such as `grouped` or `pylint`, are not read by this rule.
- ShellCheck exits with 1 for every severity it prints, so `info` and `style` findings are read like errors. Use its `--severity` option to leave them out of the job and the report. Both formats give the same signatures. The quoted line of the script and the suggested fix below `Did you mean:` are not read as output of the job. The `checkstyle`, `json`, `diff` and `quiet` formats are not read by this rule.
- shfmt findings use the code `shfmt`, one per unformatted file or syntax error. The file needs a shell extension or none at all. The changed lines in its diff are skipped. `shfmt -l` alone prints only file names, which cannot be told apart from other output.
- A baseline compares the file, rule and message, so a lint error that only moved to another line is not new. A baseline from an older version may have stored one generic signature for the same error in several files; those errors are reported as new once.


## Helm and Kubernetes coverage

- Helm rendering errors with a chart template path and line/column, Helm lint `[ERROR] templates/…` diagnostics, and `kubectl` manifest parsing or validation errors are classified together. A values schema mismatch includes its following chart names and bullet diagnostics when present.
- Repeated diagnostics with the same file and message are grouped even if the template location moves. Exact reported positions stay in the evidence; rendered YAML line numbers are not attributed to a template source line.
- Unrelated failures and Helm lint warnings are not reclassified.

## Ruby coverage

- RSpec failures are read from the `Failures:` section (`1) …` with `Failure/Error:` or Ruby backtrace frames) and from `Failed examples:` summary lines (`rspec ./spec/file_spec.rb:14 # …` or bracketed example IDs).
- Findings use `test-failure` and group by spec file, preferring project spec frames over gem or `vendor/bundle` frames. When both `Failures:` and `Failed examples:` appear in the same run, each failing example is counted once.
- RSpec load errors (`An error occurred while loading …`) followed by `Failure/Error:` are also reported with their file and message. Bare `rspec path:line` rerun commands outside `Failed examples:` without a `# description` are skipped.
- RuboCop offenses (`file.rb:line:col: C: Department/CopName: …`) use `lint-error` grouped by cop name and affected Ruby files (`.rb`, `.rake`, `.gemspec`, `.ru`, `Gemfile`, `Rakefile`, etc.). Non-default JSON or custom formatters are not read.

## Elixir coverage

- `mix compile` errors (`** (CompileError|SyntaxError|TokenMissingError|MismatchedDelimiterError) lib/file.ex:line:col: …`, the Elixir 1.15+ `… found on lib/file.ex:line:col:` headers and `error: …` blocks ending in `└─ lib/file.ex:line:col`) use `elixir-compile-error`, grouped by message and affected `.ex`/`.exs` files.
- ExUnit failure headers (`1) test name (Module)`, `doctest …`) followed by `test/file_test.exs:line` use `test-failure` grouped by test file. The first message line (an assertion or `** (Exception)`) is kept and the repeated `code:` line is not counted twice.

## Zig and Nim coverage

- Zig compiler errors (`src/main.zig:5:23: error: …`) use `zig-compilation`, one per file and message. `note:` lines are skipped. An error inside the standard library keeps that path, since Zig hides most of the reference trace.
- Failed Zig tests use `test-failure` with the name of the test, its first line of output and the returned error. The file is the first frame outside Zig's library. `zig build test` and `zig test` give the same signatures. A test that panics is read as well.
- Lines that only repeat the failure, such as `error: 2 compilation errors`, `failed command: …`, `error: the following build command failed with exit code 1:` and `Build Summary: …`, are not counted when an error or test of that run was read. The reader was checked with the output of Zig 0.13, 0.15 and 0.17.
- Nim compiler errors (`src/cart.nim(12, 10) Error: …`) use `nim-compilation`. For a `type mismatch`, the expression on the next line is part of the finding. Hints and warnings are skipped. Nim's `unittest` output is not read by this rule. The format comes from Nim's source and bug reports, not from a run of the compiler.
## Dart and Flutter coverage

- `dart analyze` and `flutter analyze` `error • … • lib/file.dart:line:col • rule_code` lines (and `-`-separated Windows/ASCII equivalents) use `dart-compilation` grouped by analyzer code (`argument_type_not_assignable`, `undefined_identifier`, `uri_does_not_exist`, etc.) and affected `.dart` files. `warning` and `info` lines are skipped.
- `flutter build` and `dart compile` compiler errors (`lib/file.dart:line:col: Error: …`) use `dart-compilation` grouped by file.
- `flutter test` and `dart test` failing test blocks (`00:02 +1 -1: test/file_test.dart: test name [E]` and `FAILED:` blocks with a `.dart` path or stack frame) use `test-failure` grouped by test file, preserving the first assertion or exception message and skipping the trailing `Some tests failed.` summary line. Non-Dart `FAILED:` lines are not matched.
## GitHub Actions workflow coverage

- Errors GitHub reports for a workflow file, or for the `action.yml` of an action, use `workflow-error`: `.github/workflows/ci.yml (Line: 7, Col: 14): Unrecognized named-value: 'secret'…`, `Unexpected value ''` and the others with such a position, and YAML syntax errors. They are read from the annotations on the page of a run, from runner logs and from the HTTP 422 answer to `gh workflow run`.
- An annotation without a path of its own gets the file named in `Invalid workflow file: …` above it. That line alone is reported as well when no error follows.
- Several errors on one line are one finding with every position. An error inside a reusable workflow belongs to the workflow that calls it, and the message names the other file.
- What the runner repeats is not counted again: `The template is not valid. …` after the same error, `Failed to load …/action.yml` and its debug lines. Other files with the same position format, such as Azure Pipelines, are left to the general rules.

## Ansible coverage

- Task failures (`fatal: [host]: FAILED! => …`, `fatal: [host]: UNREACHABLE! => …`, and looped `failed: [host] (item=…) => …`, including delegated `[host -> delegate]` hosts) use `ansible-failure`, carrying the enclosing `TASK` / `RUNNING HANDLER` title, `task path:` file and line when printed (`-v`/`-vv`), the host, and the reason.
- Reason extraction prefers `stderr` (or `stderr_lines`), then `module_stderr` (falling back to `module_stdout` when `module_stderr` only says `Shared connection to … closed.`), then `msg`, `censored` (`no_log: true`), `exception`, and `rc`. Truncated JSON or JSON split by credential redaction falls back to field extraction without throwing.
- Repeated failures across hosts or loop items in the same task share one signature (host names in the message and task line numbers are normalized out), so multi-host failures collapse into a single finding with their full count. Tasks followed by `...ignoring` are skipped, and `"All items completed"` summaries plus `PLAY RECAP` rows for already-reported hosts are not counted twice.
- Playbook `ERROR!` diagnostics (YAML syntax errors with their detail line, missing collections/roles/playbooks, and other Ansible errors accompanied by `The error appears to be in '…': line L, column C`) use `ansible-failure` with line-independent baseline signatures. Non-Ansible `fatal:`, `failed:`, and bare `ERROR!` lines are left alone.
- Failures inside `block`/`rescue` without `...ignoring` are still reported because rescue happens later in the play. Non-default callbacks (for example `json` or `minimal`) are not read by this rule.

## SQL and database migration coverage

- **PostgreSQL**: `ERROR:` / `FATAL:` diagnostics (including `psql:file.sql:line:`, `pg_restore`, optional SQLSTATE codes, and `psycopg` / `asyncpg` / `PostgresError` lines) for missing relations/columns/databases/schemas, SQL syntax errors (`syntax error at or near` / `end of input`), unique/foreign-key/not-null/check constraint violations, existing objects, deadlocks and auth failures use `database-migration` with SQL file paths preserved when reported.
- **MySQL / MariaDB**: `ERROR <4-digit> (<SQLSTATE>): …` CLI errors (with `in file: '…'` path extraction when present) and symbolic driver codes (`ER_NO_SUCH_TABLE`, `ER_DUP_ENTRY`, `ER_PARSE_ERROR`, etc.) group by MySQL code (`MySQL 1064`, `ER_NO_SUCH_TABLE`).
- **Prisma**: `Error: P3009`, `P1001`, `P3018`, `P3006`, `P2002` and `PrismaClient*Error` blocks group by Prisma code, folding multi-line migration names and inner `Database error:` lines into one finding without double-counting and normalizing timestamps for stable baselines.
- **Flyway**: `Migration … failed` and `Validate failed:` blocks (CLI and Maven/Gradle `org.flywaydb.*` exceptions) group by SQL State when present, extract migration script paths from `Location : …`, and deduplicate the nested `Message : ERROR: …` line.
- Normal migration success logs and unrelated prose mentioning `relation`, `syntax error` or Prisma codes outside error headers are left untouched.
