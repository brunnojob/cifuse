import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze, exportReport, htmlReport} from '../src/engine.js';
import {enrich} from '../src/context.js';

const sampleLog = [
  "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
  "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
  'Error: connect ECONNREFUSED 127.0.0.1:5432',
].join('\n');

test('htmlReport produces a self-contained offline HTML5 document with strict CSP and zero external assets', async () => {
  const shared = await exportReport(enrich(analyze([{name: 'build.log', text: sampleLog}])));
  const html = htmlReport(shared);

  assert.ok(html.startsWith('<!doctype html>\n<html lang="en">'));
  assert.match(html, /<meta charset="UTF-8">/);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'none'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'">/);
  assert.match(html, /<style>[\s\S]*prefers-color-scheme:dark[\s\S]*@media print[\s\S]*<\/style>/);
  assert.match(html, /<title>CIFuse — failure report<\/title>/);

  // Zero scripts, zero inline event handlers, zero external URLs or assets.
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /https?:\/\//i);
  assert.doesNotMatch(html, /<(?:link|img|iframe|object|embed|form)\b/i);
  assert.doesNotMatch(html, /url\(/i);

  // Renders grouped findings, files, hints, locations and exported sha256 signatures.
  assert.match(html, /TS2322/);
  assert.match(html, /Source file: src\/api\.ts/);
  assert.match(html, /build\.log:1/);
  assert.match(html, /sha256:[a-f0-9]{64}/);
  assert.match(html, /Generated offline by CIFuse/);
  // Sanitized exports omit empty collapsible context/snippet drawers.
  assert.doesNotMatch(html, /class="context"|class="snippet"/);
});

test('htmlReport safely escapes HTML injection payloads, BiDi chars, lone surrogates and secrets', async () => {
  const ghToken = 'ghp_' + 'a'.repeat(36);
  const slackToken = 'xoxb-' + '1'.repeat(12) + '-' + 'a'.repeat(24);
  const googleKey = 'AIza' + 'b'.repeat(35);
  const hostileName = 'job-<script>alert(1)</script>"\'`.log';
  const hostileLog = [
    `Authorization: Bearer ${ghToken}`,
    `src/app.ts(2,1): error TS2322: </pre><script>alert(1)</script><img src=x onerror=alert(2)> \u202Ebidi\u2066 \uD800 ${slackToken}`,
    `private-context-line <svg/onload=alert(3)> ${googleKey}`,
  ].join('\n');
  const codeFiles = {
    'src/app.ts': 'const a = 1;\nconst x = "</pre><script>alert(4)</script>"; // hiddenSourceSecret\nconst c = 3;',
  };
  const local = enrich(analyze([{name: hostileName, text: hostileLog}]), codeFiles);
  const shared = await exportReport(local);

  // 1. Exported (sanitized) report: escapes filename and omits raw log context / source snippets / secrets.
  const sharedHtml = htmlReport(shared);
  assert.equal(sharedHtml.isWellFormed(), true);
  assert.doesNotMatch(sharedHtml, /<script|<img|<svg|onerror=|onload=|private-context-line|hiddenSourceSecret/);
  for (const secret of [ghToken, slackToken, googleKey]) assert.ok(!sharedHtml.includes(secret));
  assert.match(sharedHtml, /job-&lt;script&gt;alert\(1\)&lt;\/script&gt;&quot;&#39;&#96;\.log/);

  // 2. Local in-memory report: includes escaped context and verified code snippets, still with zero raw HTML or secrets.
  const localHtml = htmlReport(local);
  assert.equal(localHtml.isWellFormed(), true);
  assert.doesNotMatch(localHtml, /<script|<img|<svg|[\u202A-\u202E\u2066-\u2069]/);
  for (const secret of [ghToken, slackToken, googleKey]) assert.ok(!localHtml.includes(secret));
  assert.doesNotMatch(localHtml, /<[^>]+\son[a-z]+\s*=/i);
  assert.match(localHtml, /class="context"/);
  assert.match(localHtml, /class="snippet"/);
  assert.match(localHtml, /&lt;\/pre&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;&lt;img src=x onerror=alert\(2\)&gt;/);
  assert.match(localHtml, /&lt;svg\/onload=alert\(3\)&gt;/);
  assert.match(localHtml, /&lt;\/pre&gt;&lt;script&gt;alert\(4\)&lt;\/script&gt;/);
  assert.match(localHtml, /\[REDACTED\]/);
  // Unhashed local signatures are not emitted into the HTML signature chip.
  assert.doesNotMatch(localHtml, /class="signature"/);
});

test('htmlReport renders baseline comparisons with and without resolved counts', async () => {
  const before = await exportReport(analyze([{name: 'before.log', text: sampleLog}]));
  const after = await exportReport(analyze([{
    name: 'after.log',
    text: "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.\nnpm error code ERESOLVE",
  }]), before);

  const html = htmlReport(after);
  assert.match(html, /Signature comparison/);
  assert.match(html, /<th scope="col" class="num">New<\/th><th scope="col" class="num">Resolved<\/th><th scope="col" class="num">Unchanged<\/th>/);
  assert.match(html, /<td class="num">1<\/td><td class="num">1<\/td><td class="num">1<\/td>/);
  assert.match(html, /badge-new">New<\/span>/);
  assert.match(html, /badge-existing">Existing<\/span>/);

  // When resolved is null (e.g. tool-filtered baseline), omit the Resolved column.
  const withoutResolved = {...after, summary: {...after.summary, resolved: null}};
  const filteredHtml = htmlReport(withoutResolved);
  assert.match(filteredHtml, /<th scope="col" class="num">New<\/th><th scope="col" class="num">Unchanged<\/th>/);
  assert.doesNotMatch(filteredHtml, />Resolved<\/th>/);
});

test('htmlReport renders test observations, truncation notices, changed observations, context, likely cause, validation and repair', async () => {
  const prev = await exportReport(analyze([{
    name: 'run-a.log',
    text: 'FAILED tests/test_cart.py::test_qty - assert 3 == 2',
  }]));
  const raw = enrich(analyze([{
    name: 'run-b.log',
    text: [
      'tests/test_cart.py::test_qty PASSED',
      "Error: Cannot find module './Button' imported from src/App.ts:1:1",
    ].join('\n'),
  }], {baseline: prev}), {
    'package.json': JSON.stringify({packageManager: 'pnpm@9.0.0', engines: {node: '>=22'}}),
    '.github/workflows/ci.yml': 'runs-on: ubuntu-latest\nnode-version: 22',
    'src/App.ts': "import {Button} from './Button';\nexport const App = Button;",
    'src/button.ts': 'export const Button = () => null;',
  });
  const shared = await exportReport(raw, prev);
  shared.testObservationsTruncated = true;
  shared.validation = {passed: true, note: '<script>bad</script>'};
  shared.repair = {applied: false, reason: '<img src=x onerror=alert(1)>'};

  const html = htmlReport(shared);
  assert.match(html, /Observed test outcomes/);
  assert.match(html, /badge-passed">passed<\/span>/);
  assert.match(html, /observation limit was reached/i);
  assert.match(html, /Changed observations across runs/);
  assert.match(html, /test_qty.*failed \(run-a\.log:1\) → passed \(run-b\.log:1\)/);
  assert.match(html, /Project context/);
  assert.match(html, /pnpm@9\.0\.0/);
  assert.match(html, /&gt;=22/);
  assert.match(html, /\.github\/workflows\/ci\.yml/);
  assert.match(html, /Likely cause/);
  assert.match(html, /src\/button\.ts/);
  assert.match(html, /<h2>Validation<\/h2>/);
  assert.match(html, /<h2>Repair<\/h2>/);
  assert.doesNotMatch(html, /<script|<img/);
  assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/i);
  assert.match(html, /&lt;script&gt;bad&lt;\/script&gt;/);
});

test('htmlReport localizes to pt-BR and handles top limits, flat fallback and empty reports', async () => {
  const before = await exportReport(analyze([{name: 'a.log', text: 'ENOSPC'}], {lang: 'pt-BR'}));
  const after = await exportReport(analyze([{name: 'b.log', text: sampleLog}], {lang: 'pt-BR'}), before);

  const ptHtml = htmlReport(after, {top: 1});
  assert.ok(ptHtml.startsWith('<!doctype html>\n<html lang="pt-BR">'));
  assert.match(ptHtml, /<title>CIFuse — relatório de falhas<\/title>/);
  assert.match(ptHtml, /Comparação de assinaturas/);
  assert.match(ptHtml, />Novas<\/th><th scope="col" class="num">Resolvidas<\/th><th scope="col" class="num">Inalteradas<\/th>/);
  assert.match(ptHtml, /badge-new">Novo<\/span>/);
  assert.match(ptHtml, /\+1 grupo oculto/);
  assert.match(ptHtml, /Gerado offline pelo CIFuse/);

  // Invalid top values throw RangeError, matching other formatters.
  for (const bad of [0, -1, 1.5, '2']) {
    assert.throws(() => htmlReport(after, {top: bad}), RangeError);
  }

  // Flat-findings fallback when errorGroups is absent.
  const flat = {...after, lang: 'en'};
  delete flat.errorGroups;
  const flatHtml = htmlReport(flat, {top: 1});
  assert.match(flatHtml, /class="error-group"/);
  assert.match(flatHtml, /\+1 more group hidden/);

  // Empty report renders a clear notice instead of claiming success.
  const emptyEn = await exportReport(analyze([{name: 'ok.log', text: 'all green'}]));
  assert.match(htmlReport(emptyEn), /No known failure patterns found/);
  const emptyPt = await exportReport(analyze([{name: 'ok.log', text: 'tudo certo'}], {lang: 'pt-BR'}));
  assert.match(htmlReport(emptyPt), /Nenhum padrão conhecido encontrado/);
});
