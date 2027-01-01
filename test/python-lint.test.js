import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze} from '../src/engine.js';
import {toolOf} from '../src/tools.js';

const read = name => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const ruff = read('ruff-failures.txt'), flake8 = read('flake8-failures.txt');
const scan = (text, options) => analyze([{name:'build.log', text}], options);
const groups = report => report.errorGroups.map(g => [g.code ?? g.rule, g.count, g.files.map(f => f.path)]);
const row = 'shop/cart.py:1:8: F401 [*] `os` imported but unused';

test('Ruff errors are grouped by rule with the affected files', () => {
  assert.deepEqual(groups(scan(ruff)), [
    ['invalid-syntax', 2, ['shop/broken.py']],
    ['F401', 4, ['shop/cart.py', 'shop/price.py', 'shop/tests/test cart.py']],
    ['F841', 1, ['shop/cart.py']],
    ['I001', 1, ['shop/price.py']],
    ['F541', 1, ['shop/price.py']],
    ['E722', 1, ['shop/price.py']]
  ]);
});

test('Flake8 errors are grouped by rule, and its statistics are not counted again', () => {
  assert.deepEqual(groups(scan(flake8)), [
    ['E999', 1, ['shop/broken.py']],
    ['F401', 4, ['shop/cart.py', 'shop/price.py', 'shop/tests/test cart.py']],
    ['F403', 1, ['shop/cart.py']],
    ['F841', 1, ['shop/cart.py']],
    ['E741', 1, ['shop/cart.py']],
    ['E711', 1, ['shop/cart.py']],
    ['F405', 1, ['shop/cart.py']],
    ['E501', 1, ['shop/cart.py']],
    ['E302', 1, ['shop/price.py']],
    ['F541', 1, ['shop/price.py']],
    ['E722', 1, ['shop/price.py']]
  ]);
});

test('syntax errors of older Ruff versions are read', () => {
  assert.deepEqual(groups(scan([
    'shop/broken.py:1:12: E999 SyntaxError: Expected a parameter or the end of the parameter list',
    "shop/broken.py:1:13: SyntaxError: Expected ')', found newline"
  ].join('\n'))), [
    ['E999', 1, ['shop/broken.py']],
    ['SyntaxError', 1, ['shop/broken.py']]
  ]);
});

test('evidence names the file, position, rule and message without the fix marker', () => {
  const expected = 'shop/cart.py:1:8 F401: `os` imported but unused';
  assert.equal(scan(row).findings[0].evidence, expected);
  assert.ok(scan(ruff).findings.some(f => f.evidence === expected));
});

test('the full and concise Ruff output give the same signatures', () => {
  const full = 'F401 [*] `os` imported but unused\n --> shop/cart.py:1:8\n  |\n1 | import os\n  |        ^^';
  assert.equal(scan(full).findings[0].signature, scan(row).findings[0].signature);
});

test('GitHub log columns and error prefixes do not change the groups', () => {
  const wrap = text => text.split('\n').map(line => `lint\tRun lint\t2026-12-26T10:00:00.0000000Z ${line}`).join('\n');
  assert.deepEqual(groups(scan(wrap(ruff))), groups(scan(ruff)));
  assert.deepEqual(groups(scan(wrap(flake8))), groups(scan(flake8)));
  assert.deepEqual(groups(scan('##[error]' + row)), groups(scan(row)));
});

test('Windows paths, stub files and plugin codes are read', () => {
  assert.deepEqual(groups(scan([
    'D:\\a\\my shop\\cart.py:3:1: PLR0913 Too many arguments in function definition (6 > 5)',
    '.\\shop\\api.pyi:2:5: ASYNC100 A `with trio.fail_after(...):` context does not contain any `await` statements'
  ].join('\n'))), [
    ['PLR0913', 1, ['D:/a/my shop/cart.py']],
    ['ASYNC100', 1, ['shop/api.pyi']]
  ]);
});

test('successful runs and look-alike lines are not findings', () => {
  assert.equal(scan([
    'All checks passed!',
    'Found 3 errors (3 fixed, 0 remaining).',
    'F401 [*] `os` imported but unused',
    'The rule above has no file.',
    'shop/cart.py:1:8: note: F401 is ignored here',
    'Note: shop/cart.py:1:8: F401 `os` imported but unused',
    'shop/cart.js:1:8: F401 not a Python file',
    'warning: unused variable: `x`',
    ' --> src/main.rs:2:9',
    "4     F401 'os' imported but unused",
    'shop/cart.py:1:0: C0114: Missing module docstring (missing-module-docstring)'
  ].join('\n')).findings.length, 0);
});

test('a lint error that moved is unchanged, and one in another file is new', () => {
  const baseline = scan(row);
  const moved = scan(row.replace(':1:8:', ':20:13:'), {baseline}).summary;
  assert.deepEqual([moved.new, moved.resolved, moved.unchanged], [0, 0, 1]);
  const other = scan(row.replace('cart', 'price'), {baseline}).summary;
  assert.deepEqual([other.new, other.resolved], [1, 1]);
});

test('a baseline that stored an annotated lint error as generic still matches', () => {
  const baseline = {schemaVersion:1, findings:[
    {signature:'generic-error:##[error]shop/cart.py:#:#: f401 [*] `os` imported but unused'}
  ]};
  const {summary} = scan('##[error]' + row, {baseline});
  assert.deepEqual([summary.new, summary.resolved, summary.unchanged], [0, 0, 1]);
});

test('errors in stub files belong to the Python tool filter', () => {
  const report = scan('shop/api.pyi:1:8: F401 [*] `os` imported but unused');
  assert.equal(toolOf(report.findings[0], report.errorGroups[0].files[0]), 'Python');
});

test('mypy errors without a tool prefix report their type codes and source files', () => {
  const report = scan([
    'main.py:3: error: Unsupported operand types for - ("int" and "str")  [operator]',
    'main.py:3: note: See the documentation for more info',
    '##[error]shop/api.pyi:12:9: error: Missing return statement  [return]'
  ].join('\n'));
  assert.deepEqual(report.findings.map(f => f.rule), ['type-error', 'type-error']);
  assert.deepEqual(groups(report), [['operator', 1, ['main.py']], ['return', 1, ['shop/api.pyi']]]);
});

test('ordinary errors, notes and other diagnostic formats are not mypy reports', () => {
  for (const text of [
    'main.py:3: error: failed [operator]',
    'main.py:3: error: failed  [123]',
    'main.py:3: error: failed  [operator] in build',
    'main.py:3: note: failed  [operator]',
    'main.py:3:9: error: failed (reportGeneralTypeIssues)',
    'main.py:3:9: F401 unused import  [operator]',
    'main.c:3: error: failed  [operator]',
    'From main.py:3: error: failed  [operator]'
  ]) assert.ok(!scan(text).findings.some(f => f.rule === 'type-error'), text);
});

test('a baseline that recorded a mypy diagnostic as generic still matches', () => {
  const baseline = {schemaVersion:1, findings:[
    {signature:'generic-error:shop/cart.py:#: error: name "cart" is not defined [name-defined]'}
  ]};
  const {summary} = scan('shop/cart.py:4: error: Name "cart" is not defined  [name-defined]', {baseline});
  assert.deepEqual([summary.new, summary.resolved, summary.unchanged], [0, 0, 1]);
});
