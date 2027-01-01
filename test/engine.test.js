import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {analyze,redact,redactReport,markdown,MAX_BYTES,exportReport,baselineMatches,signature} from '../src/engine.js';
import {enrich} from '../src/context.js';
import {rules} from '../src/rules.js';
const scan=(text,options)=>analyze([{name:'build.log',text}],options);
test('deduplicates timestamps and preserves exact source lines',()=>{const r=scan('2026-01-01T10:00:00Z Error: connect ECONNREFUSED host:5432\n2026-01-01T10:01:00Z Error: connect ECONNREFUSED host:5432');assert.equal(r.findings.length,1);assert.equal(r.findings[0].count,2);assert.deepEqual(r.findings[0].locations.map(l=>l.line),[1,2]);assert.equal(r.findings[0].rule,'network-failure');});
test('baseline classifies new, existing and resolved signatures',()=>{const before=scan('Error: connect ECONNREFUSED host\nENOSPC');const after=scan('Error: connect ECONNREFUSED host\nModuleNotFoundError: absent',{baseline:before});assert.equal(after.summary.new,1);assert.equal(after.summary.resolved,1);assert.equal(after.findings[0].status,'existing');});
test('does not merge different modules',()=>{assert.equal(scan("Cannot find module 'a'\nCannot find module 'b'").summary.groups,2);});
test('redacts common secrets from evidence, context, filenames and signatures',()=>{const token='ghp_'+'a'.repeat(36);const r=analyze([{name:token,text:`TOKEN=secret\nError: ${token} https://user:pass@example.com?token=private\nAuthorization: Bearer sensitive.value`}]);const result=JSON.stringify(r);for(const secret of [token,'secret','user:pass','private','sensitive.value'])assert.ok(!result.includes(secret));});
test('redacts sk- API keys without changing surrounding text or lines',()=>{
  for(const key of ['sk-'+'a'.repeat(32), 'sk-proj-'+'b'.repeat(24), 'sk-ant-api03-'+'c'.repeat(20)]){
    const line='Error: provider rejected '+key+' at step 2';
    const report=scan(line);
    assert.equal(report.findings[0].evidence,'Error: provider rejected [REDACTED] at step 2');
    assert.equal(report.findings[0].locations[0].context[0],'Error: provider rejected [REDACTED] at step 2');
    assert.ok(!JSON.stringify(report).includes(key));
  }
  assert.equal(redact('task-management system and risk-free shell'),'task-management system and risk-free shell');
  assert.equal(redact('key sk-1234567890abcdefghijkl done'),'key [REDACTED] done');
});
test('redacts Slack tokens and webhooks, Google API keys and private keys',()=>{
  const slack='xoxb-'+'1'.repeat(12)+'-'+'a'.repeat(24), google='AIza'+'b'.repeat(35);
  assert.equal(redact(`auth failed for ${slack} at step 2`),'auth failed for [REDACTED] at step 2');
  assert.equal(redact('xoxp-1234567890-abcdefghij'),'[REDACTED]');
  assert.equal(redact(`key=${google}&alt=json`),'key=[REDACTED]&alt=json');
  assert.equal(redact(`Error: API key ${google} is invalid`),'Error: API key [REDACTED] is invalid');
  assert.equal(redact('POST https://hooks.slack.com/services/T0000/B0000/abcdEFGH1234 failed'),'POST https://hooks.slack.com/services/[REDACTED] failed');
  assert.equal(redact('{"private_key": "-----BEGIN PRIVATE KEY-----\\nMIIEvQ\\n-----END PRIVATE KEY-----\\n", "client_id": "1"}'),'{"private_key": "[REDACTED]\\n", "client_id": "1"}');
  assert.equal(redact('-----BEGIN RSA PRIVATE KEY----- MIIEvQ'),'[REDACTED]');
  assert.equal(redact('aws_secret_access_key=wJalrXUtnFEMI aws_session_token=FwoGZXIvYXdz'),'aws_secret_access_key=[REDACTED] aws_session_token=[REDACTED]');
  const report=scan(`Error: Slack ${slack} rejected`);
  assert.equal(report.findings[0].evidence,'Error: Slack [REDACTED] rejected');
  assert.ok(!JSON.stringify(report).includes(slack));
  for(const line of ['at AIzaHelper.run (src/xoxb-client.js:12:3)','Error: xoxb- prefix expected','see https://hooks.slack.com/ for setup','-----BEGIN PUBLIC KEY-----'])assert.equal(redact(line),line);
});
test('retains only ten occurrence locations with full count',()=>{const r=scan(Array(30).fill('ENOSPC').join('\n'));assert.equal(r.findings[0].count,30);assert.equal(r.findings[0].locations.length,10);});
test('supports Portuguese report and hints',()=>{const r=scan('ENOSPC',{lang:'pt-BR'});assert.equal(r.findings[0].title,'Armazenamento do runner esgotado');assert.match(markdown(r),/relatório de falhas/);});
test('rejects malformed and oversized input',()=>{assert.throws(()=>analyze([{name:'a',text:'x'.repeat(MAX_BYTES+1)}]),RangeError);assert.throws(()=>analyze([{name:'a'}]),TypeError);assert.throws(()=>analyze(Array.from({length:101},()=>({name:'a',text:''}))),RangeError);assert.throws(()=>scan('ENOSPC',{baseline:{schemaVersion:1,findings:[{}]}}),TypeError);});
test('empty or normal logs are not failures',()=>{assert.equal(scan('All tests passed\n0 errors').summary.groups,0);assert.equal(analyze([]).summary.groups,0);});
test('strips ANSI control sequences',()=>{assert.equal(redact('\u001b[31mError:\u001b[0m bad'),'Error: bad');});
test('terminal codes do not change what a log reports', () => {
  const log = [
    'src/a.ts(3,5): error TS2322: Type A',
    'error[E0308]: mismatched types',
    ' --> src/main.rs:4:18',
    "Error: Cannot find module 'left-pad'",
    "ModuleNotFoundError: No module named 'requests'",
    '/work/src/cart.js',
    "  3:5  error  'x' is not defined  no-undef",
    'TOKEN=private rejected'
  ];
  const plain = scan(log.join('\n'));
  assert.deepEqual(plain.findings.map(f => f.rule), ['type-error', 'type-error', 'missing-module', 'missing-module', 'lint-error']);
  const link = end => line => line.replace(/[\w/]+\.(?:ts|rs|js)/, file => `\x1b]8;id=1;file:///work/${file}${end}${file}\x1b]8;;${end}`);
  const kinds = {
    colours: line => line.replace(/\S+/g, word => `\x1b[1;31m${word}\x1b[0m`),
    'colours with colons': line => `\x1b[38:5:196m${line}\x1b[m`,
    'tput sgr0': line => line.replace(/\S+/g, word => `\x1b[31m${word}\x1b(B\x1b[m`),
    'links ended by ST': link('\x1b\\'),
    'links ended by BEL': link('\x07'),
    'window titles': line => `\x1b]0;npm test\x07${line}`,
    'line erasing': line => `\x1b[2K\x1b[1G${line}`,
    'cursor saving': line => `\x1b7${line}\x1b8`,
    'device strings': line => `\x1bP$q m\x1b\\${line}`
  };
  for (const [name, wrap] of Object.entries(kinds)) {
    const report = scan(log.map(wrap).join('\n'));
    assert.deepEqual(report.findings, plain.findings, name);
    assert.deepEqual(report.errorGroups, plain.errorGroups, name);
    const fromGitHub = scan(ghLog('test', 'Run', ...log.map(wrap)));
    assert.deepEqual(fromGitHub.findings.map(f => f.signature), plain.findings.map(f => f.signature), name);
    assert.deepEqual(fromGitHub.errorGroups, plain.errorGroups, name);
  }
});
test('a terminal code without an end does not hide the text behind it', () => {
  assert.equal(redact('\x1b]8;;Error: bad'), ']8;;Error: bad');
  assert.equal(redact('\x1b]0;a\nError: bad\x07'), ']0;a\nError: bad\x07');
  assert.equal(scan('\x1b]0;title Error: ENOSPC').findings[0].rule, 'disk-full');
  assert.equal(redact('\x1bTOKEN=private \x1bPASSWORD=private'), 'TOKEN=[REDACTED] PASSWORD=[REDACTED]');
  assert.equal(redact('a [31m] b ]8;; (B'), 'a [31m] b ]8;; (B');
});
test('a baseline that kept terminal codes still matches', () => {
  const log = "Error: Cannot find \x1b(Bmodule 'left-pad'\n2026-01-01T10:00:00.1234567Z 2026-01-01 10:00:00 \x1b(BENOSPC\x1b(B";
  const baseline = {schemaVersion: 1, findings: [
    {signature: "generic-error:error: cannot find \x1b(bmodule 'left-pad'"}, {signature: 'disk-full:\x1b(benospc\x1b(b'}
  ]};
  const {summary} = scan(log, {baseline});
  assert.deepEqual([summary.new, summary.resolved], [0, 0]);
});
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
    [['source', 'src/lib.rs']], [['source', 'tests/app.test.ts']]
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

