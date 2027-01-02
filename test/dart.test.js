import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze} from '../src/engine.js';

const fixture = readFileSync(new URL('./fixtures/dart-failures.txt', import.meta.url), 'utf8');
const scan = (text, options) => analyze([{name: 'flutter.log', text}], options);
const groups = report => report.errorGroups.map(g => [g.code ?? g.rule, g.count, g.files.map(f => f.path)]);

test('groups Dart analyzer errors by code, compiler errors, and Flutter test failures by file', () => {
  const report = scan(fixture);
  assert.deepEqual(groups(report), [
    ['uri_does_not_exist', 1, ['lib/main.dart']],
    ['argument_type_not_assignable', 2, ['lib/cart.dart', 'lib/price.dart']],
    ['undefined_identifier', 1, ['lib/cart.dart']],
    ['dart-compilation', 1, ['lib/widget.dart']],
    ['test-failure', 2, ['test/cart_test.dart', 'test/order_test.dart']]
  ]);
  const evidence = report.findings.map(f => f.evidence);
  assert.equal(
    evidence[0],
    "lib/main.dart:3:8 uri_does_not_exist: Target of URI doesn't exist: 'package:shop/missing.dart'"
  );
  assert.ok(evidence.includes("lib/widget.dart:40:5 Expected ';' after this."));
  assert.ok(evidence.includes('test/cart_test.dart:14:5 Cart calculates subtotal: Expected: <20>, Actual: <15>'));
  assert.ok(evidence.includes('test/order_test.dart:31:5 Order rejects empty cart: Bad state: No element'));
});

test('reads FAILED: test blocks and single-file flutter test failures with stack frames', () => {
  const log = [
    'FAILED: test/checkout_test.dart: Checkout applies coupon',
    '  Expected: <90>',
    '    Actual: <100>',
    '  test/checkout_test.dart:28:7',
    '',
    '00:01 +0 -1: Cart formats currency [E]',
    '  The following TestFailure was thrown running a test:',
    '  Expected: \'$10.00\'',
    '    Actual: \'10.00\'',
    '  #0      main.<anonymous closure> (file:///work/app/test/cart_test.dart:19:5)'
  ].join('\n');
  const report = scan(log);
  assert.deepEqual(groups(report), [
    ['test-failure', 2, ['test/checkout_test.dart', '/work/app/test/cart_test.dart']]
  ]);
  assert.equal(
    report.findings[0].evidence,
    'test/checkout_test.dart:28:7 Checkout applies coupon: Expected: <90>, Actual: <100>'
  );
  assert.equal(
    report.findings[1].evidence,
    "/work/app/test/cart_test.dart:19:5 Cart formats currency: Expected: '$10.00', Actual: '10.00'"
  );
});

test('handles test load failures without double-counting embedded Dart compiler errors', () => {
  const withCompile = [
    '00:00 +0 -1: loading test/broken_test.dart [E]',
    '  Failed to load "test/broken_test.dart":',
    "  test/broken_test.dart:5:10: Error: Expected ';' after this."
  ].join('\n');
  const compileReport = scan(withCompile);
  assert.deepEqual(groups(compileReport), [['dart-compilation', 1, ['test/broken_test.dart']]]);

  const loadOnly = [
    '00:00 +0 -1: loading test/missing_test.dart [E]',
    '  Failed to load "test/missing_test.dart":',
    '  Could not open file'
  ].join('\n');
  const loadReport = scan(loadOnly);
  assert.deepEqual(groups(loadReport), [['test-failure', 1, ['test/missing_test.dart']]]);
  assert.equal(loadReport.findings[0].evidence, 'test/missing_test.dart Failed to load test/missing_test.dart: Could not open file');
});

test('Windows paths, GitHub CLI log columns and workflow annotations preserve groups', () => {
  const wrap = text => text.split('\n')
    .map(line => `flutter\tTest\t2027-01-01T10:00:00.0000000Z ${line}`)
    .join('\n');
  assert.deepEqual(groups(scan(wrap(fixture))), groups(scan(fixture)));

  const win = [
    "  error - Undefined name 'x' - D:\\a\\my app\\lib\\cart.dart:8:3 - undefined_identifier",
    "##[error]D:\\a\\my app\\lib\\main.dart:12:4: Error: Expected ';' after this."
  ].join('\n');
  assert.deepEqual(groups(scan(win)), [
    ['undefined_identifier', 1, ['D:/a/my app/lib/cart.dart']],
    ['dart-compilation', 1, ['D:/a/my app/lib/main.dart']]
  ]);
});

