// Reads the tracebacks and the short summary of a pytest run, so that a failing test is one finding
// instead of one per matching line.
const section = /^=+ (FAILURES|ERRORS|short test summary info) =+$/;
const runStart = /^=+ test session starts =+$/;
// "=== 2 failed, 1 passed in 0.04s ===", with -q without the signs around it.
const runEnd = /^(?:=+ )?(?:no tests ran|\d+ (?:subtests )?[a-z]+(?:, \d+ (?:subtests )?[a-z]+)*) in [\d.]+s(?: \([\d:]+\))?(?: =+)?$/;
const heading = /^_+ (?!_)(.+?) _+$/;
const captured = /^-{3,} .+ -{3,}$/;
const errorLine = /^E(?:\s+(.*))?$/;
const chained = /^(?:The above exception was the direct cause|During handling of the above exception)\b/;
const anySection = /^=+ .+ =+$/;
// What may follow the error in a traceback: a rule between frames and, with -l, local variables.
const inTraceback = /^(?:$|_ _|\w+\s*= )/;
const installed = /^(?:\/|[A-Za-z]:|\.\.\/)|(?:^|\/)(?:site|dist)-packages\//;
// "test_a.py:4: KeyError" below an error, "test_a.py:4: in test_a" above it with --tb=short.
const position = /^(\S.*?\.\w+):(\d+):(?:\s+(?:in\s.+|[\w.]+))?$/;
// Accept spaces only after a path separator and before an explicit :: node.
// A summary's " - " delimiter and prose before a filename are not part of the path.
const spacedFile = String.raw`[\w@.-]+[\\/][\w@./\\-]+(?: [\w@.][\w@./\\-]*)+\.py(?=::)`;
export const pytestFile = String.raw`(?:[\w@./\\-]+\.py|${spacedFile})`;
const nodeName = String.raw`${pytestFile}(?:::\w+)*(?:\[.*\])?`;
// unittest's subTest() writes "SUBFAILED(i=1) test_a.py::TestCart::test_b".
const summaryRow = new RegExp(String.raw`^(?:SUB)?(FAILED|ERROR)([[(].*?[\])])?\s+(${pytestFile})(?:::(.*?)|\s+-\s+(.*))?$`);
const progressRow = new RegExp(String.raw`^(?:(${nodeName})\s+(?:FAILED|ERROR)(?:\s+\[\s*\d+%\])?|\[gw\d+\]\s+\[\s*\d+%\]\s+(?:FAILED|ERROR)\s+(${nodeName}))$`);
const exception = /^((?:[A-Za-z_]\w*\.)*([A-Za-z_]\w*))(?::(?:\s|$)|$)/;