test('runner and platform failures get infrastructure hints',()=>{
  for(const line of ['Error: The operation was canceled','Lost communication with the server']){
    const finding=scan(line).findings[0];
    assert.equal(finding.rule,'runner-failure',line);
    assert.match(finding.title,/infrastructure/i);
    assert.match(finding.hint,/runner|platform/i);
  }
  assert.equal(scan('API rate limit exceeded').findings[0].rule,'api-rate-limit');
  const storage=scan('No space left on device').findings[0];
  assert.equal(storage.rule,'disk-full');
  assert.match(storage.title,/runner/i);
  assert.match(storage.hint,/runner/i);
});
const samples={
  'dependency-conflict':'npm ERR! ERESOLVE unable to resolve dependency tree',
  'lockfile-drift':'ERR_PNPM_OUTDATED_LOCKFILE',
  'missing-module':"Cannot find module 'foo'",
  'type-error':'src/a.ts(1,2): error TS2322: broken',
  'maven-compilation':'[ERROR] COMPILATION ERROR :',
  'jvm-build':'BUILD FAILED in 12s',
  'kotlin-compilation':'e: file:///workspace/app/Main.kt:12:5 Unresolved reference: foo',
  'cpp-compilation':"src/a.c:3:5: error: 'x' undeclared",
  'swift-compilation':'Sources/App/main.swift:12:5: error: cannot find \'userName\' in scope',
  'test-failure':'AssertionError: expected true',
  'test-error':"= short test summary info =\nFAILED tests/test_cart.py::test_total - KeyError: 'total'",
  'permission-denied':'EACCES: access denied',
  'network-failure':'ENOTFOUND registry.example',
  'disk-full':'No space left on device',
  'memory-limit':'JavaScript heap out of memory',
  'command-missing':'tool: command not found',
  'runner-stopped':'##[error]The operation was canceled.',
  'api-rate-limit':'HttpError: API rate limit exceeded for installation ID 123.',
  'timeout':'TimeoutError: wait failed',
  'runner-failure':'Lost communication with the server',
  'go-compilation':'# demo/cart\ncart/cart.go:3:9: undefined: total',
  'go-panic':'panic: boom\n\ngoroutine 1 [running]:\nmain.main()\n\t/work/main.go:4 +0x1d',
  'go-data-race':'WARNING: DATA RACE\nWrite at 0x00c000 by goroutine 7:\n  main.main()\n      /work/main.go:10 +0x1',
  'go-module-checksum':'verifying module: checksum mismatch',
  'python-syntax-error':'  File "app/rules.py", line 7\n    def check(:\nSyntaxError: invalid syntax',
  'rust-panic':"thread 'main' panicked at src/main.rs:2:5:",
  'lint-error':'/work/shop/src/cart.js\n  1:7  error  Unexpected var  no-var',
  'docker-build':'#1 [builder 2/2] RUN false\n#1 ERROR: process false failed: exit code: 1',
  'generic-error':'fatal: unknown problem'
};
samples['phpunit-failure']='There was 1 failure:\n1) CartTest::testTotal\nFailed asserting that 1 is 2.\ntests/CartTest.php:4';
samples['dotnet-compilation']="src/Cart.cs(10,17): error CS0103: The name 'price' does not exist in the current context [/work/shop/Shop.csproj]";
samples['js-test-failure']='FAIL  src/cart.test.ts > cart > adds items\nAssertionError: expected 3 to be 2\n \u276f src/cart.test.ts:12:19';
samples['terraform-error']='│ Error: Invalid expression\n│\n│   on main.tf line 8:';
samples['bundler-error']='✘ [ERROR] Unexpected ";"\n\n    src/cart.js:3:12:';
samples['phpstan-analysis']=' ------ -----\n Line src/Cart.php\n ------ -----\n 12 Undefined method.\n ------ -----';
samples['elixir-compile-error']='** (CompileError) lib/shop/cart.ex:12: undefined function discount/1';
samples['zig-compilation']="src/main.zig:5:23: error: expected type 'u8', found 'bool'";
samples['nim-compilation']="src/cart.nim(12, 10) Error: undeclared identifier: 'discount'";
samples['dart-compilation']="  error • Undefined name 'total' • lib/cart.dart:24:10 • undefined_identifier";
samples['workflow-error']="The workflow is not valid. .github/workflows/ci.yml (Line: 5, Col: 22): Unexpected value 'soon'";
samples['ansible-failure']='TASK [Restart nginx] ***\nfatal: [web1]: FAILED! => {"changed": false, "msg": "unable to restart"}';
samples['e2e-failure']='1) [chromium] › tests/cart.spec.ts:7:5 › checkout ───\nTimeoutError: waiting\n1 failed';
samples['helm-kubernetes-validation']='Error: template: shop/templates/deployment.yaml:4:6: nil pointer evaluating interface {}.name';
samples["formatting-mismatch"]="[warn] Code style issues found in 2 files. Forgot to run Prettier?";
samples["lint-config-error"]="Error: No configuration provided for /work/shop/src/app.css";
samples['nix-error']="error: builder for '/nix/store/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-app.drv' failed with exit code 1;";
samples['database-migration']='ERROR:  relation "users" does not exist';
samples['bazel-failure']='Target //app:cart failed to build';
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

