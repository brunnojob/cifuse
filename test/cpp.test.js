import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze, exportReport} from '../src/engine.js';

const scan = (text, options) => analyze([{name: 'build.log', text}], options);
const cpp = report => report.findings.filter(finding => finding.rule === 'cpp-compilation');
const fixture = readFileSync(new URL('./fixtures/cpp-failures.txt', import.meta.url), 'utf8');

test('groups GCC compiler and linker errors with their files', () => {
  const report = scan(fixture);
  assert.deepEqual(cpp(report).map(({evidence, count}) => [evidence, count]), [
    ['/home/runner/work/shop/shop/include/cart.h:4:10 fmt/core.h: No such file or directory', 2],
    ["src/total.cpp:8:12 'price' was not declared in this scope", 1],
    ["main.cpp:(.text+0x9): undefined reference to `discount(int)'", 2],
    ['/usr/bin/ld: cannot find -lpayments: No such file or directory', 1]
  ]);
  const group = report.errorGroups.find(entry => entry.rule === 'cpp-compilation');
  assert.equal(group.count, 6);
  assert.deepEqual(group.files.filter(file => file.kind === 'source').map(file => file.path), [
    '/home/runner/work/shop/shop/include/cart.h',
    '/home/runner/work/shop/shop/src/order.cpp',
    'src/total.cpp',
    'main.cpp'
  ]);
  // The wrapper stays visible as a general failure.
  assert.deepEqual(report.findings.filter(finding => finding.rule !== 'cpp-compilation').map(finding => finding.evidence),
    ['collect2: error: ld returned 1 exit status']);
});

test('reads Clang, Windows paths, GitHub columns and the ##[error] prefix', () => {
  const report = scan([
    "src/a.cc:3:5: error: use of undeclared identifier 'total'",
    "C:\\repo\\src\\b.cpp:9: error: use of undeclared identifier 'total'",
    "build\tmake\t2026-12-27T00:00:00.0000000Z ##[error]./src/c.c:1:2: error: use of undeclared identifier 'total'"
  ].join('\n'));
  assert.equal(report.summary.groups, 1);
  assert.equal(cpp(report)[0].count, 3);
  assert.deepEqual(report.errorGroups[0].files.map(file => file.path), ['src/a.cc', 'C:/repo/src/b.cpp', 'src/c.c']);
});

test('keeps spaces in compiler paths with an explicit root or ./ prefix', () => {
  const report = scan([
    '/tmp/Build Files/a.cpp:1:2: error: #error invalid total',
    '##[error]C:\\Build Files\\b.cpp:4: error: #error invalid total',
    './source files/c.cc:9:5: error: #error invalid total'
  ].join('\n'));
  assert.deepEqual(cpp(report).map(({evidence, count}) => [evidence, count]), [
    ['/tmp/Build Files/a.cpp:1:2 #error invalid total', 3]
  ]);
  assert.deepEqual(report.errorGroups[0].files.map(file => file.path), [
    '/tmp/Build Files/a.cpp', 'C:/Build Files/b.cpp', 'source files/c.cc'
  ]);
  for (const line of [
    'The compiler printed src/a.cpp:1:2: error: invalid total',
    '// Example src/a.cpp:1:2: error: invalid total',
    '/tmp/Build Files/a.cpp:1:2: warning: invalid total',
    '/tmp/Build Files/main.rs:1:2: error: invalid total'
  ]) assert.equal(cpp(scan(line)).length, 0, line);
});

test('reads linker errors from GNU ld, gold, LLD and Apple ld', () => {
  for (const line of [
    '/usr/bin/x86_64-linux-gnu-ld: a.o:a.c:(.text+0x5): undefined reference to `run\'',
    'C:/mingw64/bin/ld.exe: a.o:a.c:(.text+0x5): undefined reference to `run\'',
    "a.cc:12: error: undefined reference to 'run()'",
    'ld.lld: error: undefined symbol: run()',
    'lld-link: error: undefined symbol: run',
    "/usr/bin/ld: b.o: multiple definition of `run'; a.o:a.c:(.text+0x0): first defined here",
    'ld: library not found for -lpayments',
    "ld: library 'payments' not found",
    'Undefined symbols for architecture arm64:\n  "_run", referenced from:\n      _main in main.o\nld: symbol(s) not found for architecture arm64'
  ]) {
    const report = scan(line);
    assert.deepEqual(cpp(report).map(finding => finding.count), [1], line);
    assert.equal(report.summary.groups, 1, line);
  }
  const twice = scan([
    "/usr/bin/ld: b.o: multiple definition of `run'; a.o:a.c:(.text+0x0): first defined here",
    "/usr/bin/ld: c.o: multiple definition of `run'; a.o:a.c:(.text+0x0): first defined here"
  ].join('\n'));
  assert.deepEqual(cpp(twice).map(finding => finding.count), [2]);
});

test('skips warnings, notes, prose and other compilers', () => {
  const report = scan([
    'src/a.cpp:3:5: warning: unused variable [-Wunused-variable]',
    'src/a.cpp:3:5: note: candidate function not viable',
    '/usr/bin/ld: warning: a.o: missing .note.GNU-stack section implies executable stack',
    'The guide explains what undefined reference to main means.',
    '"_run", referenced from:',
    '[100%] Built target shop'
  ].join('\n'));
  assert.equal(report.summary.groups, 0);
  assert.equal(cpp(scan('src/app.py:3: error: Name "x" is not defined\nsrc/a.rs:3:5: error: expected item')).length, 0);
});

test('a more specific rule wins over the compiler wrapper', () => {
  const report = scan('src/a.c:9:1: fatal error: error writing to /tmp/a.s: No space left on device');
  assert.deepEqual(report.findings.map(finding => finding.rule), ['disk-full']);
});

test('baselines ignore moved lines and accept the former generic signature', () => {
  const line = "src/a.c:3:5: error: 'x' undeclared";
  const baseline = {schemaVersion: 1, findings: [{signature: cpp(scan(line))[0].signature}]};
  const moved = scan("src/a.c:40:9: error: 'x' undeclared", {baseline});
  assert.deepEqual([moved.summary.new, moved.summary.resolved], [0, 0]);

  const former = {schemaVersion: 1, findings: [{signature: "generic-error:src/a.c:#:#: error: 'x' undeclared"}]};
  const upgraded = scan(line, {baseline: former});
  assert.deepEqual([upgraded.summary.new, upgraded.summary.resolved], [0, 0]);
});

test('Portuguese wording works and exports leave out the message', async () => {
  const report = scan('src/a.c:3:5: error: TOKEN=sample-secret is undeclared', {lang: 'pt-BR'});
  assert.equal(cpp(report)[0].title, 'Falha de compilação C / C++');
  assert.doesNotMatch(JSON.stringify(report), /sample-secret/);
  assert.doesNotMatch(JSON.stringify(await exportReport(report)), /undeclared/);
});

test('long lines without a match stay fast', () => {
  const started = performance.now();
  scan(['a-'.repeat(8000), 'a:'.repeat(8000), 'a.c'.repeat(5000), '/ld'.repeat(5000)].join('\n'));
  assert.ok(performance.now() - started < 2000);
});
