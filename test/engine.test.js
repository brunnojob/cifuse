import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze,redact,markdown,MAX_BYTES,exportReport} from '../src/engine.js';
import {rules} from '../src/rules.js';
const scan=(text,options)=>analyze([{name:'build.log',text}],options);
test('deduplicates timestamps and preserves exact source lines',()=>{const r=scan('2026-01-01T10:00:00Z Error: connect ECONNREFUSED host:5432\n2026-01-01T10:01:00Z Error: connect ECONNREFUSED host:5432');assert.equal(r.findings.length,1);assert.equal(r.findings[0].count,2);assert.deepEqual(r.findings[0].locations.map(l=>l.line),[1,2]);assert.equal(r.findings[0].rule,'network-failure');});
test('baseline classifies new, existing and resolved signatures',()=>{const before=scan('Error: connect ECONNREFUSED host\nENOSPC');const after=scan('Error: connect ECONNREFUSED host\nModuleNotFoundError: absent',{baseline:before});assert.equal(after.summary.new,1);assert.equal(after.summary.resolved,1);assert.equal(after.findings[0].status,'existing');});
test('does not merge different modules',()=>{assert.equal(scan("Cannot find module 'a'\nCannot find module 'b'").summary.groups,2);});
test('redacts common secrets from evidence, context, filenames and signatures',()=>{const token='ghp_'+'a'.repeat(36);const r=analyze([{name:token,text:`TOKEN=secret\nError: ${token} https://user:pass@example.com?token=private\nAuthorization: Bearer sensitive.value`}]);const result=JSON.stringify(r);for(const secret of [token,'secret','user:pass','private','sensitive.value'])assert.ok(!result.includes(secret));});
test('retains only ten occurrence locations with full count',()=>{const r=scan(Array(30).fill('ENOSPC').join('\n'));assert.equal(r.findings[0].count,30);assert.equal(r.findings[0].locations.length,10);});
test('supports Portuguese report and hints',()=>{const r=scan('ENOSPC',{lang:'pt-BR'});assert.equal(r.findings[0].title,'Armazenamento do runner esgotado');assert.match(markdown(r),/relatório de falhas/);});
test('rejects malformed and oversized input',()=>{assert.throws(()=>analyze([{name:'a',text:'x'.repeat(MAX_BYTES+1)}]),RangeError);assert.throws(()=>analyze([{name:'a'}]),TypeError);assert.throws(()=>analyze(Array.from({length:101},()=>({name:'a',text:''}))),RangeError);assert.throws(()=>scan('ENOSPC',{baseline:{schemaVersion:1,findings:[{}]}}),TypeError);});
test('empty or normal logs are not failures',()=>{assert.equal(scan('All tests passed\n0 errors').summary.groups,0);assert.equal(analyze([]).summary.groups,0);});
test('strips ANSI control sequences',()=>{assert.equal(redact('\u001b[31mError:\u001b[0m bad'),'Error: bad');});
test('Markdown escapes untrusted HTML and links',()=>{const md=markdown(scan('Error: <img src=x onerror=alert(1)> [click](https://x)'));assert.ok(!md.includes('<img'));assert.ok(!md.includes('[click]('));});

