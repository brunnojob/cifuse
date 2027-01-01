import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze, exportReport} from '../src/engine.js';

const scan = (text, options) => analyze([{name: 'bundle.log', text: Array.isArray(text) ? text.join('\n') : text}], options);
const rows = report => report.findings.map(({rule, evidence, count}) => [rule, evidence, count]);
const fixture = readFileSync(new URL('./fixtures/bundler-failures.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
// The fixture holds one real build after another, each below its command.
const builds = fixture.split(/^(?=\$ )/m);
const root = '/home/runner/work/shop/shop';

test('reads esbuild errors once, also when the thrown error lists them again', () => {
  assert.deepEqual(rows(scan(builds[0])), [
    ['missing-module', "Could not resolve 'src/none.js'", 1],
    ['bundler-error', 'src/style.css:1:3 Undefined variable.', 1],
    ['missing-module', "src/main.js:2:21 Could not resolve 'demo-money'", 1]
  ]);
});

test('reads webpack errors with their file, also behind loaders, and once per style sheet', () => {
  assert.deepEqual(rows(scan(builds[1])), [
    ['bundler-error', `src/bad.css:2:1 Module build failed: SyntaxError (2:1) ${root}/src/bad.css Unclosed block`, 1],
    ['missing-module', "src/style.css:5:36 Could not resolve './none.png'", 1],
    ['bundler-error', 'src/syntax.js:3:12 Module parse failed: Unexpected token', 1]
  ]);
});

test('reads Vite errors from Rollup and from Rolldown', () => {
  assert.deepEqual(rows(scan(builds[2])), [['missing-module', `${root}/src/main.js Could not resolve 'demo-money'`, 1]]);
  assert.deepEqual(rows(scan(builds[3])), [['bundler-error', `${root}/src/Bad.vue:3:18 Unexpected token`, 1]]);
  assert.deepEqual(rows(scan(builds[4])), [
    ['missing-module', "src/cart.js:1:21 Could not resolve './totals'", 1],
    ['bundler-error', 'src/syntax.js:3:13 Unexpected token', 1],
    ['bundler-error', `${root}/src/style.css:2:0 Unclosed block`, 1]
  ]);
});

test('reads other webpack messages', () => {
  const evidence = lines => scan(lines).findings.map(finding => finding.evidence);
  // webpack 4 has the position on the line below.
  assert.deepEqual(evidence(['ERROR in ./src/cart.js', "Module not found: Error: Can't resolve './totals' in '/repo/src'", ' @ ./src/cart.js 1:0-25 3:19-20', ' @ ./src/index.js']),
    ["src/cart.js:1:0 Could not resolve './totals'"]);
  assert.deepEqual(evidence(['ERROR in ./src/cart.js', "Module not found: Error: Can't resolve './totals' in '/repo/src'", ' @ ./src/index.js 7:0-25']),
    ["src/cart.js Could not resolve './totals'"]);
  for (const reason of ['"./x" is not exported under the conditions ["import"] from package /repo/node_modules/pkg', 'Package path ./x is not exported from package /repo/node_modules/pkg',
    'You attempted to import ../x which falls outside of the project src/ directory.']) {
    const report = scan(['ERROR in ./src/a.js 1:0-18', `Module not found: Error: ${reason}`]);
    assert.deepEqual(rows(report), [['missing-module', `src/a.js:1:0 Module not found: Error: ${reason}`, 1]]);
    assert.equal(report.errorGroups[0].files[0].path, 'src/a.js');
  }
  assert.deepEqual(evidence(['ERROR in ./src/a.js 3:0-7', "export 'x' (imported as 'x') was not found in './ok.js' (possible exports: ok)"]),
    ["src/a.js:3:0 export 'x' (imported as 'x') was not found in './ok.js' (possible exports: ok)"]);
  const sass = ['Module build failed (from ./node_modules/sass-loader/dist/cjs/index.js):', 'Undefined variable.', '  ╷', '1 │ .a{width:$missing;}'];
  assert.deepEqual(evidence(['ERROR in ./src/a.scss (./node_modules/css-loader/dist/cjs.js!./node_modules/sass-loader/dist/cjs/index.js!./src/a.scss)', ...sass]),
    ['src/a.scss Module build failed: Undefined variable.']);
  assert.deepEqual(evidence(['ERROR in ./src/syntax.js', 'Module build failed (from ./node_modules/babel-loader/lib/index.js):', 'SyntaxError: /repo/src/syntax.js: Unexpected token (3:12)']),
    ['src/syntax.js:3:12 Module build failed: Unexpected token']);
});

test('reads other Vite messages', () => {
  const failed = ['✗ Build failed in 303ms', 'error during build:'];
  assert.deepEqual(rows(scan([...failed, 'Could not resolve "./none.css" from "src/named.js"', `file: ${root}/src/named.js`])),
    [['missing-module', "src/named.js Could not resolve './none.css'", 1]]);
  assert.deepEqual(rows(scan([...failed, `[vite:build-html] Failed to resolve /src/none.js from ${root}/index.html`, `file: ${root}/index.html`])),
    [['missing-module', `${root}/index.html Could not resolve '/src/none.js'`, 1]]);
  assert.deepEqual(rows(scan([...failed, '[vite:esbuild] Transform failed with 1 error:', `${root}/src/bad.ts:1:25: ERROR: Unexpected ";"`, `file: ${root}/src/bad.ts:1:25`])),
    [['bundler-error', `${root}/src/bad.ts:1:25 Unexpected ";"`, 1]]);
  assert.deepEqual(rows(scan([...failed, '  Build failed with 1 error:', '', `  Error: [vite]: Rolldown failed to resolve import "demo-money" from "${root}/src/App.vue?vue&type=script".`])),
    [['missing-module', `${root}/src/App.vue Could not resolve 'demo-money'`, 1]]);
  const jsx = ['  1 | const one = 1;', '  2 | const two = 2;', '> 3 | export const A = () => <p>{one +}</p>;', '    |                                 ^',
    '  4 | const three = 3;', '  5 | const four = 4;', '  6 | const five = 5;'];
  assert.deepEqual(rows(scan([...failed, '[vite:react-babel] C:\\repo\\src\\Bad.jsx: Unexpected token (3:32)', '', ...jsx, 'file: C:/repo/src/Bad.jsx:3:32'])),
    [['bundler-error', 'C:/repo/src/Bad.jsx:3:32 Unexpected token', 1]]);
  assert.deepEqual(rows(scan([...failed, `[vite-plugin-svelte] [plugin vite-plugin-svelte] src/Bad.svelte (3:14): ${root}/src/Bad.svelte:3:14 Unexpected token`,
    'https://svelte.dev/e/js_parse_error', `file: ${root}/src/Bad.svelte:3:14`])), [['bundler-error', `${root}/src/Bad.svelte:3:14 Unexpected token`, 1]]);
  const sass = ['  ╷', '3 │ .b { width: $missing; }', '  │             ^^^^^^^^', '  ╵', '  src/bad.scss 3:13  root stylesheet'];
  assert.deepEqual(rows(scan([...failed, '[vite:css] [sass] Undefined variable.', ...sass, `file: ${root}/src/bad.scss`, '', '[sass] Undefined variable.', ...sass, '', 'Error: Undefined variable.', ...sass])),
    [['bundler-error', `${root}/src/bad.scss Undefined variable.`, 1]]);
});

test('groups a missing package across files and tools, but not relative imports or syntax errors', () => {
  const report = scan([
    'ERROR in ./src/a.js 1:0-20', "Module not found: Error: Can't resolve 'demo-money' in '/repo/src'", '',
    '✘ [ERROR] Could not resolve "demo-money"', '', '    src/b.js:2:7:', '',
    '✘ [ERROR] Could not resolve "./util"', '', '    src/b.js:3:7:', '',
    '✘ [ERROR] Could not resolve "./util"', '', '    lib/c.js:3:7:', '',
    '✘ [ERROR] Unexpected ";"', '', '    src/b.js:9:7:', '',
    '✘ [ERROR] Unexpected ";"', '', '    lib/c.js:9:7:'
  ]);
  assert.deepEqual(report.findings.map(({count}) => count), [2, 1, 1, 1, 1]);
  assert.deepEqual(report.errorGroups[0].files.map(({path, kind}) => [path, kind]),
    [['src/a.js', 'source'], ['src/b.js', 'source'], ['lib/c.js', 'source']]);
});

test('reads Windows markers, colors, loaders and combined CI logs', () => {
  const report = scan([
    '\x1b[31mX \x1b[41;31m[\x1b[41;97mERROR\x1b[41;31m]\x1b[0m \x1b[1mCould not resolve "demo-a"\x1b[0m', '', '    src\\a.js:1:2:', '',
    'build\tbundle\t2026-12-28T00:00:00.0000000Z ##[error]ERROR in ./node_modules/css-loader/dist/cjs.js!./src/a.css 4:2-9',
    "build\tbundle\t2026-12-28T00:00:01.0000000Z Module not found: Error: Can't resolve './b.png' in 'C:\\repo\\src'"
  ]);
  assert.deepEqual(rows(report), [
    ['missing-module', "src/a.js:1:2 Could not resolve 'demo-a'", 1],
    ['missing-module', "src/a.css:4:2 Could not resolve './b.png'", 1]
  ]);
});

test('skips warnings and successful builds', () => {
  assert.equal(scan([
    '▲ [WARNING] Using direct eval with a bundler is not recommended [direct-eval]', '', '    src/a.js:1:0:', "      1 │ eval('1');", '',
    'WARNING in ./src/a.js 3:0-7', "export 'x' (imported as 'x') was not found in './b.js' (possible exports: y)", '',
    // Rolldown draws a warning like an error, but not below "Build failed with".
    '[EVAL] Use of direct `eval` function is strongly discouraged.', '   ╭─[ src/a.js:1:1 ]', " 1 │ eval('1');", '───╯',
    '✓ built in 160ms'
  ]).summary.groups, 0);
  const failed = scan(['[EVAL] Use of direct `eval`.', '   ╭─[ src/a.js:1:1 ]', 'error during build:', 'Build failed with 1 error:',
    '[PARSE_ERROR] Unexpected token', '   ╭─[ src/b.js:1:1 ]', '───╯', 'vite v8.4.6 building client environment for production...',
    '[EVAL] Use of direct `eval`.', '   ╭─[ src/c.js:1:1 ]']);
  assert.deepEqual(rows(failed), [['bundler-error', 'src/b.js:1:1 Unexpected token', 1]]);
});

test('leaves the lines of other tools to their rules', () => {
  const rulesOf = lines => scan(lines).findings.map(({rule}) => rule);
  const typescript = scan(['ERROR in /repo/src/t.ts', './src/t.ts 1:6-7', '[tsl] ERROR in /repo/src/t.ts(1,7)',
    "      TS2322: Type 'string' is not assignable to type 'number'."]);
  assert.deepEqual(typescript.findings.map(({rule, count}) => [rule, count]), [['type-error', 1]]);
  assert.deepEqual(rulesOf(['✘ [ERROR] TS2322: Type A is not assignable to type B. [plugin angular-compiler]', '', '    src/a.ts:1:2:']), ['type-error']);
  assert.deepEqual(rulesOf(['npm error code ERESOLVE', 'npm error ERESOLVE unable to resolve dependency tree']), ['dependency-conflict', 'dependency-conflict']);
  assert.deepEqual(rulesOf([' FAIL  tests/cart.test.ts [ tests/cart.test.ts ]',
    'Error: Failed to resolve import "./totals" from "src/cart.ts". Does the file exist?', '  Plugin: vite:import-analysis']), ['js-test-failure']);
  assert.deepEqual(rulesOf(["Cannot find module './totals' from 'src/cart.js'"]), ['missing-module']);
  assert.deepEqual(rulesOf(["src/a.c:3:5: ERROR: 'x' undeclared"]), ['cpp-compilation']);
  // Wrangler uses the heading of esbuild for errors without a source file.
  assert.deepEqual(rulesOf(['✘ [ERROR] A request to the API failed.']), []);
  assert.deepEqual(rulesOf(['✘ [ERROR] Failed to resolve registry.example']), ['test-failure']);
  // The reason of a failing loader has its own rule.
  assert.ok(!rulesOf(['ERROR in ./src/t.ts', 'Module build failed (from ./node_modules/ts-loader/index.js):',
    "Error: Cannot find module 'typescript'"]).includes('bundler-error'));
});

test('keeps wrapper lines without a known error and the final exit code', () => {
  assert.equal(scan('✗ Build failed in 303ms\nerror during build:\nplugin crashed').summary.groups, 1);
  // A second build does not explain the first one.
  const second = scan(['✗ Build failed in 303ms', 'error during build:', 'plugin crashed', builds[2]]);
  assert.deepEqual(rows(second).map(([rule, evidence]) => [rule, evidence.slice(0, 23)]),
    [['test-failure', '✗ Build failed in 303ms'], ['missing-module', `${root}/src/main.js`.slice(0, 23)]]);
  const report = scan(builds[3] + '##[error]Process completed with exit code 1.');
  assert.deepEqual(report.findings.map(({rule}) => rule), ['bundler-error', 'generic-error']);
});

test('does not give a failure without a file the file of the next build', () => {
  const report = scan(['✗ Build failed in 6ms', 'error during build:', '[demo-check] [plugin demo-check] license check failed', '    at getRollupError (file:///repo/node_modules/rollup/dist/parseAst.js:406:41)',
    'vite v6.4.6 building for production...', '✗ Build failed in 9ms', 'error during build:', 'src/syntax.js (2:64): Expression expected', 'file: /repo/src/syntax.js:2:64']);
  assert.deepEqual(rows(report), [['test-failure', '✗ Build failed in 6ms', 1], ['bundler-error', '/repo/src/syntax.js:2:64 Expression expected', 1]]);
});

test('reports failures that follow a quoted source line', () => {
  const report = scan(['✘ [ERROR] Unexpected ";"', '', '    src/a.js:3:12:', '      3 │   return x +;', '        ╵             ^', '', 'Tests:', '1: FAIL tests/b.test.js', '| Error: database refused']);
  assert.deepEqual(report.findings.map(({rule}) => rule), ['bundler-error', 'test-failure', 'generic-error']);
});

test('does not join messages across combined CI log streams', () => {
  const report = scan([
    ['a', 'ERROR in ./src/a.js 1:0-20'], ['b', "Module not found: Error: Can't resolve 'demo-money' in '/repo'"],
    ['c', '✘ [ERROR] Unexpected ";"'], ['d', 'src/a.js:1:2:']
  ].map(([job, text]) => `${job}\tstep\t2026-12-28T00:00:00.0000000Z ${text}`));
  assert.deepEqual(rows(report), [['missing-module', "Module not found: Error: Can't resolve 'demo-money' in '/repo'", 1]]);
});

test('baselines ignore moved lines and accept the former webpack signature', () => {
  const at = line => ['✘ [ERROR] Unexpected ";"', '', `    src/a.js:${line}:3:`];
  const moved = scan(at(40), {baseline: {schemaVersion: 1, findings: [{signature: scan(at(3)).findings[0].signature}]}});
  assert.deepEqual([moved.summary.new, moved.summary.resolved], [0, 0]);

  const former = {schemaVersion: 1, findings: [{signature: "missing-module:module not found: error: can't resolve 'demo-money' in '/repo/src'"}]};
  const upgraded = scan(['ERROR in ./src/a.js 1:0-20', "Module not found: Error: Can't resolve 'demo-money' in '/repo/src'"], {baseline: former});
  assert.deepEqual([upgraded.summary.new, upgraded.summary.resolved], [0, 0]);
});

test('Portuguese wording works and secrets are masked', async () => {
  const report = scan(['✘ [ERROR] Unexpected TOKEN=sample-secret', '', '    src/a.js:1:3:'], {lang: 'pt-BR'});
  assert.equal(report.findings[0].title, 'Falha no bundle de frontend');
  assert.doesNotMatch(JSON.stringify(report), /sample-secret/);
  assert.doesNotMatch(JSON.stringify(await exportReport(report)), /Unexpected/);
});

test('long lines without a match stay fast', () => {
  const long = part => part.repeat(Math.floor(16000 / part.length));
  const started = performance.now();
  scan(['✘ [ERROR] ' + long('Could not resolve "'), long('a:1:1'), 'ERROR in ' + long(' 1:1-1'), 'Module build failed: ' + long('Error: '),
    'ERROR in ./a.js', 'Module build failed: ' + long('a (1:1) '), 'ERROR in ./a.js', 'Module not found: ' + long('a.js: '), 'ERROR in ./a.js (' + long('!(/'), 'ERROR in ./a.js', "export '" + long("' (imported as '"),
    'error during build:', long('[a] '), 'file: ' + long(':1:1 ('), 'Build failed with 1 error:', long('a:1:1: ERROR: '),
    '[plugin a] ' + long('.a:1:1'), 'Error: x', '[A] ' + long('x '), '╭─[ ' + long(':1:1 ] '), long('> 1 '), '[vite]: Rollup failed to resolve import ' + long('" from "')]);
  assert.ok(performance.now() - started < 2000);
});

test('keeps the failed route and cause from framework build logs', () => {
  const cases = [
    ['Error occurred prerendering page "/cart". Read more: https://nextjs.org/docs/messages/prerender-error\nReferenceError: window is not defined',
      '/cart ReferenceError: window is not defined'],
    ['> Build error occurred\nError: Failed to collect page data for /news/[slug]', 'Error: Failed to collect page data for /news/[slug]'],
    ['[nitro] [error] Error while prerendering /about: missing title', 'Error while prerendering /about: missing title'],
    ['Error: 500 /posts (linked from /index)', 'Error: 500 /posts (linked from /index)'],
    ['Error: Hydration failed because the server rendered HTML did not match the client.',
      'Error: Hydration failed because the server rendered HTML did not match the client.']
  ];
  for (const [log, evidence] of cases) assert.deepEqual(rows(scan(log)), [['ssr-build-error', evidence, 1]]);
});

test('reads each Next.js export failure and stops at the next build step', () => {
  assert.deepEqual(rows(scan(['> Export encountered errors on following paths:', '  /cart/page: /cart', '  /shop', 'Done', '/ignored'])), [
    ['ssr-build-error', '/cart/page: /cart', 1],
    ['ssr-build-error', '/shop', 1]
  ]);
});

test('ignores build advice, successful prerenders and unrelated HTTP traffic', () => {
  const log = ['See Build error occurred for help', '[nitro] Prerendered /ok', 'GET /shop 500', 'Error: 500 /api'];
  assert.deepEqual(rows(scan(log)).filter(([rule]) => rule === 'ssr-build-error'), []);
});

test('never attaches an exception or exported route from another job', () => {
  const report = scan([
    ['a', 'Error occurred prerendering page "/cart".'], ['b', 'ReferenceError: window is not defined'],
    ['a', '> Export encountered errors on following paths:'], ['b', '/orders']
  ].map(([job, text]) => `${job}\tstep\t2026-12-28T00:00:00.0000000Z ${text}`));
  assert.deepEqual(rows(report).filter(([rule]) => rule === 'ssr-build-error'), [
    ['ssr-build-error', 'Error occurred prerendering page /cart', 1]
  ]);
});
