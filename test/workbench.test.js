import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

function createElement(tag, id = '', attrs = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    id,
    attrs: {...attrs},
    children: [],
    className: attrs.class || '',
    textContent: '',
    innerHTML: '',
    value: '',
    hidden: Object.hasOwn(attrs, 'hidden'),
    open: false,
    files: [],
    dataset: {},
    style: {},
    onclick: null,
    oninput: null,
    onchange: null,
    setAttribute(name, val) {
      this.attrs[name] = String(val);
    },
    getAttribute(name) {
      return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = [...nodes];
      this.textContent = nodes.map(n => (typeof n === 'string' ? n : n.textContent)).join('');
    },
    focus() {
      this.ownerDocument.activeElement = this;
    },
    click() {
      this.ownerDocument.downloads.push({
        href: this.href,
        download: this.download,
      });
    },
  };
  if (attrs['data-i18n']) el.dataset.i18n = attrs['data-i18n'];
  return el;
}

let workbenchLoadId=0;
async function loadWorkbench() {
  const html = await readFile('site/index.html', 'utf8');
  const ids = [
    'language', 'log', 'files', 'baseline', 'clear-baseline', 'code-files',
    'code-count', 'analyze', 'state', 'results', 'json', 'markdown', 'clear',
    'sample', 'copy-command', 'export-status',
  ];
  const elements = new Map();
  const downloads = [];
  const blobs = [];
  const revoked = [];
  const doc = {
    documentElement: {lang: 'en'},
    title: '',
    activeElement: null,
    downloads,
    getElementById(id) {
      return elements.get(id) ?? null;
    },
    querySelector(selector) {
      if (selector === '.exports') return exportsEl;
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      const el = createElement(tag);
      el.ownerDocument = doc;
      return el;
    },
  };

  for (const id of ids) {
    if (id === 'export-status' && !html.includes('id="export-status"')) continue;
    const el = createElement(id === 'log' ? 'textarea' : 'div', id);
    el.ownerDocument = doc;
    elements.set(id, el);
  }
  const exportsEl = createElement('div', '', {class: 'exports', ...(html.includes('class="exports" hidden') ? {hidden: ''} : {})});
  exportsEl.ownerDocument = doc;

  const saved = {
    document: globalThis.document,
    URL: globalThis.URL,
    Blob: globalThis.Blob,
    setTimeout: globalThis.setTimeout,
  };
  globalThis.document = doc;
  globalThis.Blob = class MockBlob {
    constructor(parts, opts) {
      this.parts = parts;
      this.type = opts?.type;
      blobs.push(this);
    }
  };
  globalThis.URL = {
    createObjectURL(blob) {
      return `blob:mock/${blobs.indexOf(blob)}`;
    },
    revokeObjectURL(url) {
      revoked.push(url);
    },
  };
  globalThis.setTimeout = fn => {
    revoked.push(fn);
    return 0;
  };

  const contextUrl = pathToFileURL(resolve('src/context.js')).href;
  const engineUrl = pathToFileURL(resolve('src/engine.js')).href;
  const appSource = (await readFile('site/app.js', 'utf8'))
    .replace("'./src/context.js'", JSON.stringify(contextUrl))
    .replace("'./src/engine.js'", JSON.stringify(engineUrl));
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(appSource, 'utf8').toString('base64')}#${++workbenchLoadId}`;

  try {
    await import(moduleUrl);
  } finally {
    // Keep globals restored via returned cleanup helper.
  }

  return {
    html,
    doc,
    exportsEl,
    elements,
    downloads,
    blobs,
    cleanup() {
      globalThis.document = saved.document;
      globalThis.URL = saved.URL;
      globalThis.Blob = saved.Blob;
      globalThis.setTimeout = saved.setTimeout;
    },
  };
}

test('workbench keeps export controls reachable with a dedicated live status outside results', async () => {
  const html = await readFile('site/index.html', 'utf8');
  assert.doesNotMatch(html, /class="exports"[^>]*\bhidden\b/);
  const statusMatch = html.match(/<[^>]*\bid="export-status"[^>]*>/);
  assert.ok(statusMatch, 'expected #export-status element in site/index.html');
  assert.match(statusMatch[0], /\brole="status"/);
  assert.match(statusMatch[0], /\baria-live="polite"/);
  assert.match(statusMatch[0], /\baria-atomic="true"/);

  const resultsStart = html.indexOf('id="results"');
  const exportsStart = html.indexOf('class="exports"');
  const statusStart = html.indexOf('id="export-status"');
  assert.ok(resultsStart < exportsStart && exportsStart < statusStart,
    '#export-status should live outside #results so announcements do not re-read reports');
});

