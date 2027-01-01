import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze, signature} from '../src/engine.js';

const scan = (text, options) => analyze([{name: 'bazel.log', text}], options);
const bazel = report => report.findings.filter(f => f.rule === 'bazel-failure');
const fixture = readFileSync(new URL('./fixtures/bazel-failures.txt', import.meta.url), 'utf8');

test('Bazel build and test failures retain targets while keeping source compiler diagnostics', () => {
  const report = scan(fixture);
  const findings = bazel(report);
  assert.deepEqual(findings.map(f => f.locations[0].line), [2, 6, 7]);
  assert.deepEqual(findings.map(f => f.count), [1, 1, 1]);
  assert.match(findings[0].evidence, /\/\/app:binary/);
  assert.match(findings[1].evidence, /\/\/app:cart_test/);
  assert.match(findings[2].evidence, /\/\/app:price_test/);
  const source = report.errorGroups.find(g => g.rule === 'bazel-failure').files;
  assert.deepEqual(source.map(f => f.path), ['/work/sample/app/BUILD.bazel', 'bazel.log']);
  const compile = report.findings.filter(f => f.rule === 'cpp-compilation');
  assert.equal(compile.length, 1);
  assert.match(compile[0].evidence, /app\/main.cc:19:5/);
  assert.equal(report.summary.groups, 4);
});

test('Bazel summary-only, analysis and package diagnostics retain evidence without inventing a file', () => {
  const summary = scan('FAILED: Build did NOT complete successfully');
  assert.equal(bazel(summary).length, 1);
  assert.match(bazel(summary)[0].evidence, /Build did NOT complete successfully/);
  const errors = scan([
    "ERROR: Analysis of target '//:cart' failed; build aborted: Analysis failed",
    "ERROR: error loading package 'shop': Every .bzl file must have a corresponding package",
    'FAILED: Build did NOT complete successfully',
  ].join('\n'));
  assert.equal(bazel(errors).length, 2);
  assert.deepEqual(errors.errorGroups.find(g => g.rule === 'bazel-failure').files.map(f => f.path), ['bazel.log']);
});

test('Bazel target summaries are scoped to their GitHub job and step', () => {
  const row = (job, msg) => `${job}\tBuild\t2027-01-01T10:00:00.0000000Z ${msg}`;
  const report = scan([
    row('build', "ERROR: Analysis of target '//app:cart' failed; build aborted"),
    row('test', 'Target //app:cart failed to build'),
    row('build', 'Target //app:cart failed to build'),
    row('test', 'FAILED: Build did NOT complete successfully'),
    row('build', 'FAILED: Build did NOT complete successfully'),
    row('test', '//app:cart_test FAILED in 1.2s'),
  ].join('\n'));
  assert.deepEqual(bazel(report).map(f => f.locations[0].line), [1, 2, 6]);
});

test('Bazel parser does not claim unrelated ERROR, passed tests, or quoted documentation', () => {
  const report = scan([
    'ERROR: disk unavailable',
    'WARNING: //app:price_test FAILED in 0.3s',
    '//app:cart_test PASSED in 0.4s',
    'The guide shows "FAILED: Build did NOT complete successfully"',
    'ERROR: failed to connect to https://example.test/foo:bar',
    'ERROR: /work/sample/preBUILD:17:3: unrelated position',
  ].join('\n'));
  assert.equal(bazel(report).length, 0);
  assert.ok(report.findings.some(f => f.rule === 'generic-error'));
});

test('Bazel translated messages and baseline compatibility for former generic error', () => {
  const line = "ERROR: Analysis of target '//cart:check' failed; build aborted";
  const previous = scan(line);
  const legacy = {schemaVersion: 1, findings: [{signature: signature('generic-error', line)}]};
  const report = scan(line, {lang: 'pt-BR', baseline: legacy});
  const finding = bazel(report)[0];
  assert.equal(finding.title, 'Falha de build ou teste Bazel');
  assert.match(finding.hint, /alvo/);
  assert.equal(report.summary.new, 0);
  assert.equal(previous.findings.length, 1);
});

test('Bazel build definitions on Windows and relative paths stay visible', () => {
  const report = scan([
    String.raw`ERROR: C:\work\cart\BUILD:2:3: name 'missing' is not defined`,
    'ERROR: BUILD.bazel:3:1: syntax error at empty expression',
    'ERROR: tools/rules.bzl:17:4: name missing is not defined',
  ].join('\n'));
  assert.equal(bazel(report).length, 3);
  assert.deepEqual(report.errorGroups.find(g => g.rule === 'bazel-failure').files.map(f => f.path),
    ['C:/work/cart/BUILD', 'BUILD.bazel', 'tools/rules.bzl']);
});

test('Bazel summary deduplication is bounded and stops at a new invocation', () => {
  const failure = "ERROR: Analysis of target '//cart:test' failed; build aborted";
  const report = scan([
    failure,
    ...Array.from({length: 201}, () => 'INFO: working'),
    'FAILED: Build did NOT complete successfully',
    failure,
    'INFO: Invocation ID: invented-id',
    'Target //cart:test failed to build',
  ].join('\n'));
  assert.deepEqual(bazel(report).map(f => f.count), [2, 1, 1]);
});

test('Bazel diagnostics do not take precedence over a specific existing failure', () => {
  const report = scan("ERROR: /work/cart/BUILD:7:1: ENOSPC: no space left on device while building target '//cart:test'");
  assert.equal(bazel(report).length, 0);
  assert.equal(report.findings[0].rule, 'disk-full');
});
