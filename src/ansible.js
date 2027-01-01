const annotation = /^##\[(?:error|warning)\]\s*/;
const banner = /^(PLAY|TASK|RUNNING HANDLER) \[([^\r\n]+)\] \*+$/;
const recapHeader = /^PLAY RECAP \*+$/;
const recapHost = /^([^\s:]+)\s*:\s+ok=\d+\s+changed=\d+\s+unreachable=(\d+)\s+failed=(\d+)\b/;
const taskPathLine = /^task path:\s+((?:[A-Za-z]:)?[^\r\n]+?):(\d+)$/;
const taskStatus = /^(?:ok|changed|skipping|included|rescued|fatal|failed): \[/;
const taskFailure = /^(fatal|failed): \[([^\s\]]+)(?: -> [^\s\]]+)?\](?:: (FAILED|UNREACHABLE)!)?(?: \(item=[^\r\n]*?\))? =>(?:\s+(.*))?$/;
const errorHeader = /^ERROR!\s+(\S.*)$/;
const errorLocation = /^The error appears to be in '([^'\r\n]+)': line (\d+), column (\d+)/;
const ansibleErrorPhrase = /^(?:Syntax Error while loading YAML\.|couldn't resolve module\/action\b|the (?:playbook|role|file):?\s[^\r\n]*(?:was not found|could not be found)|We were unable to read either as JSON nor YAML|A vault password must be specified|Decryption failed|Invalid play attribute|conflicting action statements|no hosts matched)/i;
const sharedClosed = /^Shared connection to .+ closed\.$/i;
const broad = ['generic-error', 'test-failure'];
const maxPayloadLines = 80;
const maxPayloadBytes = 32768;

const normalize = path => path.replaceAll('\\', '/').replace(/^\.\//, '');
const oneLine = value => value
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
  .trim();
const firstLine = value => typeof value === 'string'
  ? value.split(/\r?\n/).map(oneLine).find(Boolean)
  : undefined;
const lastLine = value => typeof value === 'string'
  ? value.split(/\r?\n/).map(oneLine).filter(Boolean).at(-1)
  : undefined;

function normalizeHostInReason(reason, host) {
  if (host.length < 3) return reason;
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return reason.replace(new RegExp(`(?<![\\w.-])${escaped}(?![\\w.-])`, 'g'), '<host>');
}

function advanceJsonDepth(text, state) {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (state.inString) {
      if (state.escaped) state.escaped = false;
      else if (ch === '\\') state.escaped = true;
      else if (ch === '"') state.inString = false;
    } else if (ch === '"') {
      state.inString = true;
    } else if (ch === '{') {
      state.depth++;
    } else if (ch === '}') {
      state.depth--;
    }
  }
  // JSON strings cannot span raw newlines; reset so a line clipped by redaction
  // (such as Authorization: [REDACTED]) does not swallow the closing brace.
  state.inString = false;
  state.escaped = false;
}

function readPayload(start, rest, prefix, all, lineAt, stream) {
  if (!rest || !rest.startsWith('{')) return {raw: rest ?? '', end: start};
  const state = {depth: 0, inString: false, escaped: false};
  advanceJsonDepth(rest, state);
  if (state.depth <= 0) return {raw: rest, end: start};
  const parts = [rest];
  let size = rest.length;
  let end = start;
  const limit = Math.min(all.length, start + maxPayloadLines + 1);
  for (let j = start + 1; j < limit && stream(all[j]) === prefix; j++) {
    const next = lineAt(j);
    // Stop if the next line starts another Ansible event (for example after redaction
    // strips the closing brace of a single-line JSON payload).
    if (next === '...ignoring' || banner.test(next) || recapHeader.test(next) ||
        errorHeader.test(next) || taskStatus.test(next)) break;
    // A clipped object can be followed immediately by another tool's log.
    if (next && !/^(?:["{}\[\],]|-?\d|true\b|false\b|null\b)/.test(next.trimStart())) break;
    if (size + next.length > maxPayloadBytes) break;
    end = j;
    parts.push(next);
    size += next.length + 1;
    advanceJsonDepth(next, state);
    if (state.depth <= 0) break;
  }
  return {raw: parts.join('\n'), end};
}

function findIgnoring(end, prefix, all, lineAt, stream) {
  const limit = Math.min(all.length, end + 3);
  for (let j = end + 1; j < limit && stream(all[j]) === prefix; j++) {
    const next = lineAt(j);
    if (!next) continue;
    return next === '...ignoring' ? j : -1;
  }
  return -1;
}

// Fallback extractor for truncated JSON or JSON broken by credential redaction.
function extractField(text, key) {
  const match = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\\\r\\n]|\\\\.)*)`).exec(text);
  if (!match) return;
  return match[1].replace(/\\(n|r|t|"|\\)/g, (_, ch) =>
    ({n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\'})[ch]);
}

function parseReason(raw, statusLabel) {
  const trimmed = raw.trim();
  if (!trimmed) return {reason: statusLabel};
  let data;
  if (trimmed.startsWith('{')) {
    try {
      data = JSON.parse(trimmed);
    } catch {
      data = undefined;
    }
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const stderr = firstLine(data.stderr) ?? (Array.isArray(data.stderr_lines)
      ? data.stderr_lines.map(v => typeof v === 'string' ? oneLine(v) : '').find(Boolean)
      : undefined);
    const moduleErr = lastLine(data.module_stderr);
    const moduleOut = lastLine(data.module_stdout);
    const usableModuleErr = moduleErr && !sharedClosed.test(moduleErr) ? moduleErr : undefined;
    const msg = firstLine(data.msg);
    const reason = stderr
      ?? usableModuleErr
      ?? moduleOut
      ?? msg
      ?? firstLine(data.censored)
      ?? lastLine(data.exception)
      ?? moduleErr
      ?? (typeof data.rc === 'number' ? `exit code ${data.rc}` : statusLabel);
    return {reason, isAllItemsCompleted: msg === 'All items completed'};
  }
  if (trimmed.startsWith('{')) {
    const stderr = firstLine(extractField(trimmed, 'stderr'));
    const moduleErr = lastLine(extractField(trimmed, 'module_stderr'));
    const moduleOut = lastLine(extractField(trimmed, 'module_stdout'));
    const usableModuleErr = moduleErr && !sharedClosed.test(moduleErr) ? moduleErr : undefined;
    const msg = firstLine(extractField(trimmed, 'msg'));
    const censored = firstLine(extractField(trimmed, 'censored'));
    const reason = stderr ?? usableModuleErr ?? moduleOut ?? msg ?? censored ?? moduleErr ?? statusLabel;
    return {reason, isAllItemsCompleted: msg === 'All items completed'};
  }
  return {reason: firstLine(trimmed) ?? statusLabel};
}

function readPlaybookError(start, message, prefix, all, lineAt, stream) {
  let path, line, column, detailLine;
  const limit = Math.min(all.length, start + 11);
  for (let j = start + 1; j < limit && stream(all[j]) === prefix; j++) {
    const next = lineAt(j);
    if (!next) continue;
    const loc = errorLocation.exec(next);
    if (loc) {
      path = normalize(loc[1]);
      line = loc[2];
      column = loc[3];
      break;
    }
    if (banner.test(next) || recapHeader.test(next) || errorHeader.test(next)) break;
    if (!detailLine && message === 'Syntax Error while loading YAML.' &&
        !/^(?:The offending line appears to be:|\^)/.test(next)) {
      detailLine = next;
    }
  }
  return {path, line, column, detailLine};
}

// Reads Ansible task failures (fatal/failed/UNREACHABLE), playbook/YAML ERROR! diagnostics,
// skips ...ignoring tasks, deduplicates loop summaries and PLAY RECAP rows, and groups
// repeated failures across hosts and items under one signature per task and reason.
export function ansibleReader(all, {clean, stream, classify, signatureFor, rules}) {
  const results = new Map();
  const rule = rules.find(entry => entry.id === 'ansible-failure');
  const lineAt = i => i >= 0 && i < all.length ? clean(all[i]).replace(annotation, '') : '';
  const states = new Map();
  const stateFor = prefix => {
    let state = states.get(prefix);
    if (!state) {
      state = {
        section: undefined,
        currentTask: undefined,
        taskPath: undefined,
        taskLine: undefined,
        inRecap: false,
        seenAnsible: false,
        failedHosts: new Map(),
        itemFailures: new Map()
      };
      states.set(prefix, state);
    }
    return state;
  };

  for (let i = 0; i < all.length; i++) {
    const prefix = stream(all[i]);
    const st = stateFor(prefix);
    const line = lineAt(i);
    if (!line) {
      st.inRecap = false;
      continue;
    }

    if (recapHeader.test(line)) {
      st.seenAnsible = st.inRecap = true;
      st.section = st.currentTask = st.taskPath = st.taskLine = undefined;
      st.itemFailures = new Map();
      continue;
    }
    if (st.inRecap) {
      const hostRow = recapHost.exec(line);
      if (hostRow && (Number(hostRow[2]) > 0 || Number(hostRow[3]) > 0) && st.failedHosts.has(hostRow[1])) {
        results.set(i, {duplicateOf: st.failedHosts.get(hostRow[1])});
      }
      continue;
    }

    const head = banner.exec(line);
    if (head) {
      st.seenAnsible = true;
      st.taskPath = st.taskLine = undefined;
      st.itemFailures = new Map();
      if (head[1] === 'PLAY') {
        st.section = st.currentTask = undefined;
      } else {
        st.section = head[1];
        st.currentTask = head[2];
      }
      continue;
    }

    if (st.seenAnsible && line.startsWith('task path:')) {
      const loc = taskPathLine.exec(line);
      if (loc) {
        st.taskPath = normalize(loc[1]);
        st.taskLine = loc[2];
      }
      continue;
    }

    if (line.startsWith('ERROR! ')) {
      const err = errorHeader.exec(line);
      if (err) {
        const message = oneLine(err[1]);
        const extra = readPlaybookError(i, message, prefix, all, lineAt, stream);
        if (st.seenAnsible || extra.path || ansibleErrorPhrase.test(message)) {
          const detail = extra.detailLine ? `${message}: ${extra.detailLine}` : message;
          const place = extra.path ? `${extra.path}:${extra.line}:${extra.column}` : undefined;
          results.set(i, {
            rule,
            code: null,
            path: extra.path,
            evidence: place ? `${place} ${detail}` : detail,
            signature: signatureFor(`${rule.id}:${JSON.stringify([extra.path ?? '', '', 'ERROR'])}`, detail)
          });
          st.seenAnsible = true;
        }
      }
      continue;
    }

    if (!(line.startsWith('fatal: [') || line.startsWith('failed: [')) || !line.includes(' =>')) continue;
    const match = taskFailure.exec(line);
    if (!match) continue;
    const [, kind, host, status, rest] = match;
    if (kind === 'fatal' && !status) continue;
    st.seenAnsible = true;

    const {raw, end} = readPayload(i, rest, prefix, all, lineAt, stream);
    const ignoringAt = findIgnoring(end, prefix, all, lineAt, stream);
    if (ignoringAt >= 0) {
      for (let j = i; j <= ignoringAt; j++) results.set(j, {total: true});
      i = ignoringAt;
      continue;
    }

    const statusLabel = status === 'UNREACHABLE' ? 'UNREACHABLE' : 'FAILED';
    const {reason, isAllItemsCompleted} = parseReason(raw, statusLabel);
    if (kind === 'fatal' && isAllItemsCompleted && st.itemFailures.has(host)) {
      const existing = st.itemFailures.get(host);
      for (let j = i; j <= end; j++) {
        if (j === i || broad.includes(classify(lineAt(j)).rule?.id)) results.set(j, {duplicateOf: existing});
      }
      i = end;
      continue;
    }

    const place = st.taskPath ? `${st.taskPath}:${st.taskLine}` : undefined;
    const label = st.currentTask ? `${st.section} [${st.currentTask}]` : undefined;
    const evidence = [place, label, `[${host}] ${statusLabel}: ${reason}`].filter(Boolean).join(' ');
    const sigReason = normalizeHostInReason(reason, host);
    const item = {
      rule,
      code: null,
      path: st.taskPath,
      evidence,
      signature: signatureFor(`${rule.id}:${JSON.stringify([st.taskPath ?? '', st.currentTask ?? '', statusLabel])}`, sigReason)
    };
    results.set(i, item);
    st.failedHosts.set(host, item);
    if (kind === 'failed') st.itemFailures.set(host, item);
    for (let j = i + 1; j <= end; j++) {
      if (broad.includes(classify(lineAt(j)).rule?.id)) results.set(j, {duplicateOf: item});
    }
    i = end;
  }
  return results;
}
