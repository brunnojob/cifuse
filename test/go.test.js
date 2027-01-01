import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze} from '../src/engine.js';

// Output of `go test ./...` with Go 1.27, with the paths of a GitHub runner.
const fixture = readFileSync(new URL('./fixtures/go-failures.txt', import.meta.url), 'utf8');
const scan = (text, options) => analyze([{name:'build.log', text}], options);
const groups = report => report.errorGroups.map(g => [g.code ?? g.rule, g.count, g.files.map(f => f.path)]);
const evidence = (report, rule) => report.findings.filter(f => f.rule === rule).map(f => f.evidence);

test('Go output is grouped by compiler error, failed test and panic', () => {
  assert.deepEqual(groups(scan(fixture)), [
    ['go-compilation', 4, ['cart/cart.go', 'build.log']],
    ['test-failure', 3, ['price_test.go']],
    ['go-panic', 1, ['queue/queue.go']]
  ]);
});

test('evidence holds the place, the message, the test and the package', () => {
  const report = scan(fixture);
  assert.deepEqual(evidence(report, 'go-compilation'), [
    'cart/cart.go:6:10: undefined: Discount · example.com/demo/cart',
    'cart/cart.go:8:6: declared and not used: unused · example.com/demo/cart',
    'cart/cart.go:9:9: cannot use "sum" (untyped string constant) as int value in return statement · example.com/demo/cart',
    'FAIL\texample.com/demo/app [build failed]'
  ]);
  assert.deepEqual(evidence(report, 'test-failure'), [
    'price_test.go:12: Round(5) = 5, want 10 · --- FAIL: TestRound/up · example.com/demo/price',
    'price_test.go:12: Round(4) = 4, want 10 · --- FAIL: TestRound/down · example.com/demo/price',
    'price_test.go:20: want 0 · --- FAIL: TestZero · example.com/demo/price'
  ]);
  assert.deepEqual(evidence(report, 'go-panic'), [
    'queue/queue.go:5 · panic: runtime error: index out of range [5] with length 0 [recovered, repanicked] · TestAt · example.com/demo/queue'
  ]);
});

test('GitHub CLI log columns do not change the Go groups', () => {
  const wrapped = fixture.split('\n')
    .map(line => `test\tgo\t2026-12-27T10:00:00.0000000Z ${line}`).join('\n');
  assert.deepEqual(groups(scan(wrapped)), groups(scan(fixture)));
});

test('go test -v prints the message before the result', () => {
  const report = scan([
    '=== RUN   TestRound', '=== RUN   TestRound/up', '    price_test.go:12: Round(5) = 5, want 10',
    '=== RUN   TestRound/zero', '    price_test.go:9: rounding 0',
    '--- FAIL: TestRound (0.00s)', '    --- PASS: TestRound/zero (0.00s)', '    --- FAIL: TestRound/up (0.00s)',
    'FAIL', 'FAIL\tdemo/price\t0.004s',
    '=== RUN   TestRound/up', '    round_test.go:7: other package', '--- FAIL: TestRound/up (0.00s)',
    'FAIL', 'FAIL\tdemo/round\t0.004s'
  ].join('\n'));
  assert.deepEqual(evidence(report, 'test-failure'), [
    'price_test.go:12: Round(5) = 5, want 10 · --- FAIL: TestRound/up · demo/price',
    'round_test.go:7: other package · --- FAIL: TestRound/up · demo/round'
  ]);
  assert.equal(report.findings.length, 2);
});

test('go test -v does not turn assertion-like messages into extra failures', () => {
  // Go 1.27.5: two t.Error calls, a passing t.Log and a t.Log before t.SkipNow.
  const log = readFileSync(new URL('./fixtures/go-verbose.txt', import.meta.url), 'utf8');
  const quiet = scan([
    '--- FAIL: TestTotal (0.00s)', '    sample_test.go:4: Expected: 1 Received: 2',
    '--- FAIL: TestCompare (0.00s)', '    sample_test.go:10: assert price == 1',
    'FAIL', 'FAIL\tcart\t0.002s', 'FAIL'
  ].join('\n'));
  const verbose = scan(log);
  assert.equal(verbose.findings.length, 2);
  assert.deepEqual(evidence(verbose, 'test-failure'), evidence(quiet, 'test-failure'));
  const passed = [
    '=== RUN   TestTax', '    sample_test.go:7: Expected: 3 Received: 3', '--- PASS: TestTax (0.00s)',
    '=== RUN   TestSkip', '    sample_test.go:13: assert price == 2', '--- SKIP: TestSkip (0.00s)',
    'PASS', 'ok  \tcart\t0.003s'
  ];
  assert.equal(scan(passed.join('\n')).findings.length, 0);
});

test('a verbose Go result from another job or step cannot hide failure evidence', () => {
  const message = 'one_test.go:4: Expected: 1 Received: 2';
  const rows = ['=== RUN   TestOne', message, '--- PASS: TestOne (0.00s)'];
  const log = prefixes => rows.map((line, i) =>
    prefixes[i] + '\t2026-10-01T10:00:00.0000000Z ' + line).join('\n');
  const a = 'linux\tTest';
  for (const b of ['windows\tTest', 'linux\tRetry']) {
    for (const prefixes of [[a, a, b], [a, b, b]]) {
      assert.deepEqual(evidence(scan(log(prefixes)), 'test-failure'), [message]);
    }
  }
  assert.equal(scan(log([a, a, a])).findings.length, 0);
});

