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
    'language', 'log', 'files', 'log-drop-zone', 'baseline', 'clear-baseline', 'code-files',
    'code-count', 'analyze', 'state', 'results', 'json', 'markdown', 'clear',
    'sample', 'copy-command', 'export-status',
  ];
  const elements = new Map();
  const dropHintMatch = html.match(/<span data-i18n="dropLogs">([^<]*)<\/span>/);
  const dropHint = dropHintMatch ? createElement('span', '', {'data-i18n':'dropLogs'}) : null;
  if(dropHint)dropHint.innerHTML=dropHintMatch[1];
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
    querySelectorAll(selector) {
      return selector==='[data-i18n]'&&dropHint?[dropHint]:[];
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
    dropHint,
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

const logFile=(name,text)=>{
  const bytes=new TextEncoder().encode(text);
  return {name,size:bytes.length,arrayBuffer:async()=>bytes.buffer};
};
const fileDrop=(files)=>{
  const event={dataTransfer:{files,types:['Files'],dropEffect:'none'},prevented:false,preventDefault(){this.prevented=true;}};
  return event;
};
test('workbench drop zone and file picker intake preserve log names and local report evidence', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  assert.match(wb.html,/id="log-drop-zone"/);
  assert.match(wb.html,/accept="\.log,\.txt"/);
  const zone=wb.elements.get('log-drop-zone'),picker=wb.elements.get('files');
  const first=logFile('job.log','npm error code ERESOLVE'),second=logFile('steps.TXT','Error: connect ECONNREFUSED 127.0.0.1:5432');
  const over=fileDrop([first,second]);
  zone.ondragover(over);
  assert.equal(over.prevented,true);
  assert.equal(over.dataTransfer.dropEffect,'copy');
  assert.equal(zone.dataset.dragging,'true');
  zone.ondragleave();
  assert.equal(zone.dataset.dragging,'false');
  picker.value='previous';
  const drop=fileDrop([first,second]);
  await zone.ondrop(drop);
  assert.equal(drop.prevented,true);
  assert.equal(picker.value,'');
  assert.equal(zone.dataset.dragging,'false');
  assert.match(wb.elements.get('log').value,/--- job\.log ---/);
  await wb.elements.get('analyze').onclick();
  wb.elements.get('json').onclick();
  const dropped=JSON.parse(wb.blobs.at(-1).parts[0]);
  assert.equal(dropped.summary.files,2);
  assert.deepEqual(dropped.errorGroups.flatMap(g=>g.files.map(f=>f.path)),['job.log','steps.TXT']);
  picker.files=[first,second];
  await picker.onchange();
  await wb.elements.get('analyze').onclick();
  wb.elements.get('json').onclick();
  assert.deepEqual(JSON.parse(wb.blobs.at(-1).parts[0]),dropped);
  assert.equal(wb.dropHint.innerHTML,'Drop .log or .txt files here');
  await wb.elements.get('language').onclick();
  assert.equal(wb.dropHint.innerHTML,'Solte arquivos .log ou .txt aqui');
  await wb.elements.get('language').onclick();
  assert.equal(wb.dropHint.innerHTML,'Drop .log or .txt files here');
});
test('workbench rejects unsupported or oversized drops before reading files, with localized errors', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const zone=wb.elements.get('log-drop-zone');
  let reads=0;
  const bad={name:'not-a-log.zip',size:1,arrayBuffer:async()=>{reads++;return new ArrayBuffer(1);}};
  await zone.ondrop(fileDrop([bad]));
  assert.equal(reads,0);
  assert.match(wb.elements.get('results').textContent,/\.log.*\.txt/);
  await wb.elements.get('language').onclick();
  await zone.ondrop(fileDrop([{...bad,name:'huge.log',size:6*1024*1024}]));
  assert.equal(reads,0);
  assert.match(wb.elements.get('results').textContent,/Máximo de 100 arquivos/);
  const picker=wb.elements.get('files');
  picker.files=[bad];
  await picker.onchange();
  assert.equal(reads,0);
  assert.match(wb.elements.get('results').textContent,/Escolha arquivos/);
  await zone.ondrop(fileDrop(Array.from({length:101},(_,i)=>({...bad,name:`file-${i}.log`}))));
  assert.equal(reads,0);
  assert.match(wb.elements.get('results').textContent,/Máximo de 100 arquivos/);
});
test('workbench ignores an older pending drop after a user selects another input', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const zone=wb.elements.get('log-drop-zone');
  let resolveRead;
  const slow={name:'slow.log',size:1,arrayBuffer:()=>new Promise(resolve=>{resolveRead=resolve;})};
  const pending=zone.ondrop(fileDrop([slow]));
  const log=wb.elements.get('log');
  log.value='manually pasted';
  log.oninput();
  resolveRead(new TextEncoder().encode('old').buffer);
  await pending;
  assert.equal(log.value,'manually pasted');
  assert.equal(wb.elements.get('state').textContent,'Ready');
  assert.match(wb.elements.get('results').textContent,/Analyze log/);
  const textDrag={dataTransfer:{files:[],types:['text/plain']},prevented:false,preventDefault(){this.prevented=true;}};
  zone.ondragover(textDrag);
  assert.equal(textDrag.prevented,false);
});