const gitlab = text => text.split('\n').map((line, i) =>
  `2026-12-27T10:00:${String(i % 60).padStart(2, '0')}.123456Z ${i % 2 ? '01E' : '00O'} ${line}`).join('\n');

test('GitLab job log timestamps do not change the report', () => {
  for (const name of ['cargo', 'go', 'lint', 'pytest']) {
    const plain = readFileSync(new URL(`./fixtures/${name}-failures.txt`, import.meta.url), 'utf8');
    assert.deepEqual(scan(gitlab(plain)), scan(plain), name);
  }
});

test('only a complete GitLab line header is removed', () => {
  const evidence = text => scan(text).findings.map(f => f.evidence);
  assert.deepEqual(evidence('2026-12-27T10:00:00.123456Z 0fE+Error: bad'), ['Error: bad']);
  assert.deepEqual(evidence('2026-12-27T10:00:00.123456Z 01X Error: bad'), ['01X Error: bad']);
  assert.deepEqual(evidence('01O Error: bad'), ['01O Error: bad']);
});

test('a baseline that kept the GitLab stream still matches', async () => {
  const line = '2026-12-27T10:00:00.123456Z 01O Error: bad', old = 'generic-error:01o error: bad';
  const hash = 'sha256:' + createHash('sha256').update(old).digest('hex');
  for (const signature of [old, hash]) {
    const baseline = {schemaVersion: 1, findings: [{signature}]};
    const {summary} = await exportReport(scan(line, {baseline}), baseline);
    assert.deepEqual([summary.new, summary.resolved, summary.unchanged], [0, 0, 1]);
  }
});

