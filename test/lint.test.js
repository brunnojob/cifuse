import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze} from '../src/engine.js';

const fixture = readFileSync(new URL('./fixtures/lint-failures.txt', import.meta.url), 'utf8');
const scan = (text, options) => analyze([{name:'build.log', text}], options);
const groups = report => report.errorGroups.map(g => [g.code ?? g.rule, g.count, g.files.map(f => f.path)]);
const row = "  1:7   error  'total' is defined but never used  no-unused-vars";

test('ESLint and Biome errors are grouped by rule with the affected files', () => {
  assert.deepEqual(groups(scan(fixture)), [
    ['no-unused-vars', 3, ['/work/shop/src/cart.js', '/work/shop/src/price.js']],
    ['eqeqeq', 2, ['/work/shop/src/cart.js', '/work/shop/src/price.js']],
    ['no-undef', 1, ['/work/shop/src/cart.js']],
    ['lint-error', 1, ['/work/shop/src/shop.js']],
    ['lint/style/noNonNullAssertion', 3, ['src/list.ts', 'src/load.ts']],
    ['lint/suspicious/noDebugger', 1, ['src/load.ts']]
  ]);
});

test('GitHub log columns and error prefixes do not change the lint groups', () => {
  const wrapped = fixture.split('\n')
    .map(line => /^ +\d+:\d+ +error/.test(line) ? '##[error]' + line : line)
    .map(line => `lint\tRun lint\t2026-12-26T10:00:00.0000000Z ${line}`).join('\n');
  assert.deepEqual(groups(scan(wrapped)), groups(scan(fixture)));
});

test('evidence names the file, position, rule and message', () => {
  const evidence = scan(fixture).findings.map(f => f.evidence);
  assert.equal(evidence[0], "/work/shop/src/cart.js:1:7 no-unused-vars: 'taxRate' is assigned a value but never used");
  assert.ok(evidence.includes('/work/shop/src/shop.js:1:21 Parsing error: Unexpected token ;'));
  assert.ok(evidence.includes('src/list.ts:1:44 lint/style/noNonNullAssertion: Forbidden non-null assertion.'));
});

test('scoped rules and Windows paths are read', () => {
  assert.deepEqual(groups(scan([
    'D:\\a\\my shop\\src\\cart.ts',
    '  4:9  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any',
    '',
    'src\\list.ts:1:44 lint/style/noNonNullAssertion  FIXABLE  ━━━━━━━━━━',
    '',
    '  × Forbidden non-null assertion.'
  ].join('\n'))), [
    ['@typescript-eslint/no-explicit-any', 1, ['D:/a/my shop/src/cart.ts']],
    ['lint/style/noNonNullAssertion', 1, ['src/list.ts']]
  ]);
});

test('lint warnings and look-alike lines are not findings', () => {
  assert.equal(scan([
    '/work/shop/src/cart.js',
    '  5:3  warning  Unexpected console statement  no-console',
    '',
    'src/load.ts:1:29 lint/suspicious/noExplicitAny ━━━━━━━━━━',
    '',
    '  ! Unexpected any. Specify a different type.',
    '',
    '12:30  error  Connection lost  retrying',
    'The docs explain lint/style/noNonNullAssertion ━━━━━━━━━━',
    'and why it is an error.',
    'lint ━━━━━━━━━━',
    '',
    '  × Some errors were emitted while running checks.'
  ].join('\n')).findings.length, 0);
});

test('rows after an unrelated line do not belong to the last file', () => {
  assert.equal(scan(['/work/shop/src/cart.js', row, 'Done in 2s', row].join('\n')).summary.signals, 1);
});

test('a parsing error keeps a more specific diagnosis', () => {
  const report = scan("/work/shop/src/cart.js\n  0:0  error  Parsing error: Cannot find module '@babel/preset-react'");
  assert.deepEqual(report.findings.map(f => f.rule), ['missing-module']);
});