test('groups diagnostics by explicit code and then by source file without merging signatures', () => {
  const report = analyze([
    {name: 'typecheck.log', text: [
      'src/a.ts(3,2): error TS2322: expected a string',
      'src/a.ts(4,2): error TS2322: expected a string',
      'src/b.ts(5,2): error TS2322: expected a number',
      'src/b.ts(7,2): error TS2307: Cannot find module "./dep"'
    ].join('\n')},
    {name: 'other.log', text: 'C:\\checkout\\src\\c.ts:8:2 - error TS2322: expected a URL'}
  ]);

  assert.equal(report.summary.groups, 4);
  assert.deepEqual(report.errorGroups.map(group => [group.code, group.count]), [['TS2322', 4], ['TS2307', 1]]);
  assert.deepEqual(report.errorGroups[0].files.map(file => [file.kind, file.path, file.count]), [
    ['source', 'src/a.ts', 2], ['source', 'src/b.ts', 1], ['source', 'C:/checkout/src/c.ts', 1]
  ]);
  assert.equal(report.findings.at(-2).rule, 'missing-module');
  assert.deepEqual(report.errorGroups[0].files[0].findings[0].locationIndexes, [0, 1]);
  const md = markdown(report);
  assert.equal(md.match(/^## TS2322 · /gm).length, 1);
  assert.match(md, /### Source file: src\/a\.ts \(2\)[\s\S]*### Source file: src\/b\.ts \(1\)[\s\S]*## TS2307 · /);
});

test('falls back to the input log when the finding has no source file', () => {
  const report = analyze([
    {name: 'first.log', text: 'Error: connect ECONNREFUSED 127.0.0.1:5432\nnpm ERR! code ETARGET\nfatal: failed'},
    {name: 'second.log', text: 'Error: connect ECONNREFUSED 127.0.0.1:5432\nfatal: other failure'}
  ]);
  assert.deepEqual(report.errorGroups.map(group => [group.code, group.rule, group.count]), [
    ['ECONNREFUSED', 'network-failure', 2], ['ETARGET', 'generic-error', 1], [null, 'generic-error', 2]
  ]);
  assert.deepEqual(report.errorGroups[0].files.map(file => [file.kind, file.path]), [['log', 'first.log'], ['log', 'second.log']]);
  assert.equal(analyze([{name: 'ok.log', text: 'npm info code OK'}]).summary.groups, 0);
});

test('uses an explicit Rust source span or test file and keeps the original log line', () => {
  const report = scan('error[E0308]: mismatched types\n  --> src/lib.rs:4:9\nFAIL tests/app.test.ts\nAssertionError: false');
  assert.deepEqual(report.errorGroups.map(group => group.files.map(file => [file.kind, file.path])), [
    [['source', 'src/lib.rs']], [['source', 'tests/app.test.ts'], ['log', 'build.log']]
  ]);
  assert.equal(report.errorGroups[0].files[0].findings[0].firstLocation.line, 1);
});

test('counts all files after the context limit and still retains a log location for each', () => {
  const report = analyze([
    {name: 'many.log', text: Array(12).fill('ENOSPC').join('\n')},
    {name: 'later.log', text: 'continuing\nENOSPC'}
  ]);
  assert.equal(report.findings[0].locations.length, 10);
  assert.deepEqual(report.errorGroups[0].files.map(file => [file.path, file.count]), [['many.log', 12], ['later.log', 1]]);
  assert.deepEqual(report.errorGroups[0].files[1].findings[0].firstLocation, {file: 'later.log', line: 2});
  assert.match(markdown(report), /- later\.log:2$/m);
});

test('accepts v1 baselines that only have flat signatures', () => {
  const previous = scan('ENOSPC');
  const baseline = {schemaVersion: 1, findings: previous.findings.map(({signature}) => ({signature}))};
  const report = scan('ENOSPC\nError: connect ECONNREFUSED service', {baseline});
  assert.equal(report.summary.new, 1);
  assert.equal(report.summary.unchanged, 1);
  assert.equal(report.findings[0].status, 'existing');
  assert.equal(report.errorGroups.length, 2);
});

test('recognizes Maven compiler evidence and preserves the log location', () => {
  const log = [
    '[ERROR] COMPILATION ERROR :',
    '[ERROR] src/main/java/Example.java:[3,5] cannot find symbol',
    '[INFO] BUILD FAILURE',
    '[ERROR] Failed to execute goal org.apache.maven.plugins:maven-compiler-plugin:3.11.0:compile (default-compile) on project demo: Compilation failure'
  ].join('\n');
  const report = scan(log);
  assert.deepEqual(report.findings.map(finding => finding.rule), ['maven-compilation', 'maven-compilation']);
  assert.deepEqual(report.findings.map(finding => finding.locations[0].line), [1, 4]);
  assert.match(report.findings[0].hint, /Inspect the compiler messages/);
});

test('includes a Portuguese hint for a failed Maven testCompile goal', () => {
  const report = scan(
    '[ERROR] Failed to execute goal org.apache.maven.plugins:maven-compiler-plugin:3.11.0:testCompile (default-testCompile) on project demo: Compilation failure',
    {lang:'pt-BR'}
  );
  assert.equal(report.findings[0].rule, 'maven-compilation');
  assert.equal(report.findings[0].title, 'Falha de compilação Maven');
  assert.match(report.findings[0].hint, /mensagens do compilador/);
});

test('does not report Maven compilation for test failures, generic failures, or successful builds', () => {
  const testFailure = scan('[ERROR] There are test failures.\n[INFO] BUILD FAILURE');
  const otherFailure = scan('[ERROR] BUILD FAILURE\n[ERROR] Failed to execute goal org.apache.maven.plugins:maven-surefire-plugin:3.2.5:test (default-test) on project demo: There are test failures.');
  const success = scan('[INFO] Compiling 2 source files to target/classes\n[INFO] BUILD SUCCESS');
  assert.equal(testFailure.summary.groups, 0);
  assert.deepEqual(otherFailure.findings.map(finding => finding.rule), ['test-failure']);
  assert.equal(success.summary.groups, 0);
});

const samples={'dependency-conflict':'npm ERR! ERESOLVE unable to resolve dependency tree','lockfile-drift':'ERR_PNPM_OUTDATED_LOCKFILE','missing-module':"Cannot find module 'foo'",'type-error':'src/a.ts(1,2): error TS2322: broken','maven-compilation':'[ERROR] COMPILATION ERROR :','test-failure':'AssertionError: expected true','permission-denied':'EACCES: access denied','network-failure':'ENOTFOUND registry.example','disk-full':'No space left on device','memory-limit':'JavaScript heap out of memory','command-missing':'tool: command not found','timeout':'TimeoutError: wait failed','generic-error':'fatal: unknown problem'};
for(const rule of rules)test(`recognizes ${rule.id}`,()=>assert.equal(scan(samples[rule.id]).findings[0].rule,rule.id));
const pythonTraceback=`Traceback (most recent call last):
  File "app/main.py", line 3, in <module>
    import requests
ModuleNotFoundError: No module named 'requests'`;
test('recognizes a Python ModuleNotFoundError traceback with source line, grouping and context',()=>{const r=scan(pythonTraceback);assert.equal(r.findings.length,1);const f=r.findings[0];assert.equal(f.rule,'missing-module');assert.equal(f.count,1);assert.equal(f.locations[0].line,4);assert.deepEqual(f.locations[0].context,['    import requests',"ModuleNotFoundError: No module named 'requests'"]);});
test('groups repeated Python import failures without merging distinct modules', () => {
  const requestsError = "ModuleNotFoundError: No module named 'requests'";
  const report = scan([requestsError, requestsError, "ModuleNotFoundError: No module named 'pandas'"].join('\n'));
  assert.deepEqual(report.findings.map(finding => finding.count), [2, 1]);
  assert.deepEqual(report.findings[0].locations.map(location => location.line), [1, 2]);
});
test('ImportError without a module name is not claimed as a missing module',()=>{assert.equal(scan("ImportError: cannot import name 'helper' from 'app.utils'").summary.groups,0);});
test('prose quoting the Python phrases is not a failure',()=>{const r=scan(`The docs explain that a "No module named" message means the dependency
was not installed, and that ModuleNotFoundError is raised by Python.
FAQ: What does "No module named requests" mean? It means ModuleNotFoundError.`);assert.equal(r.summary.groups,0);});
test('unquoted prose mentioning No module named is not a failure',()=>{assert.equal(scan('The tutorial says No module named requests can be confusing.').summary.groups,0);});
test('bare line-start No module named still matches',()=>{assert.equal(scan("No module named 'django'").findings[0].rule,'missing-module');});
test('recognizes ImportError and qualified Python exceptions at the start of cleaned lines', () => {
  const report = scan("ImportError: No module named 'requests'\n2026-01-01T10:01:00Z builtins.ModuleNotFoundError: No module named 'pandas'");
  assert.deepEqual(report.findings.map(finding => finding.rule), ['missing-module', 'missing-module']);
});

test('ignores complete Python exception forms embedded in prose', () => {
  const report = scan([
    `The guide shows "ImportError: No module named 'requests'" as an example.`,
    'The guide explains ModuleNotFoundError: install the dependency first.'
  ].join('\n'));
  assert.equal(report.summary.groups, 0);
});

test('recognizes ENOTFOUND as a DNS error code without matching embedded text', () => {
  const report = scan('getaddrinfo ENOTFOUND registry.example\nprefixENOTFOUNDsuffix');
  assert.deepEqual(report.findings.map(finding => finding.rule), ['network-failure']);
  assert.deepEqual(report.findings[0].locations.map(location => location.line), [1]);
});

test('successful Python run produces no findings',()=>{assert.equal(scan('python -m pytest\nAll dependencies imported\nOK').summary.groups,0);});

const ghLog = (job, step, ...lines) => lines.map(line => `${job}\t${step}\t2026-01-01T10:00:00.1234567Z ${line}`).join('\n');
test('strips the job and step columns from gh run view logs', () => {
  const report = scan([
    // gh keeps the BOM that starts each step log, so it lands after the second tab.
    'test (22)\tRun npm test\t\ufeff2026-01-01T10:00:00.1234567Z ENOSPC',
    ghLog('test (22)', 'Run npm test', '\u001b[31msrc/a.ts(3,5): error TS2322: Type A\u001b[0m', "ModuleNotFoundError: No module named 'requests'"),
    ghLog('test (24)', 'Run npm test', 'src/a.ts(3,5): error TS2322: Type A', "ModuleNotFoundError: No module named 'requests'")
  ].join('\n'));
  assert.deepEqual(report.findings.map(f => [f.rule, f.count, f.evidence]), [
    ['disk-full', 1, 'ENOSPC'],
    ['type-error', 2, 'src/a.ts(3,5): error TS2322: Type A'],
    ['missing-module', 2, "ModuleNotFoundError: No module named 'requests'"]
  ]);
  const typeErrors = report.errorGroups.find(group => group.code === 'TS2322');
  assert.deepEqual(typeErrors.files.map(f => [f.kind, f.path, f.count]), [['source', 'src/a.ts', 2]]);
});
test('gives a gh run view log the same signatures as the plain log', () => {
  const lines = ['error[E0308]: mismatched types', '  --> src/lib.rs:4:2', 'FAIL test/a.test.js'];
  const piped = scan(ghLog('build', 'UNKNOWN STEP', ...lines));
  const plain = scan(lines.join('\n'));
  assert.deepEqual(piped.findings.map(f => f.signature), plain.findings.map(f => f.signature));
  assert.deepEqual(piped.errorGroups, plain.errorGroups);
});
test('keeps tab separated text that is not a gh run view prefix', () => {
  const line = 'src/a.ts\t3\terror TS2322: Type A';
  assert.equal(scan(line).findings[0].evidence, line);
  const noTime = 'build\tcompile\t2026 ENOSPC';
  assert.equal(scan(noTime).findings[0].evidence, noTime);
  // GitHub always writes seven fractional digits, so other tab separated logs keep their columns.
  const otherLog = 'ENOSPC\t/var\t2026-01-01T10:00:00Z cleanup finished';
  assert.equal(scan(otherLog).findings[0].evidence, otherLog);
});
test('a step name that looks like a credential does not hide the errors of the step', () => {
  for (const step of ['Run curl -H "Authorization: Bearer $T"', 'Set API_KEY:']) {
    const report = scan(ghLog('deploy', step, 'ENOSPC', 'Error: TOKEN=private rejected'));
    assert.deepEqual(report.findings.map(f => f.evidence), ['ENOSPC', 'Error: TOKEN=[REDACTED] rejected']);
    assert.ok(!JSON.stringify(report).includes('private'));
  }
});

test('wrapped GitHub logs still compare with raw and hashed pre-normalization baselines', async () => {
  // Captured from the previous CIFuse CLI using these two wrapped lines and ENOSPC.
  const oldKeys = [
    'type-error:linux-test build #-#-31t01:#:#.0978467z src/app.ts(#,#): error ts2322: type a is not assignable to type b.',
    'type-error:windows-test build #-#-31t01:#:#.0978467z src/app.ts(#,#): error ts2322: type a is not assignable to type b.',
    'disk-full:enospc'
  ];
  const oldHashes = [
    'sha256:224a42443c8c12ec1c530e37ebd3e62f0e6a8a3c35ae97007ccc25a1e767215f',
    'sha256:00ad8ba589363da39a865fef9ca763e53c1b200dee7dba4ea9eb258d11fd9f81',
    'sha256:953b2754a015754d504b13bdac48328571cbdd2e1f60cf7888a5156ca660485d'
  ];
  const baselineFor = keys => ({schemaVersion: 1, findings: keys.map(signature => ({signature}))});
  const wrapped = ['linux-test','windows-test'].map(name =>
    name + '\tBuild\t2025-10-31T01:03:44.0978467Z src/app.ts(12,1): error TS2322: Type A is not assignable to type B.');
  const log = [...wrapped, "Cannot find module 'other'"].join('\n');
  const report = scan(log, {baseline: baselineFor(oldKeys)});
  assert.deepEqual([report.summary.new,report.summary.resolved,report.summary.unchanged], [1,1,1]);
  for (const keys of [oldKeys, oldHashes]) {
    const shared = await exportReport(scan(log), baselineFor(keys));
    assert.deepEqual([shared.summary.new,shared.summary.resolved,shared.summary.unchanged], [1,1,1]);
    assert.deepEqual(shared.findings.map(({status,count}) => [status,count]), [['existing',2],['new',1]]);
    assert.doesNotMatch(JSON.stringify(shared), /linux-test|windows-test/);
  }
});
