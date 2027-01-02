const annotation = /^##\[error\]\s*/;
const label = String.raw`(?:@@?[\w.+~=-]+)?\/\/[\w./+~-]*:[\w./+~=-]+`;
const targetInError = new RegExp(String.raw`(?:^|[\s'"])(${label})(?=[\s'",;)]|$)`);
const targetFailed = new RegExp(String.raw`^Target (${label}) failed to build\b.*$`);
const testFailed = new RegExp(String.raw`^(${label})\s+(?:FAILED(?:\s+in\s+\d+(?:\.\d+)?s)?|FAILED TO BUILD)\s*$`);
const buildFileError = /^ERROR:\s+((?:[A-Za-z]:)?(?:[^\r\n:]*[\\/])?(?:BUILD(?:\.bazel)?|WORKSPACE(?:\.bazel)?|MODULE\.bazel|[\w.-]+\.bzl)):(\d+)(?::(\d+))?:\s+(\S.*)$/;
const packageError = /^ERROR:\s+(?:no such package ['"]|error loading package ['"]|.*BUILD(?:\.bazel)? file not found in any of the following directories)/;
const buildFailed = /^FAILED: Build did NOT complete successfully(?:[,.].*)?$/;
const buildStart = /^(?:Starting local Bazel server\b|INFO: (?:Invocation ID:|Analyzed target\b|Build completed successfully\b))/;
const maxSummaryDistance = 200;
const normalize = value => value.replaceAll('\\', '/').replace(/^\.\//, '');

// Match explicit Bazel build labels, build definition positions and failure
// summaries. Plain ERROR lines and compiler diagnostics retain their existing rules.
export function bazelReader(all, {clean, stream, classify, signatureFor, rules}) {
  const results = new Map(), streams = new Map();
  const rule = rules.find(entry => entry.id === 'bazel-failure');
  for (let i = 0; i < all.length; i++) {
    const line = clean(all[i]).replace(annotation, '');
    const prefix = stream(all[i]);
    if (buildStart.test(line)) {
      streams.delete(prefix);
      continue;
    }
    const current = streams.get(prefix);
    const recent = item => item && i - item.index <= maxSummaryDistance;
    const file = buildFileError.exec(line);
    const target = /^ERROR:\s+/.test(line) ? targetInError.exec(line)?.[1] : undefined;
    const failed = targetFailed.exec(line);
    const test = testFailed.exec(line);
    const summary = buildFailed.test(line);
    if (!file && !target && !failed && !test && !summary && !packageError.test(line)) continue;

    // Do not hide a more specific existing diagnostic, e.g. a disk exhaustion.
    const former = classify(line).rule;
    if (former && !['generic-error', 'test-failure'].includes(former.id)) continue;

    const prior = failed && current?.targets.get(failed[1]);
    if ((failed && recent(prior)) || (summary && recent(current?.latest))) {
      const duplicate = failed ? prior : current.latest;
      results.set(i, {duplicateOf: duplicate.item});
      if (summary) streams.delete(prefix);
      continue;
    }

    const path = file ? normalize(file[1]) : undefined;
    const item = {rule, code: null, path, evidence: line,
      signature: signatureFor(`${rule.id}:${path ?? ''}`, line)};
    results.set(i, item);

    if (summary) {
      streams.delete(prefix);
    } else if (!test) {
      const state = current ?? {targets: new Map()};
      state.latest = {index: i, item};
      const failingTarget = target ?? failed?.[1];
      if (failingTarget) state.targets.set(failingTarget, state.latest);
      streams.set(prefix, state);
    }
  }
  return results;
}
