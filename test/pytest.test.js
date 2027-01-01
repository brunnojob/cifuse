import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze, exportReport} from '../src/engine.js';

// Output of pytest 9.2 for a small invented project, with the folder renamed.
const fixture = readFileSync(new URL('./fixtures/pytest-failures.txt', import.meta.url), 'utf8');
const scan = (text, options) => analyze([{name:'build.log', text}], options);
const groups = report => report.errorGroups.map(g => [g.code ?? g.rule, g.count, g.files.map(f => f.path)]);
const evidence = text => scan(text).findings.map(f => f.evidence);
const expected = [
  ['ConnectionError', 1, ['tests/test_cart.py']],
  ['AssertionError', 4, ['tests/test_cart.py']],
  ['KeyError', 1, ['shop.py']],
  ['StockError', 1, ['shop.py']],
  ['generic-error', 1, ['build.log']]
];
const block = (title, ...lines) => ['= FAILURES =', `___ ${title} ___`, ...lines, '= 1 failed in 0.01s ='].join('\n');

test('each failing pytest test is one finding, grouped by exception', () => {
  assert.deepEqual(groups(scan(fixture)), expected);
  assert.deepEqual(evidence(fixture), [
    'tests/test_cart.py:7 test_stock: ConnectionError: no stock service',
    'tests/test_cart.py:12 test_many[param]: assert 1 > 5',
    'tests/test_cart.py:17 TestCart.test_total: AssertionError: wrong price',
    'shop.py:2 TestCart.test_empty: KeyError: \'count\'',
    'shop.py:8 test_reserve: shop.StockError: only 2 left',
    'tests/test_cart.py:36 test_log: assert False',
    'fatal: printed by the test'
  ]);
  const rules = new Map(scan(fixture).errorGroups.map(g => [g.code, g.rule]));
  assert.equal(rules.get('AssertionError'), 'test-failure');
  assert.equal(rules.get('KeyError'), 'test-error');
});

test('GitHub log columns, colours and Windows paths give the same pytest groups', () => {
  const wrapped = fixture.split('\n').map(line => 'test\tRun pytest\t2026-12-27T10:00:00.0000000Z ' +
    line.replace(/^(FAILED|ERROR)/, '\x1b[31m$1\x1b[0m').replace(/^E .*/, '\x1b[1m\x1b[31m$&\x1b[0m')).join('\n');
  assert.deepEqual(groups(scan(wrapped)), expected);
  assert.deepEqual(groups(scan(fixture.replaceAll('tests/test_cart.py:', 'tests\\test_cart.py:'))), expected);
});

test('spaces in pytest directories keep the same failures and named outcomes', () => {
  const summary = fixture.slice(fixture.indexOf('=========================== short test summary'));
  for (const log of [fixture, summary]) {
    const original = scan(log);
    const expected = groups(original).map(([code, count, paths]) =>
      [code, count, paths.map(path => path.replace('tests/', 'tests/cart suite/'))]);
    for (const dir of ['tests/cart suite/', 'tests\\cart suite\\']) {
      const report = scan(log.replaceAll('tests/', dir));
      assert.deepEqual(groups(report), expected);
      assert.deepEqual(report.testObservations.map(item => item.source),
        original.testObservations.map(() => 'tests/cart suite/test_cart.py'));
    }
  }
});

test('pytest summary prose and paths without a node ID do not become spaced test names', () => {
  const report = scan(['= short test summary info =',
    'FAILED while running tests/cart suite/test_cart.py::test_cart - KeyError: missing',
    'FAILED tests/cart suite/test_cart.py - KeyError: missing',
    'FAILED tests/cart.py - see tests/cart suite/test_cart.py::test_cart'
  ].join('\n'));
  assert.equal(report.testObservations, undefined);
  assert.ok(!report.errorGroups.some(group => group.code === 'KeyError'));
});

test('without tracebacks the summary names the exceptions', () => {
  const summary = fixture.slice(fixture.indexOf('=========================== short test summary'));
  assert.deepEqual(groups(scan(summary)), [
    ['AssertionError', 4, ['tests/test_cart.py']],
    ['KeyError', 1, ['tests/test_cart.py']],
    ['StockError', 1, ['tests/test_cart.py']],
    ['ConnectionError', 1, ['tests/test_cart.py']]
  ]);
});