test('a lint error that moved is unchanged, and one in another file is new', () => {
  const baseline = scan('/work/shop/src/cart.js\n' + row);
  const moved = scan('/work/shop/src/cart.js\n' + row.replace('1:7 ', '20:13'), {baseline}).summary;
  assert.deepEqual([moved.new, moved.resolved, moved.unchanged], [0, 0, 1]);
  const other = scan('/work/shop/src/price.js\n' + row, {baseline}).summary;
  assert.deepEqual([other.new, other.resolved], [1, 1]);
});

test('files whose names differ only in a number are not mixed up', () => {
  const baseline = scan('/work/shop/pages/404.tsx\n' + row);
  const {summary} = scan('/work/shop/pages/500.tsx\n' + row, {baseline});
  assert.deepEqual([summary.new, summary.resolved], [1, 1]);
});

test('a message of many lines gives its rule and does not hide the rows below it', () => {
  const text = [
    '/work/shop/src/Cart.jsx',
    '  4:21  error  Error: Calling setState synchronously within an effect can trigger cascading renders',
    '',
    'Effects are intended to synchronize state between React and external systems.',
    '',
    '> 4 |   useEffect(() => { setN(items.length); }, [items]);',
    '    |                     ^^^^ Avoid calling setState() directly within an effect',
    '  7 |   return <p>{x}</p>;  react-hooks/set-state-in-effect',
    '  6:3   error  Unexpected var, use let or const instead            no-var',
    '',
    '✖ 2 problems (2 errors, 0 warnings)'
  ];
  const expected = [
    ['react-hooks/set-state-in-effect', 1, ['/work/shop/src/Cart.jsx']],
    ['no-var', 1, ['/work/shop/src/Cart.jsx']]
  ];
  assert.deepEqual(groups(scan(text.join('\n'))), expected);
  text[1] = text[1].replace('error', 'warning');
  assert.deepEqual(groups(scan(text.join('\n'))), expected.slice(1));
});

test('a baseline that stored a lint error as generic still matches', () => {
  const line = '##[error]' + row;
  const baseline = {schemaVersion:1, findings:[
    {signature:"generic-error:##[error] #:# error 'total' is defined but never used no-unused-vars"}
  ]};
  const {summary} = scan('/work/shop/src/cart.js\n' + line, {baseline});
  assert.deepEqual([summary.new, summary.resolved, summary.unchanged], [0, 0, 1]);
});

test('the lint hint is available in Portuguese', () => {
  const [finding] = scan('/work/shop/src/cart.js\n' + row, {lang:'pt-BR'}).findings;
  assert.equal(finding.title, 'Regra de lint violada');
  assert.match(finding.hint, /execute o linter localmente/);
});

test('a passing pytest observation ends the ESLint file block', () => {
  const report = scan(['/work/shop/src/cart.js', row, 'tests/test_api.py::test_ok PASSED',
    '12:30  error  Connection lost  retrying'].join('\n'));
  assert.equal(report.summary.signals, 1);
  assert.equal(report.testObservations.length, 1);
});

test('ESLint, Prettier and Stylelint formatting and config errors are grouped with hints', () => {
  const report = scan([
    '[warn] Code style issues found in 2 files. Forgot to run Prettier?',
    "Oops! Something went wrong! ESLint: 9.0.0. ESLint couldn't find an eslint.config.(js|mjs|cjs) file.",
    'Error: No configuration provided for /work/shop/src/app.css',
  ].join('\n'));
  assert.deepEqual(report.findings.map(f => f.rule), ['formatting-mismatch', 'lint-config-error', 'lint-config-error']);

  const pt = scan("ESLint couldn't find an eslint.config.js file.", {lang: 'pt-BR'});
  assert.equal(pt.findings[0].title, 'Erro de configuração do linter');
  assert.match(pt.findings[0].hint, /ESLint ou Stylelint/);

  // Negative cases: passing checks and unrelated prose should not trigger these rules.
  const clean = scan([
    'All matched files use Prettier code style!',
    'Checking formatting... done.',
    'ESLint found 0 problems in 12 files.',
  ].join('\n'));
  assert.equal(clean.findings.length, 0);
});