test('does not join Dart test headers and frames across separate Actions steps', () => {
  const stamp = '2027-01-01T10:00:00.0000000Z ';
  const split = [
    `test\tStep A\t${stamp}FAILED: Cart calculates total`,
    `test\tStep B\t${stamp}  test/cart_test.dart 14:5  main.<fn>`
  ].join('\n');
  assert.equal(scan(split).findings.length, 0);
});

test('moved lines stay unchanged in baselines and older generic compile baselines match', () => {
  const analyzeLine = "  error • Undefined name 'total' • lib/cart.dart:24:10 • undefined_identifier";
  const movedAnalyze = analyzeLine.replace(':24:10', ':99:4');
  const baseline = scan(analyzeLine);
  const next = scan(movedAnalyze, {baseline}).summary;
  assert.deepEqual([next.new, next.resolved, next.unchanged], [0, 0, 1]);

  const otherFile = analyzeLine.replace('lib/cart.dart', 'lib/order.dart');
  const changed = scan(otherFile, {baseline}).summary;
  assert.deepEqual([changed.new, changed.resolved], [1, 1]);

  const testLog = line => `00:02 +1 -1: test/cart_test.dart: Cart totals [E]\n  Expected: <2>\n    Actual: <1>\n  test/cart_test.dart ${line}:5  main.<fn>`;
  const testNext = scan(testLog(88), {baseline: scan(testLog(14))}).summary;
  assert.deepEqual([testNext.new, testNext.resolved, testNext.unchanged], [0, 0, 1]);

  const compileErr = "lib/widget.dart:40:5: Error: Expected ';' after this.";
  const oldBaseline = {
    schemaVersion: 1,
    findings: [{signature: "generic-error:lib/widget.dart:#:#: error: expected ';' after this."}]
  };
  const migrated = scan(compileErr, {baseline: oldBaseline}).summary;
  assert.deepEqual([migrated.new, migrated.resolved, migrated.unchanged], [0, 0, 1]);
});

test('provides localized Portuguese title and hint for Dart compilation and analysis errors', () => {
  const report = scan("  error • Undefined name 'total' • lib/cart.dart:24:10 • undefined_identifier", {lang: 'pt-BR'});
  assert.equal(report.findings[0].title, 'Falha de compilação ou análise Dart / Flutter');
  assert.match(report.findings[0].hint, /dart analyze/);
});

test('clean runs, warnings, info diagnostics and non-Dart FAILED lines produce no Dart findings', () => {
  const benign = [
    'Analyzing shop_app...',
    'No issues found! (ran in 1.2s)',
    "warning • Unused import: 'dart:math' • lib/cart.dart:1:8 • unused_import",
    '   info • Prefer const with constant constructors • lib/widget.dart:40:12 • prefer_const_constructors',
    '00:01 +5: All tests passed!',
    'FAILED: Build did NOT complete successfully',
    'FAILED: obj/src/main.o',
    'lib/cart.dart:4:1: Context: Found this candidate, but the arguments don\'t match.'
  ].join('\n');
  // The Bazel summary is a supported failure, but neither it nor the Ninja
  // FAILED line is a Dart diagnostic.
  assert.deepEqual(scan(benign).findings.map(f => f.rule), ['bazel-failure']);
});

test('long non-matching Dart-like lines stay fast', () => {
  const longLines = [
    'error - ' + 'a - '.repeat(3500) + 'lib/cart.dart:1:1 - BAD',
    '00:01 +0 -1: ' + 'x '.repeat(7500) + '[E]',
    'FAILED: ' + 'word '.repeat(3000)
  ].join('\n');
  const started = performance.now();
  assert.equal(scan(longLines).findings.length, 0);
  assert.ok(performance.now() - started < 1000);
});