test('tests with the same name in two files and in two runs stay apart', () => {
  const run = file => ['= test session starts =', '= FAILURES =',
    '___ test_a ___', '>   assert 1 == 2', 'E   assert 1 == 2', '', `${file}:3: AssertionError`,
    '___ test_a ___', '>   assert 1 == 2', 'E   assert 1 == 2', '', 'tests/test_b.py:3: AssertionError',
    '= short test summary info =', `FAILED ${file}::test_a - assert 1 == 2`, 'FAILED tests/test_b.py::test_a - assert 1 == 2',
    'FAILED tests/test_c.py::test_a - assert 1 == 2', '= 3 failed in 0.01s ='].join('\n');
  const [group] = scan(run('tests/test_x.py') + '\n' + run('tests/test_y.py')).errorGroups;
  assert.deepEqual(group.files.map(f => [f.path, f.count]),
    [['tests/test_x.py', 1], ['tests/test_b.py', 2], ['tests/test_c.py', 2], ['tests/test_y.py', 1]]);
});

test('a failure without a traceback is not taken for a test of the same name', () => {
  const log = ['tests/test_a.py::test_x FAILED [ 50%]', 'tests/test_b.py::test_x FAILED [100%]', '= FAILURES =',
    '___ test_x ___', 'boom', '___ test_x ___', '>   assert 1 == 2', 'E   assert 1 == 2', '', 'tests/test_b.py:2: AssertionError',
    '= short test summary info =', 'FAILED tests/test_a.py::test_x - Failed: boom', 'FAILED tests/test_b.py::test_x - assert 1 == 2'];
  assert.deepEqual(groups(scan(log.join('\n'))), [['AssertionError', 1, ['tests/test_b.py']], ['Failed', 1, ['tests/test_a.py']]]);
  // Without the summary, the first of the two lines above is all there is about test_a.py.
  assert.deepEqual(groups(scan(log.slice(0, 10).join('\n'))).map(([name, count]) => [name, count]), [['test-failure', 2], ['AssertionError', 1]]);
});

test('errors after the last traceback are still reported', () => {
  const traceback = ['= FAILURES =', '___ test_a ___', "E   KeyError: 'id'", '', 'a.py:2: KeyError'];
  assert.deepEqual(groups(scan([...traceback, 'npm ERR! code ERESOLVE', 'write: No space left on device'].join('\n'))).map(([name]) => name),
    ['KeyError', 'ERESOLVE', 'disk-full']);
  assert.deepEqual(groups(scan([...traceback, '= warnings summary =', 'connect ECONNREFUSED 127.0.0.1:5432', '= 1 failed in 0.01s ='].join('\n'))).map(([name]) => name),
    ['KeyError', 'ECONNREFUSED']);
});

test('subtests and unusual parameters are matched with their summary line', () => {
  const log = ['= FAILURES =',
    '___ T.test_sub (i=1) ___', 'E   AssertionError: 1 != 0', '', 'test_c.py:6: AssertionError',
    '___ test_p[x] - y] ___', "E   KeyError: 'x] - y'", '', 'test_c.py:11: KeyError',
    '___ test_p[a::b] ___', "E   KeyError: 'a::b'", '', 'test_c.py:11: KeyError',
    '= short test summary info =', 'SUBFAILED(i=1) test_c.py::T::test_sub - AssertionError: 1 != 0',
    "FAILED test_c.py::test_p[x] - y] - KeyError: 'x] - y'", "FAILED test_c.py::test_p[a::b] - KeyError: 'a::b'", '= 3 failed in 0.13s ='].join('\n');
  assert.deepEqual(groups(scan(log)), [['AssertionError', 1, ['test_c.py']], ['KeyError', 2, ['test_c.py']]]);
  assert.equal(evidence(log)[0], 'test_c.py:6 T.test_sub[param]: AssertionError: 1 != 0');
});

test('the place is in the project, not in a package installed below it', () => {
  assert.deepEqual(evidence(block('test_a', 'shop.py:3: in load', '.venv/lib/python3.12/site-packages/requests/api.py:9: in get', 'E   KeyError: 1')),
    ['shop.py:3 test_a: KeyError: 1']);
});

test('a more specific rule wins over the name of the exception', () => {
  const broken = ['= ERRORS =', '___ ERROR collecting tests/test_a.py ___', 'Traceback:', 'tests/test_a.py:1: in <module>',
    '    import shop', "E   ModuleNotFoundError: No module named 'shop'", '= short test summary info =', 'ERROR tests/test_a.py',
    '= 1 error in 0.05s ='].join('\n');
  assert.deepEqual(groups(scan(broken)), [['missing-module', 1, ['tests/test_a.py']]]);
  assert.deepEqual(groups(scan(block('test_a', "E   PermissionError: [Errno 13] Permission denied: 'x'", 'a.py:2: PermissionError'))),
    [['permission-denied', 1, ['a.py']]]);
  assert.deepEqual(groups(scan(block('test_a', "E   AssertionError: assert 'timed out after 5' == 'ok'", 'a.py:2: AssertionError'))),
    [['AssertionError', 1, ['a.py']]]);
});

