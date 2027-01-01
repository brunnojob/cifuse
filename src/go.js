const annotation = /^##\[error\]\s*/;
const packageHeader = /^# \[?([\w./~-]+)\]?(?: \[[^\]]+\])?$/;
const compilerError = /^(?:vet: )?((?:[A-Za-z]:)?[^\s:]+\.go):(\d+)(?::(\d+))?: (.+)$/;
const buildFailed = /^FAIL\s+(\S+)\s+\[(?:build|setup) failed\]$/;
const packageResult = /^(?:FAIL|ok)\s+(\S+)\s+(?:\d+\.\d+s|\(cached\)|\[)/;
const testFailed = /^--- FAIL: (\S+) \(\d+\.\d+s\)$/;
const testStarted = /^=== (?:RUN|CONT|NAME)\s+(\S+)/;
const testEnded = /^--- (PASS|SKIP|FAIL): (\S+)/;
const testMessage = /^([^\s:]+\.go):(\d+): ?(.*)$/;
const crash = /^(?:panic|fatal error): (.+)$/;
const goroutine = /^goroutine \d+ .*\[[^\]]+\]:$/;
const frameFile = /^((?:[A-Za-z]:)?[^:]+\.go):(\d+)(?: \+0x[\da-f]+)?$/;
const runtimeFrame = /^(?:panic\(|runtime[./]|testing\.|created by )/;
const dataRace = /^WARNING: DATA RACE$/;
const checksumMismatch = /^(?:go: )?(?:verifying [^:]+: )?checksum mismatch$/i;

// GitHub runners check out to work/<repo>/<repo>, so the rest is the path in the repository.
const normalize = path => path.replaceAll('\\', '/').replace(/^\.\//, '')
  .replace(/^(?:\/(?:home|Users)\/runner\/work|[A-Za-z]:\/a)\/([^/]+)\/\1\//, '');
// A signature replaces separate numbers with "#". Subtests such as "TestAdd/1" and "TestAdd/2" differ
// only by their number, so it is joined to a letter.
const testKey = name => name.replace(/\d+/g, 'n$&');

function finding(rule, path, detail, parts) {
  return {rule, code: null, path, detail, evidence: parts.filter(Boolean).join(' · ')};
}

// The first message of a test, with the text that testify prints on the lines below it.
function messageAt(all, index, clean) {
  const match = testMessage.exec(clean(all[index]));
  if (!match) return;
  let text = match[3];
  for (let i = index + 1; !text && i < Math.min(all.length, index + 12); i++)
    text = /^Error:\s+(.+)$/.exec(clean(all[i]))?.[1] ?? '';
  return {index, path: normalize(match[1]), text: `${normalize(match[1])}:${match[2]}${text ? ': ' + text : ''}`};
}

// The first frame outside the Go runtime is where the program panicked.
function crashFrame(all, start, clean) {
  let root;
  for (let i = start + 1; i + 1 < Math.min(all.length, start + 200); i += 2) {
    const call = clean(all[i]);
    const file = frameFile.exec(clean(all[i + 1]));
    if (!call || !file) return;
    const path = file[1].replaceAll('\\', '/');
    root ??= /^(.*\/)?(?:runtime|testing)\//.exec(path)?.[1];
    if (runtimeFrame.test(call) || (root && path.startsWith(root))) continue;
    return {path: normalize(path), line: file[2]};
  }
}

// Call the returned function for every line of one log, in order. It returns a finding, or
// {covered: package} for a line that only repeats findings already reported for that package.
export function goReader(all, clean, stream) {
  const messages = new Map(), reported = new Set(), skipped = new Set();
  let compiling, running, runningStream, failed, crashed = -1, lookup = {end: -1};

  // Go names the package only after its tests, on the line with the package result.
  function packageAfter(index) {
    if (index < lookup.end) return lookup.name;
    let name, end = index + 1;
    for (; end < all.length && !name; end++)
      if (/(?:FAIL|ok)\s/.test(all[end])) name = packageResult.exec(clean(all[end]))?.[1];
    lookup = {name, end: end - 1};
    return name;
  }

  // A verbose test prints its message before the result. Only fold it into a complete
  // result for this test: the log may stop here or switch to a parallel test.
  function hasResult(name, index) {
    for (let i = index + 1; i < Math.min(all.length, index + 200); i++) {
      if (stream(all[i]) !== runningStream) return false;
      const line = clean(all[i]).replace(annotation, '');
      const end = testEnded.exec(line);
      if (end) return end[2] === name && /^ \(\d+\.\d+s\)$/.test(line.slice(end[0].length));
      if (/^(?:===|---|FAIL|PASS|ok)(?:\s|$)/.test(line) || crash.test(line)) break;
    }
    return false;
  }

  function failedTest(name, index) {
    let message, subtest = false;
    for (let i = index + 1; i < Math.min(all.length, index + 200); i++) {
      const line = clean(all[i]), ended = testEnded.exec(line);
      // A test with failing subtests is reported through them, and a panic says more than its test.
      if (ended?.[2].startsWith(name + '/')) {
        if (ended[1] === 'FAIL') return;
        subtest = true;
        continue;
      }
      if (!message && crash.test(line)) {
        failed = name;
        return;
      }
      if (ended || crash.test(line) || testStarted.test(line) || /^(?:FAIL|ok)\b/.test(line)) break;
      if (!subtest) message ??= messageAt(all, i, clean);
    }
    if (message) skipped.add(message.index);
    message ??= messages.get(name);
    const pkg = packageAfter(index);
    if (pkg) reported.add(pkg);
    return {...finding('test-failure', message?.path, `${pkg ?? ''} ${testKey(name)}`,
      [message?.text, `--- FAIL: ${name}`, pkg]), pkg};
  }

  // A data race prints each conflicting access as its own goroutine stack. Report the first
  // project frame of the race, so repeated races stay grouped by this rule.
  function raceReport(index) {
    for (let i = index + 1; i < Math.min(all.length, index + 80); i++) {
      const file = frameFile.exec(clean(all[i]));
      if (!file || /\/src\/runtime\//.test(file[1])) continue;
      const path = normalize(file[1]);
      return finding('go-data-race', path, 'WARNING: DATA RACE', ['WARNING: DATA RACE', `${path}:${file[2]}`]);
    }
    return finding('go-data-race', undefined, 'WARNING: DATA RACE', ['WARNING: DATA RACE']);
  }

  function crashReport(line, text, index) {
    let start = index + 1;
    while (start < Math.min(all.length, index + 50) && !goroutine.test(clean(all[start]))) start++;
    if (!goroutine.test(clean(all[start] ?? ''))) return;
    crashed = start;
    const frame = crashFrame(all, start, clean);
    const pkg = failed && packageAfter(index);
    if (pkg) reported.add(pkg);
    const found = finding('go-panic', frame?.path, text.replace(/ \[recovered[^\]]*\]$/, ''),
      [frame && `${frame.path}:${frame.line}`, line, failed, pkg]);
    failed = undefined;
    return {...found, pkg};
  }

  return (cleanLine, index) => {
    if (index < crashed) return crash.test(cleanLine) ? {covered: undefined} : undefined;
    const line = cleanLine.replace(annotation, '');
    const header = packageHeader.exec(line);
    if (header) {
      compiling = header[1];
      return;
    }
    const error = compiling && compilerError.exec(line);
    if (error) {
      const path = normalize(error[1]), place = [path, error[2], error[3]].filter(Boolean).join(':');
      reported.add(compiling);
      return {...finding('go-compilation', path, error[4], [`${place}: ${error[4]}`, compiling]), pkg: compiling};
    }
    if (!line || /^(?:FAIL|ok|---|===|\?)\s/.test(line)) compiling = undefined;
    // Two packages may have a test of the same name.
    if (packageResult.test(line)) messages.clear();

    const started = testStarted.exec(line);
    if (started) {
      running = started[1];
      runningStream = stream(all[index]);
    }
    else if (testEnded.test(line)) running = undefined;
    else if (running && !messages.has(running)) {
      const message = messageAt(all, index, clean);
      if (message) {
        messages.set(running, message);
        if (stream(all[index]) === runningStream && hasResult(running, index)) return {covered: undefined};
      }
    }
    if (skipped.has(index) || (/^Error:\s/.test(line) && /^\s*Error Trace:/.test(clean(all[index - 1] ?? ''))))
      return {covered: undefined};

    const test = testFailed.exec(line);
    if (test) return failedTest(test[1], index);
    const stopped = crash.exec(line);
    if (stopped) return crashReport(line, stopped[1], index);
    if (dataRace.test(line)) return raceReport(index);
    if (checksumMismatch.test(line)) return finding('go-module-checksum', undefined, 'module checksum mismatch', [line]);

    const build = buildFailed.exec(line);
    if (build) return reported.has(build[1]) ? {covered: build[1]} :
      finding('go-compilation', undefined, line, [line]);
    const result = /^FAIL\s/.test(line) && packageResult.exec(line)?.[1];
    if (result && reported.has(result)) return {covered: result};
  };
}
