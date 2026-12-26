# CIFuse

**From failing CI to source evidence, contextual diagnostics and tested repair patches.**

[Try the workbench](https://brunnojob.github.io/cifuse/) · [Português](README.pt-BR.md) · [Contribute](CONTRIBUTING.md) · [Limitations](docs/LIMITATIONS.md)

[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-CIFuse-2ea44f?logo=github)](https://github.com/marketplace/actions/cifuse-ci-log-triage)
[![Release](https://img.shields.io/github/v/release/brunnojob/cifuse)](https://github.com/brunnojob/cifuse/releases)

![CIFuse introduction](site/demo.gif)

[![CI](https://github.com/brunnojob/cifuse/actions/workflows/ci.yml/badge.svg)](https://github.com/brunnojob/cifuse/actions/workflows/ci.yml)
[![Pages](https://github.com/brunnojob/cifuse/actions/workflows/pages.yml/badge.svg)](https://github.com/brunnojob/cifuse/actions/workflows/pages.yml)

A failed build often means scrolling through the same errors, copying evidence into an issue, and checking whether the failure happened before. CIFuse automates that triage in your terminal, browser or GitHub job summary.

## Quick start

Run the bundled example with Node.js 22+ and Git:

```sh
npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 --demo
```

Requires Node.js 22+ and Git for the GitHub install. The initial install downloads source; local log analysis makes no network requests. Optional GitHub imports use the API. No npm registry release is required.

In this checkout, run `node bin/cifuse.js --demo pytest` to group two failing tests from a synthetic log. Choose `node`, `pytest`, `go` or `cargo` after `--demo`, or omit the name for the original mixed build. These samples run offline and don't require the selected toolchain.

```sh
npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 build.log --format json > report.json
npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 next.log --baseline report.json --fail-on new
```

In this checkout, `--baseline report.json` shows how many distinct failure signatures are new, resolved or unchanged. Use `--fail-on-new` (the same as `--fail-on new`) to fail the comparison only for new signatures, not for repeated occurrences.

For explicit named pytest `PASSED`/`FAILED` lines (verbose or short-summary output), reports also keep the test ID and first log location per outcome. A baseline can show a changed observation when the same test has a different explicit outcome across runs. This is separate from signature counts and does not affect `--fail-on-new`. An absent test is not a pass; mixed outcomes within either report are not classified as a change across runs. Reruns and investigation are necessary to establish flakiness. Use equivalent jobs and review test IDs before sharing.

Try the sanitized fixtures in this checkout:

```sh
node bin/cifuse.js test/fixtures/pytest-observations/run-a.txt --format json > before.json
node bin/cifuse.js test/fixtures/pytest-observations/run-b.txt --baseline before.json

```

Parameterized pytest values stay out of reports. The `[param]` marker and an opaque signature preserve the distinction between cases.

In a GitHub Actions step, add annotations and a job summary without the Action wrapper:

```sh
node bin/cifuse.js build.log --repo . --format github --summary
```

`--format github` prints one `::error` command per error group and file. `--summary` appends the Markdown report to `GITHUB_STEP_SUMMARY` and does nothing when it is unset. The summary stops at 900 KiB. Both omit log and source excerpts.

Run `node bin/cifuse.js build.log --format junit > report.xml` for CI dashboards. This produces one failing testcase per displayed error group, with occurrence counts and the first log location for each file, without raw excerpts. No findings produce zero testcases, not proof of a successful build.

With `--repo`, CIFuse attaches file and line when it can verify the source location. Unverified findings still appear as job annotations.

Try the [GitLab CI](examples/.gitlab-ci.yml) or [CircleCI](examples/.circleci/config.yml) example in a CIFuse checkout. Both use `npx --offline --package=.` to run the local CLI on `examples/build.log` and print JSON without a registry download or API key. Replace the sample path with your own job log. In another repository, point `--package` at a local CIFuse checkout.

Pipe failed job logs straight from the GitHub CLI, without a temporary file:

```sh
gh run view <run-id> --log-failed | node bin/cifuse.js scan -
```

CIFuse retains matches to older baseline signatures for the same wrapped log lines. If a job or step was renamed, regenerate a pre-normalization baseline from the previous run’s log for an accurate comparison.

- Groups repeated diagnostics with separate log and verified code locations.
- Inspects relative imports, dependency declarations and project setup context.
- Reproduces supported failures, generates a repair patch and checks tests before/after.
- Optionally imports failed GitHub jobs, updates a PR report or opens a validated repair PR.
- Recognizes 12 pattern families across dependencies, compilers, tests and infrastructure.
- Compares reports for new, existing and resolved signatures.
- Exports JSON, Markdown and JUnit XML; supports English and Brazilian Portuguese.
- Runs offline after loading. No backend, account, AI key or runtime dependencies.
- Redacts common credential formats from reports, including surrounding context. This is best effort, **not a secret scanner**.

## What it actually does

The example groups eight matching lines by code or category, then by file. Open the workbench and click **Load example**, or run `npm run demo`. The `TS2322` group shows two source files and three occurrences. Expand a result to inspect its original log context.

CIFuse combines deterministic patterns with bounded source inspection. It labels a **likely cause** when a diagnostic directly reports an outdated pnpm lockfile or supplied source confirms a unique import casing mismatch at the reported line. Independent failures and exit-status wrappers remain visible for investigation. Supported import-casing repairs can be validated against an explicit test command. See [design and tradeoffs](docs/ARCHITECTURE.md).

## Analyze code and validate a repair

```sh
node bin/cifuse.js build.log --repo /path/to/trusted-project --lang en
node bin/cifuse.js build.log --repo /path/to/trusted-project \
  --fix --validate '["node","--test"]' --patch /tmp/cifuse.patch --format json
```

Source context verifies referenced lines and inspects JS/TS relative imports, dependency declarations, Node requirements and package-manager configuration. Browser users can select a source folder for the same static checks, processed locally.

Repair currently handles unambiguous relative import casing mismatches. It uses a temporary Git worktree, requires failing validation before the patch and passing validation after it, and preserves the original checkout. `--open-pr --repository owner/repo` additionally pushes and opens a PR using authenticated Git/`gh`. Validation executes trusted project code; the browser never executes your tests.

See [the complete workflow, statuses and limits](docs/REPAIR.md). Run `npm run benchmark` for the small, reproducible tool-diagnostic corpus, including successful negative controls.

## Privacy and limits

The pinned source and v0.2.1 Action examples predate this hardening. Review and update both pins after merging. Local files, stdin and demo need no network after installation. Only enable validation on trusted checkouts.

For private triage in this checkout, run `node bin/cifuse.js build.log --local-details`. The interactive terminal marks the first retained matching line with `>` and shows neighboring lines. Add `--repo .` for verified source snippets. The Workbench also keeps details in memory. Filtering is best effort. Keep your screen private. This mode rejects redirected stdout, CI and explicit `--format` options.

Default Markdown, JSON, downloads, Action summaries and comments omit log excerpts, source snippets and validation output. In v1 JSON, `evidence` holds the rule title, `diagnosis.evidence` holds an array with that title, and context and snippet arrays are empty. File names, paths, test IDs, import names, versions and explicit repair patches can still contain private information. Use `exportReport` before sharing in-memory results. Exported signatures are deterministic SHA-256 digests of normalized signatures. The CLI and browser compare both old and new baselines.

Limits are 100 text logs totaling 5 MiB with names, 100,000 lines, 16,384 UTF-16 units per line, 4,096 per label and 5,000 signatures. Retained evidence is limited to 10 locations per signature and 5,000,000 units of labels and evidence. Source inspection considers 500 files, 128 KiB each, 4 MiB total, 2,000 import diagnostics and 10,000 combined locations and diagnostics. The 12 heuristic rules cannot replace SAST, a security audit or the test runner status.

| Action operation | Minimum permissions |
| --- | --- |
| Local log already supplied | None |
| Checkout for context | contents read |
| Private run | actions read |
| Comment on current PR | pull-requests write |

## GitHub Action

Install **CIFuse CI log triage** from [GitHub Marketplace](https://github.com/marketplace/actions/cifuse-ci-log-triage). Free and MIT licensed. See the [Action guide](docs/ACTION.md) for every input/output, permissions, fork PRs and troubleshooting.

Capture an existing command's output and keep its original failure status. Run CIFuse afterwards:

```yaml
steps:
  - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
    with:
      persist-credentials: false
  - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
    with:
      node-version: '22'
  - name: Test and capture log
    shell: bash
    run: |
      set -o pipefail
      npm test 2>&1 | tee build.log
  - name: Summarize failure evidence
    if: ${{ !cancelled() && hashFiles('build.log') != '' }}
    uses: brunnojob/cifuse@6a38b949f2607b472327631c15b685dff4a6b7e3 # v0.2.1
    with:
      log: build.log
      lang: en
```

The Action appends the report to the job summary. By default it reads one local text file. Optional `github-run: owner/repo/run-id` downloads failed job logs using `token`; optional `comment: true` updates its report on the current PR. These require `actions: read` and `pull-requests: write` respectively. Pin a reviewed full commit SHA in production for an immutable reference. `baseline` accepts a previous JSON report; `fail-on` accepts `findings` or `new` (the latter requires a baseline). Local reporting needs only the checkout's `contents: read`. The Action never executes tests or repairs.

The default JSON artifact path is `cifuse-report.json`. Use a step `id` to access `outputs.report`, `outputs.groups`, `outputs.signals`, `outputs.new` and `outputs.resolved`.

```yaml
  - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2
    if: ${{ always() && hashFiles('cifuse-report.json') != '' }}
    with:
      name: cifuse-report
      path: cifuse-report.json
```

### Source context and a persistent PR report

```yaml
permissions:
  contents: read
  pull-requests: write
steps:
  - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
    with:
      ref: ${{ github.event.pull_request.head.sha }}
      persist-credentials: false
  # Run your existing test step and capture build.log first.
  - uses: brunnojob/cifuse@6a38b949f2607b472327631c15b685dff4a6b7e3 # v0.2.1
    if: ${{ !cancelled() && hashFiles('build.log') != '' }}
    with:
      log: build.log
      repo: .
      repository: ${{ github.repository }}
      commit: ${{ github.event.pull_request.head.sha }}
      token: ${{ github.token }}
      comment: 'true'
      output: cifuse-report.json
```

Use this in a `pull_request` job. Fork tokens may lack comment permission; use reporting only in that case. Do not switch to `pull_request_target` to run untrusted code. Keep the JSON output as an artifact with `actions/upload-artifact` if desired.

## CLI

```sh
node bin/cifuse.js build.log another.log --lang pt-BR
cat build.log | node bin/cifuse.js - --format json
node bin/cifuse.js build.log --fail-on findings
```

Exit codes: **0** analysis completed, **1** selected threshold matched, **2** invalid arguments or input. Default behavior is reporting only. Explicit validation or repair returns 1 if validation fails or the repair is not validated. Limits: 100 files / 5 MiB combined, with context retained for up to 10 locations per signature. File counts include every occurrence. Analysis uses in-memory text logs, not ZIP archives. Large or compressed logs must be split or decoded first.

## Run and contribute

```sh
git clone https://github.com/brunnojob/cifuse.git
cd cifuse
npm test
npm run build
```

Serve `dist/` with any static server to try the website locally. Both browser and CLI import `src/engine.js`; the website defaults to English and offers a session-only PT-BR language switch. Serve on localhost or HTTPS for Web Crypto. The application keeps analysis data in memory.

Start with [CONTRIBUTING.md](CONTRIBUTING.md), the [rule catalog](docs/RULES.md), or issues labelled `good first issue`. Sanitized real-world fixtures are especially useful. [Launch material](docs/LAUNCH.md) is ready to adapt for a community post.

Created by [Brunno](https://github.com/brunnojob). MIT licensed. If this saves you time, a star helps others find it.

## Support development

[Contribute any amount via Stripe](https://donate.stripe.com/6oU8wQg9k9Hb8809CrfQI01). Contributions are optional; all features remain free and open source.