test('unusual pytest errors keep a readable name and place', () => {
  assert.deepEqual(evidence(block('test_a', 'E     File "/work/shop/tests/data.py", line 3', 'E       def x(:', 'E       ^', 'E   SyntaxError: invalid syntax')),
    ['test_a: SyntaxError: invalid syntax']);
  assert.deepEqual(groups(scan(block('test_a', 'E   socket.gaierror: [Errno -2] Name or service not known', '/usr/lib/python3/socket.py:955: gaierror'))),
    [['socket.gaierror', 1, ['/usr/lib/python3/socket.py']]]);
  assert.deepEqual(evidence(block('test_a', 'tests/test_a.py:4:', '_ _ _ _ _', "E   KeyError: 'id'", '', '/usr/lib/python3/json.py:9: KeyError')),
    ["tests/test_a.py:4 test_a: KeyError: 'id'"]);
  const fixtureError = scan(['= ERRORS =', '___ ERROR at setup of test_a ___', "E       fixture 'db' not found", '', 'tests/test_a.py:1',
    '= short test summary info =', 'ERROR tests/test_a.py::test_a'].join('\n'));
  assert.deepEqual(groups(fixtureError), [['test-error', 1, ['build.log']]]);
  assert.deepEqual(groups(scan(['tests/test_a.py::test_x FAILED [100%]', '= FAILURES =', '___ test_x ___', '[XPASS(strict)]', '= short test summary info =',
    'FAILED tests/test_a.py::test_x - [XPASS(strict)]'].join('\n'))), [['test-failure', 1, ['tests/test_a.py']]]);
});

test('the total at the end of a run is not another failure', () => {
  const summary = '= short test summary info =\nFAILED tests/test_a.py::test_a - assert 1 == 2\n';
  for (const total of ['======= 1 failed in 0.04s =======', '1 failed in 0.04s', '= 1 failed in 61.22s (0:01:01) ='])
    assert.deepEqual(groups(scan(summary + total)), [['AssertionError', 1, ['tests/test_a.py']]]);
  assert.equal(scan('= 1 failed in 0.04s =').findings.length, 1);
});

test('a total with subtests is not another failure', () => {
  const run = total => ['= FAILURES =', '___ test_a (i=1) ___', 'E   assert 1 == 2', 'test_a.py:4: AssertionError',
    '= short test summary info =', 'SUBFAILED(i=1) test_a.py::test_a - assert 1 == 2', total].join('\n');
  for (const total of ['= 1 passed, 1 subtests failed in 0.02s =', '1 subtests failed, 2 subtests passed in 0.02s',
    '= 1 failed, 1 passed, 1 subtests failed in 61.20s (0:01:01) ='])
    assert.deepEqual(evidence(run(total)), ['test_a.py:4 test_a[param]: assert 1 == 2'], total);
});

test('look-alike lines outside a pytest report are left to the other rules', () => {
  assert.equal(scan(['E   KeyError: 1', '___ test_a ___', "shop.py:2: KeyError", 'The docs show FAILURES and ERRORS sections'].join('\n')).findings.length, 0);
  assert.equal(scan('= PASSES =\n___ test_a ___\nE   KeyError: 1\n= 1 passed in 0.01s =').findings.length, 0);
  assert.deepEqual(groups(scan(fixture + '\nfatal: after the tests')).at(-1), ['generic-error', 2, ['build.log']]);
});

test('a baseline from before still knows the failures', async () => {
  // What earlier versions stored for the summary line of each test.
  const lines = fixture.split(/\r?\n/).filter(line => line.startsWith('FAILED '));
  const old = {schemaVersion: 1, findings: lines.map(line => ({signature: 'test-failure:' + line.replace(/\b\d+\b/g, '#').toLowerCase()}))};
  const next = scan(fixture, {baseline: old});
  assert.deepEqual(next.findings.filter(f => f.status === 'new').map(f => f.evidence),
    ['tests/test_cart.py:7 test_stock: ConnectionError: no stock service', 'fatal: printed by the test']);
  const shared = await exportReport(scan(fixture));
  assert.equal((await exportReport(scan(fixture.replaceAll(':12:', ':40:'), {baseline: shared}), shared)).summary.new, 0);
  assert.doesNotMatch(JSON.stringify(shared), /wrong price|test_many\[1/);
});

test('quiet runs count the same failing test separately', () => {
  const log = ['= FAILURES =', '___ test_a ___', 'E   AssertionError: first run',
    'tests/test_a.py:4: AssertionError', '1 failed in 0.01s', '= short test summary info =',
    'FAILED tests/test_a.py::test_a - AssertionError: second run', '1 failed in 0.02s'].join('\n');
  assert.deepEqual(groups(scan(log)), [['AssertionError', 2, ['tests/test_a.py']]]);
});
