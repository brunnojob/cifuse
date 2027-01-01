// Reads plain Python tracebacks outside pytest's own sections, so each exception becomes one
// finding with the file and line of its last frame.
const tracebackStart = /^Traceback \(most recent call last\):$/;
const frameLine = /^\s*File "([^"]+)", line (\d+)(?:, in \S+)?$/;
const exceptionLine = /^(?:[A-Za-z_]\w*\.)*(Exception|[A-Za-z_]\w*(?:Error|Exception|Exit|Interrupt|Warning))(?::\s*.*)?$/;
// pytest.js already reads logs that have its sections; leave those untouched.
const pytestSections = / FAILURES | ERRORS |short test summary info/;

export function pythonReader(all, {clean, classify, signatureFor, rules}) {
  const results = new Map();
  if (all.some(line => pytestSections.test(line))) return results;
  const fallback = rules.find(rule => rule.id === 'test-error');
  let block;
  for (let i = 0; i < all.length; i++) {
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
    const match = exceptionLine.exec(line);
    if (!match) continue;
    const {rule, code} = classify(line);
    const chosen = rule && rule.id !== 'generic-error' ? rule : fallback;
    const exceptionName = match[1];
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