test('redactReport masks addresses and keeps look-alikes, signatures and positions',()=>{
  const mask=text=>redactReport({evidence:text}).evidence;
  for(const text of ['jane.doe+ci@mail.example.com','<jane@example.com>','mailto:jane@example.co.uk.','joão@exemplo.com.br','é@exemplo.com','jane@exämple.com','jane@xn--exmple-cua.com',"o'brien@example.com",'jane%40example.com','jane@2x.example.com','jane@empresa.com.py','ASIA'+'A1'.repeat(8)])
    assert.match(mask(text),/^(?:<|mailto:)?\[REDACTED\][>.]?$/,text);
  for(const text of ['git@github.com:owner/repo.git','actions/checkout@v4.2.2','lodash@4.17.21','pkg@1.2.0-rc.next','icon@2x.png','logo@large.png','getty@tty1.service','@types/node','user@localhost','Region.AsiaPacificSingapore','asiapacificsoutheast'])
    assert.equal(mask(text),text);
  assert.equal(mask('jane@example.com_2024.log'),'[REDACTED]_2024.log');
  assert.equal(mask("to='jane@example.com1'"),"to='[REDACTED]1'");
  assert.equal(mask('jane@example.com.png'),'[REDACTED]');
  assert.equal(mask("b'_jane@example.com'"),"b'[REDACTED]'");
  // An excerpt that ends inside an address.
  for(const part of ['jane@','jane@examp','jane@example.','jane@mail.example.c'])
    assert.equal(mask(part.padStart(1200)),'[REDACTED]'.padStart(1200-part.length+10),part);
  const source={signature:'a@b.com',locations:[{file:'jane@example.com.log',line:7,context:['by jane@example.com',null]}],count:2};
  assert.deepEqual(redactReport(source),{signature:'a@b.com',locations:[{file:'[REDACTED]',line:7,context:['by [REDACTED]',null]}],count:2});
  assert.equal(source.locations[0].line,7);
  assert.equal(source.locations[0].context[0],'by jane@example.com');
  const started=performance.now();
  mask('a'.repeat(200000)+'@'+'b.'.repeat(100000));mask('a@'.repeat(100000));mask("a'".repeat(100000));mask(('checkout@'+'a'.repeat(40)+' ').padEnd(1200,'x '));mask(('a@'+'a'.repeat(1100)).padEnd(1200));mask(('a@'+'b.'.repeat(599)).slice(0,1200));
  assert.ok(performance.now()-started<2000);
});
test('a redacted report leaves out masked test names and still works as a baseline',async()=>{
  const log='FAILED users/admin@host.py::test_a\nFAILED tests/test_b.py::test_b';
  const shared=redactReport(await exportReport(scan(log)));
  assert.deepEqual(shared.testObservations.map(o=>o.name),['tests/test_b.py::test_b']);
  const next=scan(log.replace('FAILED tests','PASSED tests'),{baseline:shared});
  assert.deepEqual(next.testChanges.map(c=>[c.name,c.previous,c.current]),[['tests/test_b.py::test_b','failed','passed']]);
});
test('an address cut off in a source snippet is masked',()=>{
  const start='token=abcdefghijklmnopqrstuvwxyz ', email='jane.doe@example.com';
  const line=start+'x'.repeat(1200-'token=[REDACTED] '.length-15)+' '+email;
  const report=enrich(scan('src/a.ts(1,1): error TS2322: Type string is not assignable to type number.'),{'src/a.ts':line});
  const [snippet]=redactReport(report).findings[0].codeLocations[0].snippet;
  assert.match(snippet.text,/x \[REDACTED\]$/);
  assert.doesNotMatch(snippet.text,/jane|abcdef/);
});