test('replacing a log clears old rendered evidence during loading and in the ready state', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const zone=wb.elements.get('log-drop-zone'),picker=wb.elements.get('files');
  const results=wb.elements.get('results'),state=wb.elements.get('state');
  await wb.elements.get('sample').onclick();
  assert.equal(state.textContent,'Analysis complete');
  const previous=results.children.slice();
  let resolveRead;
  const next={name:'next.log',size:1,arrayBuffer:()=>new Promise(resolve=>{resolveRead=resolve;})};
  const pending=zone.ondrop(fileDrop([next]));
  assert.equal(state.textContent,'Loading logs');
  assert.match(results.textContent,/Loading log files/);
  assert.ok(previous.every(node=>!results.children.includes(node)));
  wb.elements.get('json').onclick();
  assert.equal(wb.downloads.length,0);
  await wb.elements.get('analyze').onclick();
  assert.equal(state.textContent,'Loading logs');
  assert.match(results.textContent,/Loading log files/);
  await wb.elements.get('language').onclick();
  assert.equal(state.textContent,'Carregando logs');
  assert.match(results.textContent,/Carregando arquivos/);
  resolveRead(new TextEncoder().encode('npm error code ERESOLVE').buffer);
  await pending;
  assert.equal(state.textContent,'Pronto');
  assert.match(results.textContent,/Analisar log/);
  assert.ok(previous.every(node=>!results.children.includes(node)));
  // The same state transition applies to picker fallback, without auto-analysis.
  await wb.elements.get('analyze').onclick();
  assert.equal(state.textContent,'Análise concluída');
  picker.files=[logFile('later.txt','Error: connect ECONNREFUSED localhost:5432')];
  await picker.onchange();
  assert.equal(state.textContent,'Pronto');
  assert.match(results.textContent,/Analisar log/);
  await wb.elements.get('language').onclick();
  assert.equal(state.textContent,'Ready');
  assert.match(results.textContent,/Analyze log/);
  await wb.elements.get('analyze').onclick();
  assert.equal(state.textContent,'Analysis complete');
  assert.doesNotMatch(results.textContent,/Select Analyze log/);
});

test('clearing or loading the example supersedes pending drop and its loading notice', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const zone=wb.elements.get('log-drop-zone'),state=wb.elements.get('state'),results=wb.elements.get('results');
  for(const button of ['clear','sample']){
    let resolveRead;
    const pending=zone.ondrop(fileDrop([{name:'slow.txt',size:1,arrayBuffer:()=>new Promise(resolve=>{resolveRead=resolve;})}]));
    assert.equal(state.textContent,'Loading logs');
    await wb.elements.get(button).onclick();
    const nextState=state.textContent,nextInput=wb.elements.get('log').value,nextResults=results.children.slice();
    resolveRead(new TextEncoder().encode('stale').buffer);
    await pending;
    assert.equal(state.textContent,nextState);
    assert.equal(wb.elements.get('log').value,nextInput);
    assert.deepEqual(results.children,nextResults);
    assert.notEqual(nextState,'Loading logs');
  }
});
