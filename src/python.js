// Reads plain Python tracebacks outside pytest's own sections, so each exception becomes one
// finding with the file and line of its last frame.
const tracebackStart = /^Traceback \(most recent call last\):$/;
const frameLine = /^\s*File "([^"]+)", line (\d+)(?:, in \S+)?$/;
const exceptionLine = /^(?:[A-Za-z_]\w*\.)*[A-Za-z_]\w*(?:Error|Exception|Exit|Interrupt|Warning)(?::\s*.*)?$/;
// pytest.js already reads logs that have its sections; leave those untouched.
const pytestSections = / FAILURES | ERRORS |short test summary info/;

export function pythonReader(all, {clean, classify, signatureFor, rules, stream}) {
  const results = new Map();
  const pytestStreams = new Set();
  for (const raw of all) if (pytestSections.test(raw)) pytestStreams.add(stream(raw));
  const fallback = rules.find(rule => rule.id === 'test-error');
  let block, currentStream;
  for (let i = 0; i < all.length; i++) {
    const prefix = stream(all[i]);
    if (prefix !== currentStream) {
      currentStream = prefix;
      block = undefined;
    }
    if (pytestStreams.has(prefix)) continue;
    const line = clean(all[i]);
    if (tracebackStart.test(line)) {
      block = {frames: [], lines: []};
      block.lines.push(i);
      continue;
    }
    const frame = frameLine.exec(line);
    if (frame) {
      if (!block) block = {frames: [], lines: []};
      block.lines.push(i);
      block.frames.push({path: frame[1].replaceAll('\\', '/').replace(/^\.\//, ''), line: frame[2]});
      continue;
    }
    if (!block) continue;
    block.lines.push(i);
    if (!line || !exceptionLine.test(line)) continue;
    const {rule, code} = classify(line);
    const chosen = rule && rule.id !== 'generic-error' ? rule : fallback;
    const exceptionName = /^(?:[A-Za-z_]\w*\.)*([A-Za-z_]\w*(?:Error|Exception|Exit|Interrupt|Warning))\b/.exec(line)?.[1];
    const place = block.frames.at(-1);
    const detail = line.slice(0, 1200);
    const finding = {
      rule: chosen,
      code: code ?? exceptionName ?? null,
      path: place?.path,
      evidence: `${place ? `${place.path}:${place.line} ` : ''}${detail}`,
      signature: signatureFor(`${chosen.id}:${place?.path ?? ''}`, detail)
    };
    results.set(i, finding);
    for (const index of block.lines) if (index !== i) results.set(index, {duplicateOf: finding});
    block = undefined;
  }
  return results;
}