const normalize = path => path.replaceAll('\\', '/').replace(/^\.\//, '');
// Parameter values can be private, so reports only say that there are some.
const publicTitle = title => title.replace(/(?:\[| \().*$/, '[param]');
const fileOf = node => normalize(node.split('::', 1)[0]);

// tests/test_a.py::TestCart::test_b[1] has the heading "TestCart.test_b[1]".
function titleOf(node) {
  const name = node.slice(node.indexOf('::') + 2), values = name.indexOf('[');
  if (!node.includes('::')) return normalize(node);
  return values < 0 ? name.replaceAll('::', '.') : name.slice(0, values).replaceAll('::', '.') + name.slice(values);
}

// "KeyError" for "KeyError: 'id'" and "StockError" for "shop.StockError: none left". Names in small
// letters keep their module, as in "socket.gaierror".
function exceptionType(text) {
  if (/^assert\b/.test(text)) return 'AssertionError';
  const [, full, name] = exception.exec(text) ?? [];
  if (!full) return null;
  if (/^[A-Z]/.test(name)) return name;
  return full !== name && /error|timeout|exception/i.test(name) ? full : null;
}

function readBlock(title) {
  const phase = /^ERROR (?:at (?:setup|call|teardown) of|collecting) (.+)$/.exec(title);
  return {kind: phase ? 'ERROR' : 'FAILED', title: phase ? normalize(phase[1]) : title, lines: [], errors: [], positions: [], files: new Set()};
}

// A traceback of chained exceptions ends with the one that failed the test. The answer is false
// for a line that is not part of it: a log can stop or go on without a heading.
function addLine(block, line, index) {
  const error = errorLine.exec(line), place = position.exec(line), chain = chained.test(line);
  if (block.errors.length && !error && !place && !chain && !inTraceback.test(line)) return false;
  block.lines.push(index);
  if (chain) {
    block.earlier = block.errors.length ? {errors: block.errors, positions: block.positions} : block.earlier;
    block.errors = [];
    block.positions = [];
  } else if (error) {
    const previous = block.errors.at(-1);
    if (previous && previous.index !== index - 1) block.errors = [];
    block.errors.push({index, text: error[1] ?? ''});
  } else if (place) {
    const path = normalize(place[1]);
    block.files.add(path);
    block.positions.push({path, line: place[2]});
  }
  return true;
}

// "test_a.py::test_b[x - y] - KeyError: 'y'" can be cut in more than one place, so the headings
// decide which part is the name.
function matchRow({kind, parameters, name, text = '', file}, open) {
  if (name === undefined) return {title: file, text, blocks: open.get(kind + ' ' + file)};
  const ends = [...name.matchAll(/ - |$/g)].map(match => match.index), extra = parameters ? ' ' + parameters : '';
  let first;
  for (const end of ends.slice(0, 50)) {
    const title = titleOf('::' + name.slice(0, end)) + extra;
    if (title.includes('[') && !/[\])]$/.test(title)) continue;
    const match = {title, text: name.slice(end + 3), blocks: open.get(kind + ' ' + title)};
    if (match.blocks?.length) return match;
    first ??= match;
  }
  return first ?? {title: name, text: ''};
}

export function pytestReader(all, {clean, classify, signatureFor, rules}) {
  const results = new Map();
  if (!all.some(line => / FAILURES | ERRORS |short test summary info/.test(line))) return results;
  const assertionRule = rules.find(rule => rule.id === 'test-failure');
  const exceptionRule = rules.find(rule => rule.id === 'test-error');

  // A missing module or a refused connection has better advice than "a test failed".
  function diagnose(texts) {
    const type = exceptionType(texts[0]);
    if (type !== 'AssertionError') for (const text of texts) {
      const {rule, code} = classify(text);
      if (rule && rule.id !== 'generic-error' && rule !== assertionRule) return {rule, code};
    }
    // pytest.fail() and pytest.raises() end a test with "Failed".
    return {rule: type === 'AssertionError' || type === 'Failed' ? assertionRule : exceptionRule, code: type};
  }

  function blockResult(block) {
    const {errors, positions} = block.errors.length ? block : block.earlier ?? block;
    if (!errors.length) return;
    // A syntax error shows the file and the code before its name.
    const main = /^File "/.test(errors[0].text) ? errors.findLast(error => exceptionType(error.text)) ?? errors[0] : errors[0];
    const {rule, code} = diagnose([main.text, ...errors.map(error => error.text)]);
    // The last place in the project says more than one in an installed package.
    const place = positions.findLast(({path}) => !installed.test(path)) ?? positions.at(-1);
    const path = place?.path ?? (/\.py$/.test(block.title) ? block.title : undefined);
    const detail = `${publicTitle(block.title)}: ${main.text}`;
    return {index: main.index, finding: {rule, code, path, evidence: `${place ? `${place.path}:${place.line} ` : ''}${detail}`,
      signature: signatureFor(`${rule.id}:${path ?? ''}`, detail)}};
  }

  let run;
  const reset = () => { run = {blocks: [], summary: [], progress: [], totals: []}; };
  function finish() {
    const open = new Map(), findings = new Map(), nodes = new Map();
    const push = (map, key, value) => map.has(key) ? map.get(key).push(value) : map.set(key, [value]);
    for (const block of run.blocks) {
      const result = blockResult(block);
      block.finding = result?.finding;
      push(open, block.kind + ' ' + block.title, block);
      push(findings, block.title, block.finding);
      if (!result) continue;
      for (const index of block.lines) results.set(index, {duplicateOf: result.finding});
      results.set(result.index, result.finding);
    }
    for (const row of run.summary) {
      const {title, text, blocks} = matchRow(row, open);
      // Files can hold tests of the same name. The order of both sections is the same.
      const own = blocks?.findIndex(block => block.files.has(row.file)) ?? -1;
      const [block] = blocks?.splice(Math.max(own, 0), 1) ?? [];
      let finding = block?.finding;
      if (finding) results.set(row.index, {duplicateOf: finding});
      else {
        // Without a name, as in "[XPASS(strict)]", only the outcome is known.
        const {rule: named, code} = diagnose([text]);
        const rule = named === exceptionRule && !code && row.kind === 'FAILED' ? assertionRule : named;
        finding = {rule, code, path: row.file, evidence: row.line, signature: signatureFor(rule.id, row.line)};
        results.set(row.index, finding);
      }
      if (!nodes.has(row.file + ' ' + title)) nodes.set(row.file + ' ' + title, finding);
    }
    for (const {index, node} of run.progress) {
      const title = titleOf(node), sameName = findings.get(title);
      const finding = nodes.get(fileOf(node) + ' ' + title) ?? (sameName?.every(Boolean) ? sameName[0] : undefined);
      if (finding) results.set(index, {duplicateOf: finding});
    }
    // "2 failed" is no third failure.
    if (nodes.size || run.blocks.some(block => block.finding)) for (const index of run.totals) results.set(index, {total: true});
    reset();
  }

  reset();
  let part, block;
  for (let index = 0; index < all.length; index++) {
    const line = clean(all[index]);
    if (runStart.test(line)) {
      finish();
      part = block = undefined;
      continue;
    }
    const next = section.exec(line)?.[1];
    if (next || runEnd.test(line)) {
      if (!next) {
        run.totals.push(index);
        finish();
      }
      part = next;
      block = undefined;
      continue;
    }
    if (!part) {
      const row = progressRow.exec(line);
      if (row) run.progress.push({index, node: row[1] ?? row[2]});
    } else if (part === 'short test summary info') {
      const row = summaryRow.exec(line);
      if (row) run.summary.push({index, kind: row[1], parameters: row[2], file: normalize(row[3]), name: row[4], text: row[5], line});
    } else {
      const title = heading.exec(line)?.[1];
      if (title) {
        block = readBlock(title);
        run.blocks.push(block);
      } else if (block && (captured.test(line) || anySection.test(line) || !addLine(block, line, index))) block = undefined;
    }
  }
  finish();
  return results;
}