test('extracts TS error codes and location information from standard tsc diagnostic lines in a single log', () => {
  const log = [
    'src/a.ts(10,5): error TS2322: Type "string" is not assignable to type "number".',
    'src/a.ts(15,3): error TS2322: Type "boolean" is not assignable to type "number".',
    'src/b.ts(20,1): error TS2307: Cannot find module "./missing".',
    'src/c.ts(5,8): error TS2339: Property "foo" does not exist on type "Bar".',
    'src/c.ts(8,2): error TS2339: Property "bar" does not exist on type "Bar".',
    'src/c.ts(12,4): error TS2339: Property "baz" does not exist on type "Bar".'
  ].join('\n');

  const report = scan(log);
  assert.equal(report.summary.groups, 6);
  const ts2339 = report.errorGroups.find(g => g.code === 'TS2339');
  assert.equal(ts2339.count, 3);
  assert.equal(ts2339.files[0].path, 'src/c.ts');

  const md = markdown(report);
  const headings = md.match(/^## TS\d+ · /gm);
  assert.deepEqual(headings, [
    '## TS2339 · ',
    '## TS2322 · ',
    '## TS2307 · '
  ]);
});

test('groups TS error codes across multiple tsc logs ordered by frequency count descending', () => {
  const report = analyze([
    {
      name: 'tsc-build-1.log',
      text: [
        'src/components/Header.tsx(12,7): error TS2322: Type "null" is not assignable to type "string".',
        'src/components/Footer.tsx(8,3): error TS2307: Cannot find module "./styles".'
      ].join('\n')
    },
    {
      name: 'tsc-build-2.log',
      text: [
        'src/utils/format.ts(45,12): error TS2322: Type "undefined" is not assignable to type "string".',
        'src/utils/format.ts(50,2): error TS2322: Type "number" is not assignable to type "string".'
      ].join('\n')
    }
  ]);

  assert.equal(report.summary.files, 2);
  assert.deepEqual(report.errorGroups.map(g => [g.code, g.count]), [
    ['TS2322', 3],
    ['TS2307', 1]
  ]);
  const ts2322Group = report.errorGroups.find(g => g.code === 'TS2322');
  assert.equal(ts2322Group.files.length, 2);
  assert.deepEqual(
    ts2322Group.files.map(f => f.path),
    ['src/components/Header.tsx', 'src/utils/format.ts']
  );
  const md = markdown(report);
  assert.match(md, /## TS2322 · [\s\S]*## TS2307 · /);
});

test('only real TypeScript diagnostic groups are ranked in their existing slots', () => {
  const log = [
    'See TS9999 in the release notes',
    'a.ts(1,1): error TS2322: incompatible',
    'ENOSPC',
    'b.ts(2,1): error TS2339: missing property',
    'c.ts(3,1): error TS2339: another property'
  ].join('\n');
  assert.deepEqual(scan(log).errorGroups.map(group => group.code), ['TS2339', 'ENOSPC', 'TS2322']);
});

test('an exported report tells which finding each baseline signature matched', async () => {
  const before = await exportReport(scan('ENOSPC\nError: connect ECONNREFUSED service'));
  const next = await exportReport(scan('ENOSPC\nnpm error code ERESOLVE'), before);
  const kept = before.findings.find(finding => finding.rule === 'disk-full').signature;
  assert.deepEqual([...baselineMatches(next)], [[kept, kept]]);
  // A signature from before hashing points to the same finding.
  const flat = {schemaVersion: 1, findings: [{signature: signature('disk-full', 'ENOSPC')}]};
  assert.deepEqual([...baselineMatches(await exportReport(scan('ENOSPC'), flat)).values()], [kept]);
  assert.equal(baselineMatches(await exportReport(scan('ENOSPC'))).size, 0);
  assert.ok(!('matches' in next));
});