test('a verbose Go message stays visible without the matching result', () => {
  const message = 'one_test.go:4: Expected: 1 Received: 2';
  for (const end of ['', '--- PASS: TestOther (0.00s)', '--- PASS: TestOne',
    '--- PASS: TestOne extra (0.00s)', '=== RUN   TestOther\n--- PASS: TestOne (0.00s)']) {
    const report = scan(['=== RUN   TestOne', '    ' + message, end].join('\n'));
    assert.deepEqual(evidence(report, 'test-failure'), [message]);
  }
});

test('a testify assertion is one finding with its error text', () => {
  const report = scan([
    '--- FAIL: TestTotal (0.00s)', '    cart_test.go:14: ',
    '        \tError Trace:\t/home/runner/work/demo/demo/cart/cart_test.go:14',
    '        \tError:      \tNot equal: ', '        \t            \texpected: 3', '        \t            \tactual  : 4',
    '        \tTest:       \tTestTotal', 'FAIL', 'FAIL\tdemo/cart\t0.004s'
  ].join('\n'));
  assert.deepEqual(report.findings.map(f => [f.rule, f.evidence]), [
    ['test-failure', 'cart_test.go:14: Not equal: · --- FAIL: TestTotal · demo/cart']
  ]);
});

test('an error repeated by the test build of a package is counted, not listed twice', () => {
  const report = scan([
    '# demo/cart', 'cart/cart.go:6:10: undefined: Discount', 'cart/cart.go:21:3: undefined: Discount',
    '# demo/cart [demo/cart.test]', 'cart/cart.go:6:10: undefined: Discount',
    'FAIL\tdemo/cart [build failed]'
  ].join('\n'));
  assert.deepEqual(report.findings.map(f => [f.rule, f.count]), [['go-compilation', 3]]);
});

test('subtests that differ only by a number stay apart', () => {
  const report = scan('--- FAIL: TestAll/1 (0.00s)\n--- FAIL: TestAll/2 (0.00s)\nFAIL\tdemo\t0.1s');
  assert.equal(report.findings.length, 2);
});

test('a specific diagnosis in a panic and a test timeout keep their rules', () => {
  const trace = '\n\ngoroutine 1 [running]:\nmain.main()\n\t/work/main.go:4 +0x1d';
  assert.deepEqual(scan('panic: write /tmp/a: no space left on device' + trace).findings.map(f => f.rule), ['disk-full']);
  assert.deepEqual(scan('panic: test timed out after 30s' + trace).findings.map(f => f.rule), ['timeout']);
});

test('a baseline with the old package line knows the failures of that package', () => {
  const [first] = scan('FAIL\tdemo/price\t0.004s').findings;
  const old = {schemaVersion: 1, findings: [first]};
  const next = scan('--- FAIL: TestZero (0.00s)\n    price_test.go:20: want 0\nFAIL\nFAIL\tdemo/price\t0.009s', {baseline: old});
  assert.deepEqual(next.findings.map(f => f.status), ['existing']);
  assert.equal(next.summary.resolved, 0);
});

test('an error that only moved to another line is not new', () => {
  const log = line => `# demo/cart\ncart/cart.go:${line}:10: undefined: Discount`;
  const report = scan(log(9), {baseline: scan(log(6))});
  assert.deepEqual(report.findings.map(f => f.status), ['existing']);
});

test('passing tests, logged text and prose are not findings', () => {
  assert.equal(scan([
    '=== RUN   TestOne', '    one_test.go:4: checked 3 rows', '--- PASS: TestOne (0.00s)', '--- SKIP: TestTwo (0.00s)',
    'PASS', 'ok  \tdemo/one\t0.004s', '?   \tdemo/app\t[no test files]',
    '# Panics', 'panic: is what Go prints when a program stops', 'see cart.go:12:3: for the place'
  ].join('\n')).findings.length, 0);
});

test('Go findings have Portuguese texts', () => {
  const titles = scan(fixture, {lang: 'pt-BR'}).findings.map(f => f.title);
  assert.ok(titles.includes('Falha de compilação Go'));
  assert.ok(titles.includes('Código Go gerou um panic'));
});

test('Go data races and module checksum mismatches are reported', () => {
  const race = scan([
    'WARNING: DATA RACE',
    'Write at 0x00c000 by goroutine 7:',
    '  main.main()',
    '      /home/runner/work/demo/demo/main.go:10 +0x1',
    '',
    'Previous read by goroutine 6:',
    '  main.worker()',
    '      /home/runner/work/demo/demo/main.go:20 +0x2'
  ].join('\n'));
  assert.deepEqual(groups(race), [['go-data-race', 1, ['main.go']]]);
  assert.equal(evidence(race, 'go-data-race')[0], 'WARNING: DATA RACE · main.go:10');

  const sums = scan('verifying module: checksum mismatch\n\tgo.sum:1: h1:abc');
  assert.deepEqual(groups(sums), [['go-module-checksum', 1, ['build.log']]]);

  assert.equal(scan('The wiki explains how to fix a data race.\nRun go mod verify to check the checksum.').findings.length, 0);
});
