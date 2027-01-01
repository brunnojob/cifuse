import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from '../src/engine.js';

const scan = text => analyze([{name:'build.log', text}]);
const groups = report => report.errorGroups.map(g => [g.code, g.rule, g.count, g.files.map(f => f.path)]);

test('a plain Python traceback keeps the file and line of its last frame', () => {
  const report = scan([
    'Traceback (most recent call last):',
    '  File "shop/cart.py", line 12, in apply',
    '    import requests',
    "ModuleNotFoundError: No module named 'requests'"
  ].join('\n'));
  assert.deepEqual(groups(report), [['ModuleNotFoundError', 'missing-module', 1, ['shop/cart.py']]]);
  assert.equal(report.findings[0].evidence, "shop/cart.py:12 ModuleNotFoundError: No module named 'requests'");
});

test('ImportError, SyntaxError and AssertionError in one plain log become separate findings', () => {
  const report = scan([
    'Traceback (most recent call last):',
    '  File "app/loader.py", line 4, in load',
    '    from shop import price',
    "ImportError: cannot import name 'price' from 'shop'",
    '  File "app/rules.py", line 7',
    '    def check(:',
    '            ^',
    'SyntaxError: invalid syntax',
    'Traceback (most recent call last):',
    '  File "tests/test_rules.py", line 9, in test_total',
    '    assert total == 3',
    'AssertionError: 2 != 3'
  ].join('\n'));
  assert.deepEqual(groups(report), [
    ['ImportError', 'test-error', 1, ['app/loader.py']],
    ['SyntaxError', 'python-syntax-error', 1, ['app/rules.py']],
    ['AssertionError', 'test-failure', 1, ['tests/test_rules.py']]
  ]);
  assert.deepEqual(report.findings.map(f => f.evidence), [
    "app/loader.py:4 ImportError: cannot import name 'price' from 'shop'",
    'app/rules.py:7 SyntaxError: invalid syntax',
    'tests/test_rules.py:9 AssertionError: 2 != 3'
  ]);
});

test('plain prose and source lines that mention an exception are not findings', () => {
  assert.equal(scan([
    'The guide explains ImportError: install the dependency first.',
    'The docs mention SyntaxError: check the reported line.'
  ].join('\n')).findings.length, 0);
});

test('a plain Exception ends its traceback even without a message', () => {
  const report = scan([
    'Traceback (most recent call last):',
    '  File "shop/cart.py", line 12, in apply',
    '    raise Exception("empty cart")',
    'Exception: empty cart',
    'Traceback (most recent call last):',
    '  File "shop/order.py", line 8, in save',
    '    raise Exception',
    'Exception'
  ].join('\n'));
  assert.deepEqual(groups(report), [
    ['Exception', 'test-error', 2, ['shop/cart.py', 'shop/order.py']]
  ]);
  assert.deepEqual(report.findings.map(f => f.evidence), [
    'shop/cart.py:12 Exception: empty cart',
    'shop/order.py:8 Exception'
  ]);
  assert.equal(scan('The guide mentions Exception: empty cart').findings.length, 0);
});