test('export buttons announce localized feedback, preserve focus, and leave results untouched', async t => {
  const wb = await loadWorkbench();
  t.after(() => wb.cleanup());

  const jsonBtn = wb.elements.get('json');
  const mdBtn = wb.elements.get('markdown');
  const langBtn = wb.elements.get('language');
  const sampleBtn = wb.elements.get('sample');
  const clearBtn = wb.elements.get('clear');
  const logEl = wb.elements.get('log');
  const resultsEl = wb.elements.get('results');
  const statusEl = wb.elements.get('export-status');
  assert.ok(statusEl, 'expected #export-status element');

  // Empty session (EN): clicking JSON gives a clear message and keeps focus.
  jsonBtn.focus();
  jsonBtn.onclick({currentTarget: jsonBtn});
  assert.equal(wb.downloads.length, 0);
  assert.equal(wb.doc.activeElement, jsonBtn);
  assert.match(statusEl.textContent, /no report/i);
  assert.equal(resultsEl.children.length, 0);

  // Switch to PT-BR: empty-state notice updates in place and Markdown gives PT-BR notice.
  langBtn.onclick();
  assert.match(statusEl.textContent, /nenhum relatório/i);
  mdBtn.focus();
  mdBtn.onclick({currentTarget: mdBtn});
  assert.equal(wb.downloads.length, 0);
  assert.equal(wb.doc.activeElement, mdBtn);
  assert.match(statusEl.textContent, /nenhum relatório/i);

  // Switch back to EN and analyze the sample log.
  langBtn.onclick();
  await sampleBtn.onclick();
  assert.equal(statusEl.textContent, '');
  const resultsSnapshot = resultsEl.children.slice();
  assert.ok(resultsSnapshot.length > 0, 'expected rendered report findings');

  // Successful JSON export request (EN).
  jsonBtn.onclick({currentTarget: jsonBtn});
  assert.equal(wb.downloads.length, 1);
  assert.equal(wb.downloads[0].download, 'cifuse-report.json');
  assert.equal(wb.blobs[0].type, 'application/json');
  assert.equal(wb.doc.activeElement, jsonBtn);
  assert.match(statusEl.textContent, /JSON.*cifuse-report\.json/i);
  assert.deepEqual(resultsEl.children, resultsSnapshot);

  // Successful Markdown export request (EN).
  mdBtn.onclick({currentTarget: mdBtn});
  assert.equal(wb.downloads.length, 2);
  assert.equal(wb.downloads[1].download, 'cifuse-report.md');
  assert.equal(wb.blobs[1].type, 'text/markdown');
  assert.equal(wb.doc.activeElement, mdBtn);
  assert.match(statusEl.textContent, /Markdown.*cifuse-report\.md/i);
  assert.deepEqual(resultsEl.children, resultsSnapshot);

  // Switch to PT-BR and export both formats.
  const localized = langBtn.onclick();
  jsonBtn.onclick({currentTarget: jsonBtn});
  assert.equal(wb.downloads.length, 2, "an in-progress report must not export the old result");
  await localized;
  assert.equal(statusEl.textContent, '');
  const ptSnapshot = resultsEl.children.slice();

  jsonBtn.onclick({currentTarget: jsonBtn});
  assert.equal(wb.doc.activeElement, jsonBtn);
  assert.match(statusEl.textContent, /download.*JSON.*cifuse-report\.json/i);
  assert.deepEqual(resultsEl.children, ptSnapshot);

  mdBtn.onclick({currentTarget: mdBtn});
  assert.equal(wb.doc.activeElement, mdBtn);
  assert.match(statusEl.textContent, /download.*Markdown.*cifuse-report\.md/i);
  assert.deepEqual(resultsEl.children, ptSnapshot);

  // Editing input clears stale export status and keeps export controls reachable.
  logEl.oninput();
  assert.equal(statusEl.textContent, '');
  assert.equal(wb.exportsEl.hidden, false);

  // After clearing session, export reports empty state again.
  await sampleBtn.onclick();
  jsonBtn.onclick({currentTarget: jsonBtn});
  assert.notEqual(statusEl.textContent, '');
  clearBtn.onclick();
  assert.equal(statusEl.textContent, '');
  assert.equal(wb.exportsEl.hidden, false);
  jsonBtn.onclick({currentTarget: jsonBtn});
  assert.equal(wb.doc.activeElement, jsonBtn);
  assert.match(statusEl.textContent, /nenhum relatório/i);
});

test('workbench displays separate named outcome changes and translates uncertainty', async t => {
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const {analyze,exportReport}=await import('../src/engine.js');
  const name='tests/test_cart.py::test_quantity';
  const baseline=await exportReport(analyze([{name:'previous.log',text:`FAILED ${name} - assert 3 == 2`} ]));
  const content=new TextEncoder().encode(JSON.stringify(baseline));
  const baselineInput=wb.elements.get('baseline');
  baselineInput.files=[{size:content.length,arrayBuffer:async()=>content.buffer}];
  await baselineInput.onchange();
  wb.elements.get('log').value=`${name} PASSED`;
  await wb.elements.get('analyze').onclick();
  const text=()=>wb.elements.get('results').children.map(n=>n.textContent).join('\n');
  assert.match(text(),/Changed observations across runs/);
  assert.match(text(),/test_quantity · failed \(previous\.log:1\) → passed \(pasted\.log:1\)/);
  assert.match(text(),/Reruns and investigation/);
  await wb.elements.get('language').onclick();
  assert.match(text(),/Observações alteradas entre execuções/);
  assert.match(text(),/falhou \(previous\.log:1\) → passou \(pasted\.log:1\)/);
});
