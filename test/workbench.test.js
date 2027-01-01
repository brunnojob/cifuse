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
async function loadWorkbench(options = {}) {
  const html = await readFile('site/index.html', 'utf8');
  const ids = [
    'language', 'log', 'files', 'log-drop-zone', 'baseline', 'baseline-log', 'baseline-drop-zone', 'baseline-files', 'clear-baseline', 'code-files',
    'code-count', 'analyze', 'state', 'results', 'json', 'markdown', 'html', 'copy-summary', 'share', 'clear',
    'sample', 'copy-command', 'export-status', 'sample-node', 'sample-npm', 'sample-typescript', 'sample-go', 'sample-pytest', 'sample-rust', 'sample-docker',
  ];
  const elements = new Map();
  const dropHintMatch = html.match(/<span data-i18n="dropLogs">([^<]*)<\/span>/);
  const dropHint = dropHintMatch ? createElement('span', '', {'data-i18n':'dropLogs'}) : null;
  if(dropHint)dropHint.innerHTML=dropHintMatch[1];
  const shareLabelMatch = html.match(/<button id="share" data-i18n="share">([^<]*)<\/button>/);
  const htmlLabelMatch = html.match(/<button id="html" data-i18n="exportHtml">([^<]*)<\/button>/);
  const htmlEl = htmlLabelMatch ? createElement('button', 'html', {'data-i18n':'exportHtml'}) : null;
  if(htmlEl)htmlEl.innerHTML=htmlLabelMatch[1];
  const copyLabelMatch = html.match(/<button id="copy-summary" data-i18n="copySummary">([^<]*)<\/button>/);
  const copyEl = copyLabelMatch ? createElement('button', '', {'data-i18n':'copySummary'}) : null;
  if(copyEl)copyEl.innerHTML=copyLabelMatch[1];
  const presetLabelMatch=html.match(/<[^>]+data-i18n="samplePresets"[^>]*>([^<]*)<\/[^>]+>/);
  const presetLabel=presetLabelMatch?createElement('span','',{'data-i18n':'samplePresets'}):null;
  if(presetLabel)presetLabel.innerHTML=presetLabelMatch[1];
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
      if (selector !== '[data-i18n]') return [];
      const shareEl = elements.get('share');
      return [dropHint, presetLabel, htmlEl, copyEl, shareEl].filter(Boolean);
    },
    createElement(tag) {
      const el = createElement(tag);
      el.ownerDocument = doc;
      return el;
    },
  };

  for (const id of ids) {
    if ((id === 'export-status' || id.startsWith('sample-')) && !html.includes('id="'+id+'"')) continue;
    const el = createElement(id === 'log' ? 'textarea' : 'div', id);
    if (id === 'share' && shareLabelMatch) { el.dataset.i18n='share'; el.innerHTML=shareLabelMatch[1]; }
    if (id === 'html' && htmlLabelMatch) { el.dataset.i18n='exportHtml'; el.innerHTML=htmlLabelMatch[1]; htmlEl.ownerDocument=doc; }
    if (id === 'copy-summary' && copyLabelMatch) { el.dataset.i18n='copySummary'; el.innerHTML=copyLabelMatch[1]; copyEl.ownerDocument=doc; }
    el.ownerDocument = doc;
    elements.set(id, el);
  }
  if(htmlEl && elements.has('html')) elements.set('html', htmlEl);
  if(copyEl && elements.has('copy-summary')) elements.set('copy-summary', copyEl);
  const exportsEl = createElement('div', '', {class: 'exports', ...(html.includes('class="exports" hidden') ? {hidden: ''} : {})});
  exportsEl.ownerDocument = doc;

  const saved = {
    document: globalThis.document,
    URL: globalThis.URL,
    Blob: globalThis.Blob,
    setTimeout: globalThis.setTimeout,
    location: Object.getOwnPropertyDescriptor(globalThis, 'location'),
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    CompressionStream: Object.getOwnPropertyDescriptor(globalThis, 'CompressionStream'),
    DecompressionStream: Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream'),
  };
  const setGlobal = (key, value) => Object.defineProperty(globalThis, key, {configurable: true, writable: true, value});
  const restoreGlobal = (key, desc) => {
    if (desc) Object.defineProperty(globalThis, key, desc);
    else delete globalThis[key];
  };
  globalThis.document = doc;
  globalThis.Blob = class MockBlob {
    constructor(parts, opts) {
      this.parts = parts;
      this.type = opts?.type;
      blobs.push(this);
    }
    stream() {
      const parts = this.parts;
      return new ReadableStream({
        async start(controller) {
          for (const part of parts) {
            if (typeof part === 'string') controller.enqueue(new TextEncoder().encode(part));
            else if (part instanceof Uint8Array) controller.enqueue(part);
            else if (part instanceof ArrayBuffer) controller.enqueue(new Uint8Array(part));
            else if (ArrayBuffer.isView(part)) controller.enqueue(new Uint8Array(part.buffer, part.byteOffset, part.byteLength));
          }
          controller.close();
        },
      });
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
  if (Object.hasOwn(options, 'location')) setGlobal('location', options.location);
  if (Object.hasOwn(options, 'navigator')) setGlobal('navigator', options.navigator);
  if (Object.hasOwn(options, 'CompressionStream')) setGlobal('CompressionStream', options.CompressionStream);
  if (Object.hasOwn(options, 'DecompressionStream')) setGlobal('DecompressionStream', options.DecompressionStream);

  const contextUrl = pathToFileURL(resolve('src/context.js')).href;
  const engineUrl = pathToFileURL(resolve('src/engine.js')).href;
  const appSource = (await readFile('site/app.js', 'utf8'))
    .replace("'./src/context.js'", JSON.stringify(contextUrl))
    .replace("'./src/engine.js'", JSON.stringify(engineUrl))
    .replace("'./src/tools.js'", JSON.stringify(pathToFileURL(resolve('src/tools.js')).href));
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(appSource, 'utf8').toString('base64')}#${++workbenchLoadId}`;

  try {
    await import(moduleUrl);
  } finally {
    // Keep globals restored via returned cleanup helper.
  }

  return {
    html,
    dropHint,
    presetLabel,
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
      restoreGlobal('location', saved.location);
      restoreGlobal('navigator', saved.navigator);
      restoreGlobal('CompressionStream', saved.CompressionStream);
      restoreGlobal('DecompressionStream', saved.DecompressionStream);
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

test('tool chips filter a mixed log, keep counts and follow the language', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const results=wb.elements.get('results');
  const bar=()=>results.children.find(n=>n.className==='tool-filter');
  const labels=()=>bar().children.map(n=>n.textContent);
  const pressed=()=>bar().children.filter(n=>n.getAttribute('aria-pressed')==='true').map(n=>n.textContent);
  const visible=()=>results.children.filter(n=>n.className==='error-group'&&!n.hidden)
    .flatMap(group=>group.children.filter(n=>n.className==='file-group'&&!n.hidden)
      .map(file=>`${file.children[0].children.map(n=>n.textContent).join(' ')} of ${group.children[0].children[1].textContent}`));
  wb.elements.get('log').value=[
    "src/api.ts(1,2): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/api.ts(1,2): error TS2322: Type 'string' is not assignable to type 'number'.",
    'FAILED tests/test_cart.py::test_quantity - assert 3 == 2',
    'FAIL tests/auth.test.ts',
    'error[E0308]: mismatched types',
    ' --> src/main.rs:4:5',
    '[ERROR] COMPILATION ERROR :',
    'main.go:7:2: error: undefined name',
    'Error: connect ECONNREFUSED 127.0.0.1:5432',
  ].join('\n');
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(labels(),['All (8)','Maven (1)','Cargo (1)','Python (1)','Go (1)','Node (3)','Other (1)']);
  assert.deepEqual(pressed(),['All (8)']);
  assert.equal(bar().getAttribute('role'),'group');
  assert.ok(bar().children.every(n=>n.tagName==='BUTTON'));
  const all=visible();

  // The failed tests of both tools share a group, so its count follows the filter.
  bar().children.find(n=>n.textContent==='Node (3)').onclick();
  assert.deepEqual(pressed(),['Node (3)']);
  assert.deepEqual(visible(),['Source file: src/api.ts ×2 of ×2','Source file: tests/auth.test.ts ×1 of ×1']);
  await wb.elements.get('language').onclick();
  assert.deepEqual(pressed(),['Node (3)']);
  assert.equal(labels()[0],'Todas (8)');
  assert.equal(labels().at(-1),'Outras (1)');
  assert.equal(bar().getAttribute('aria-label'),'Filtrar por ferramenta');
  await wb.elements.get('language').onclick();
  bar().children[0].onclick();
  assert.deepEqual(visible(),all);

  // A new analysis starts unfiltered, and one tool needs no chips.
  bar().children[1].onclick();
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(pressed(),['All (8)']);
  wb.elements.get('log').value='FAIL tests/auth.test.ts';
  await wb.elements.get('analyze').onclick();
  assert.equal(bar(),undefined);
});

test('tool chips count bundler errors as Node, also in style sheets',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  wb.elements.get('log').value='✘ [ERROR] Unexpected "}"\n\n    src/app.css:1:2:\n\nerror[E0308]: mismatched types\n --> src/main.rs:4:5';
  await wb.elements.get('analyze').onclick();
  const bar=wb.elements.get('results').children.find(n=>n.className==='tool-filter');
  assert.deepEqual(bar.children.map(n=>n.textContent),['All (2)','Cargo (1)','Node (1)']);
});

test('tool filters prioritize source files over tool names elsewhere in diagnostics', async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  wb.elements.get('log').value=[
    'src/maven/task.ts(1,2): error TS2322: Expected the Maven setting to be a string',
    'tasks/node/health.go:7:2: error: undefined name',
    '[ERROR] COMPILATION ERROR :',
  ].join('\n');
  await wb.elements.get('analyze').onclick();
  const bar=wb.elements.get('results').children.find(node=>node.className==='tool-filter');
  assert.deepEqual(bar.children.map(node=>node.textContent),['All (3)','Maven (1)','Go (1)','Node (1)']);
});

async function compressShareHash(value) {
  const raw = new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  const b64 = Buffer.from(compressed).toString('base64').replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return `#report=v1.${b64}`;
}

test('workbench share link encodes sanitized report and restores view in EN and PT-BR', async t => {
  const copied = [];
  const wb = await loadWorkbench({
    location: {origin: 'https://example.test', pathname: '/cifuse/', search: '?private=local-fake', hash: ''},
    navigator: {clipboard: {writeText: async text => { copied.push(text); }}},
  });
  t.after(() => wb.cleanup());

  assert.match(wb.html, /<button id="share" data-i18n="share">Copy share link<\/button>/);
  const shareBtn = wb.elements.get('share');
  const statusEl = wb.elements.get('export-status');
  const langBtn = wb.elements.get('language');
  const resultsEl = wb.elements.get('results');

  // Empty session notice in EN and PT-BR preserves focus.
  shareBtn.focus();
  await shareBtn.onclick({currentTarget: shareBtn});
  assert.equal(copied.length, 0);
  assert.equal(wb.doc.activeElement, shareBtn);
  assert.match(statusEl.textContent, /no report/i);

  langBtn.onclick();
  assert.equal(shareBtn.innerHTML, 'Copiar link');
  assert.match(statusEl.textContent, /nenhum relatório/i);

  // Share a PT-BR report with a fake secret in raw log text; hash must carry sanitized state only.
  wb.elements.get('log').value = [
    "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
    'Error: connect ECONNREFUSED 127.0.0.1:5432 TOKEN=topSecretValue',
  ].join('\n');
  await wb.elements.get('analyze').onclick();
  const originalGroups = resultsEl.children.filter(n => n.className === 'error-group').length;
  assert.ok(originalGroups > 0);
  wb.elements.get('json').onclick();
  const exported = JSON.parse(wb.blobs.at(-1).parts[0]);

  await shareBtn.onclick({currentTarget: shareBtn});
  assert.equal(copied.length, 1);
  assert.ok(copied[0].startsWith('https://example.test/cifuse/#report=v1.'));
  assert.equal(wb.doc.activeElement, shareBtn);
  assert.match(statusEl.textContent, /link compartilhado copiado/i);
  assert.doesNotMatch(copied[0], /topSecretValue|ECONNREFUSED/);

  // Restore into a fresh workbench instance via the URL hash.
  const hash = copied[0].slice(copied[0].indexOf('#'));
  const restored = await loadWorkbench({
    location: {origin: 'https://example.test', pathname: '/cifuse/', search: '', hash},
  });
  t.after(() => restored.cleanup());

  assert.equal(restored.doc.documentElement.lang, 'pt-BR');
  assert.equal(restored.elements.get('state').textContent, 'Análise concluída');
  assert.match(restored.elements.get('export-status').textContent, /relatório sanitizado restaurado/i);
  assert.equal(restored.elements.get('results').children.filter(n => n.className === 'error-group').length, originalGroups);
  assert.doesNotMatch(restored.elements.get('results').textContent, /topSecretValue/);

  // A signature copied from JSON should locate the same group in either view.
  for (const view of [wb, restored]) {
    const results = view.elements.get('results');
    const search = results.children.find(el => el.className === 'group-search');
    const visible = () => results.children.filter(el => el.className === 'error-group' && !el.hidden);
    search.value = exported.findings[0].signature;
    search.oninput();
    assert.equal(visible().length, 1);
    assert.match(visible()[0].children[0].children[0].textContent, /TS2322/);
    search.value = 'sha256:missing';
    search.oninput();
    assert.equal(visible().length, 0);
    search.value = '';
    search.oninput();
    assert.equal(visible().length, originalGroups);
  }

  // Switching language on a restored report re-renders cleanly without requiring raw log input.
  await restored.elements.get('language').onclick();
  assert.equal(restored.doc.documentElement.lang, 'en');
  assert.equal(restored.elements.get('state').textContent, 'Analysis complete');
  assert.match(restored.elements.get('export-status').textContent, /restored sanitized report/i);
  assert.equal(restored.elements.get('results').children.filter(n => n.className === 'error-group').length, originalGroups);

  // Exporting restored report yields the same sanitized JSON.
  restored.elements.get('json').onclick();
  assert.deepEqual(JSON.parse(restored.blobs.at(-1).parts[0]), exported);

  // Baseline changes must not crash, overwrite, or display undefined deltas on a restored share-only report.
  const baselineBytes = new TextEncoder().encode(JSON.stringify(exported));
  restored.elements.get('baseline').files = [{size: baselineBytes.length, arrayBuffer: async () => baselineBytes.buffer}];
  await restored.elements.get('baseline').onchange();
  assert.equal(restored.elements.get('state').textContent, 'Analysis complete');
  await restored.elements.get('language').onclick();
  assert.equal(restored.doc.documentElement.lang, 'pt-BR');
  assert.equal(restored.elements.get('state').textContent, 'Análise concluída');
  assert.doesNotMatch(restored.elements.get('results').textContent, /undefined|assinaturas resolvidas|novos/i);
  await restored.elements.get('clear-baseline').onclick();
  assert.equal(restored.elements.get('state').textContent, 'Análise concluída');
});

test('workbench share link enforces size limits, rejects invalid hashes, and handles unavailable APIs', async t => {
  const copied = [];
  const wb = await loadWorkbench({
    location: {origin: 'https://example.test', pathname: '/cifuse/', search: '', hash: ''},
    navigator: {clipboard: {writeText: async text => { copied.push(text); }}},
  });
  t.after(() => wb.cleanup());

  // Build a log with enough distinct signatures that the compressed report exceeds the hash limit.
  wb.elements.get('log').value = Array.from({length: 140}, (_, i) =>
    `src/module-${i}-${(i * 2654435761 >>> 0).toString(36)}.ts(${i + 1},1): error TS${1000 + i}: msg`
  ).join('\n');
  await wb.elements.get('analyze').onclick();
  await wb.elements.get('share').onclick();
  assert.equal(copied.length, 0);
  assert.match(wb.elements.get('export-status').textContent, /too large for a share link/i);
  await wb.elements.get('language').onclick();
  await wb.elements.get('share').onclick();
  assert.equal(copied.length, 0);
  assert.match(wb.elements.get('export-status').textContent, /grande demais para link compartilhado/i);

  // Clipboard denial falls back cleanly.
  const denied = await loadWorkbench({
    location: {origin: 'https://example.test', pathname: '/cifuse/', search: '', hash: ''},
    navigator: {clipboard: {writeText: async () => { throw Error('denied'); }}},
  });
  t.after(() => denied.cleanup());
  await denied.elements.get('sample').onclick();
  await denied.elements.get('share').onclick();
  assert.match(denied.elements.get('export-status').textContent, /could not copy the share link/i);

  // Missing CompressionStream reports localized unsupported status.
  const noCompress = await loadWorkbench({
    location: {origin: 'https://example.test', pathname: '/cifuse/', search: '', hash: ''},
    CompressionStream: undefined,
  });
  await noCompress.elements.get('sample').onclick();
  await noCompress.elements.get('share').onclick();
  assert.match(noCompress.elements.get('export-status').textContent, /CompressionStream/i);
  noCompress.cleanup();

  // Invalid, oversized, wrong-version, prototype-polluting, and malformed hashes are rejected.
  const badHashes = [
    '#report=v2.abc',
    '#report=v1.' + 'A'.repeat(8200),
    '#report=v1.!!!',
    await compressShareHash('{"__proto__":{"polluted":true},"schemaVersion":1,"summary":{"groups":0,"signals":0,"lines":0},"findings":[],"errorGroups":[]}'),
    await compressShareHash({
      schemaVersion: 1,
      summary: {groups: 1, signals: 1, lines: 1},
      findings: [{signature: 's', title: 't', hint: 'h', evidence: 'e', count: 1, locations: []}],
      errorGroups: [{title: 'g', count: 1, files: [{path: 'a.log', kind: 'log', count: 1, findings: [{signature: 's', count: 1, locationIndexes: []}]}]}],
    }),
  ];
  for (const hash of badHashes) {
    const bad = await loadWorkbench({
      location: {origin: 'https://example.test', pathname: '/cifuse/', search: '', hash},
    });
    assert.equal(bad.elements.get('state').textContent, 'Input error', `expected error for ${hash.slice(0, 30)}`);
    assert.match(bad.elements.get('export-status').textContent, /invalid or oversized/i);
    assert.equal(({}).polluted, undefined);
    bad.cleanup();
  }
});

test('sample preset buttons analyze immediately without a log file and retain localized controls',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const cases=[
    ['node','ERR_MODULE_NOT_FOUND','missing-module'],
    ['npm','npm error code ERESOLVE','dependency-conflict'],
    ['typescript','error TS2322','type-error'],
    ['go','demo/queue','timeout'],
    ['pytest','tests/test_cart.py::test_quantity','test-failure'],
    ['rust','error[E0308]','type-error'],
    ['docker','[builder 3/4] RUN npm ci','docker-build']
  ];
  assert.equal(wb.presetLabel?.innerHTML,'Load a sample log');
  const log=wb.elements.get('log'),state=wb.elements.get('state'),json=wb.elements.get('json');
  for(const lang of ['en','pt-BR']){
    if(lang==='pt-BR')await wb.elements.get('language').onclick();
    for(const [key,marker,rule] of cases){
      const button=wb.elements.get('sample-'+key);
      assert.ok(button,'Missing '+key+' preset');
      button.focus();
      await button.onclick();
      assert.ok(log.value.includes(marker),key);
      assert.equal(state.textContent,lang==='en'?'Analysis complete':'Análise concluída');
      assert.equal(wb.doc.activeElement,button);
      json.onclick();
      const report=JSON.parse(wb.blobs.at(-1).parts[0]);
      assert.equal(report.lang,lang);
      assert.equal(report.summary.files,1);
      assert.ok(report.findings.some(f=>f.rule===rule),key);
      assert.ok(report.findings.every(f=>f.rule!=='generic-error'),key);
      assert.ok(report.findings.every(f=>f.title&&f.hint),key);
      assert.ok(report.findings.every(f=>f.locations.every(l=>l.file==='sample-'+key+'.log')));
      if(key==='typescript')assert.deepEqual(report.errorGroups.map(g=>[g.code,g.count]),[['TS2322',3],['TS2304',1]]);
      if(key==='npm')assert.deepEqual(report.errorGroups.map(g=>[g.code,g.count]),[['ERESOLVE',2]]);
    }
  }
  assert.equal(wb.presetLabel.innerHTML,'Carregar um log de exemplo');
  await wb.elements.get('sample').onclick();
  assert.match(log.value,/src\/api\.ts/);
});

test('a preset supersedes pending uploads and stale analysis, remains editable and follows a rapid language switch',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const zone=wb.elements.get('log-drop-zone'),log=wb.elements.get('log'),json=wb.elements.get('json');
  let finish;
  const pending=zone.ondrop(fileDrop([{name:'slow.log',size:1,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})}]));
  const first=wb.elements.get('sample-node');
  const second=wb.elements.get('sample-pytest');
  assert.ok(first&&second);
  const earlier=first.onclick(),later=second.onclick();
  const localized=wb.elements.get('language').onclick();
  await Promise.all([earlier,later,localized]);
  finish(new TextEncoder().encode('stale uploaded content').buffer);
  await pending;
  assert.match(log.value,/tests\/test_cart.py/);
  json.onclick();
  const report=JSON.parse(wb.blobs.at(-1).parts[0]);
  assert.equal(report.lang,'pt-BR');
  assert.ok(report.findings.every(f=>f.locations.every(l=>l.file==='sample-pytest.log')));
  log.value='ENOSPC';
  log.oninput();
  await wb.elements.get('analyze').onclick();
  json.onclick();
  const edit=JSON.parse(wb.blobs.at(-1).parts[0]);
  assert.equal(edit.findings[0].rule,'disk-full');
  assert.equal(edit.findings[0].locations[0].file,'pasted.log');
});

test('a pending baseline selected before a preset is applied to its completed report',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const {analyze,exportReport}=await import('../src/engine.js');
  const prior=await exportReport(analyze([{name:'before.log',text:'panic: test timed out after 30s\nFAIL    demo/queue    30.004s\nFAIL    demo/queue    30.007s'}]));
  const bytes=new TextEncoder().encode(JSON.stringify(prior));
  let finish;
  const baseline=wb.elements.get('baseline');
  baseline.files=[{size:bytes.length,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})}];
  const pending=baseline.onchange();
  const sample=wb.elements.get('sample-go').onclick();
  finish(bytes.buffer);
  await Promise.all([pending,sample]);
  wb.elements.get('json').onclick();
  const report=JSON.parse(wb.blobs.at(-1).parts[0]);
  assert.equal(report.summary.unchanged,prior.summary.groups);
  assert.equal(report.summary.new,0);
});

test('a source folder finishing during preset analysis is included in the completed report',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const bytes=new TextEncoder().encode(Array(30).fill('// sample').join('\n'));
  let finish;
  const picker=wb.elements.get('code-files');
  picker.files=[{name:'lib.rs',webkitRelativePath:'root/src/lib.rs',size:bytes.length,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})}];
  const pending=picker.onchange();
  const sample=wb.elements.get('sample-rust').onclick();
  finish(bytes.buffer);
  await Promise.all([pending,sample]);
  wb.elements.get('json').onclick();
  const report=JSON.parse(wb.blobs.at(-1).parts[0]);
  assert.equal(report.context.sourceFiles,1);
  assert.ok(report.findings.some(f=>f.codeLocations.some(l=>l.path==='src/lib.rs'&&l.verified)));
});

test('clearing a selected baseline while a preset is hashing produces an uncompared report',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const {analyze,exportReport}=await import('../src/engine.js');
  const prior=await exportReport(analyze([{name:'before.log',text:'ENOSPC'}]));
  const bytes=new TextEncoder().encode(JSON.stringify(prior));
  const baseline=wb.elements.get('baseline');
  baseline.files=[{size:bytes.length,arrayBuffer:async()=>bytes.buffer}];
  await baseline.onchange();
  const sample=wb.elements.get('sample-node').onclick();
  wb.elements.get('clear-baseline').onclick();
  await sample;
  wb.elements.get('json').onclick();
  const report=JSON.parse(wb.blobs.at(-1).parts[0]);
  assert.equal(report.summary.new,null);
  assert.equal(report.summary.resolved,null);
  assert.ok(report.findings.every(f=>f.status==='uncompared'));
});

test('a pending invalid optional input still reports its error without losing the selected sample',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const bytes=new TextEncoder().encode('invalid baseline');
  let finish;
  const baseline=wb.elements.get('baseline'),sampleBtn=wb.elements.get('sample-node');
  baseline.files=[{size:bytes.length,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})}];
  const pending=baseline.onchange(),sample=sampleBtn.onclick();
  finish(bytes.buffer);
  await Promise.all([pending,sample]);
  assert.equal(wb.elements.get('state').textContent,'Input error');
  assert.match(wb.elements.get('results').textContent,/Invalid baseline JSON/);
  assert.match(wb.elements.get('log').value,/ERR_MODULE_NOT_FOUND/);
  wb.elements.get('json').onclick();
  assert.equal(wb.downloads.length,0);
  await wb.elements.get('analyze').onclick();
  assert.equal(wb.elements.get('state').textContent,'Analysis complete');
  wb.elements.get('json').onclick();
  assert.equal(JSON.parse(wb.blobs.at(-1).parts[0]).findings[0].rule,'missing-module');
});

test('a failing optional source read keeps the sample editable and blocks stale export',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  let reject;
  const picker=wb.elements.get('code-files');
  picker.files=[{name:'lib.rs',webkitRelativePath:'root/src/lib.rs',size:1,arrayBuffer:()=>new Promise((_,r)=>{reject=r;})}];
  const pending=picker.onchange(),sample=wb.elements.get('sample-rust').onclick();
  reject(Error('source read failed'));
  await Promise.all([pending,sample]);
  assert.equal(wb.elements.get('state').textContent,'Input error');
  assert.match(wb.elements.get('results').textContent,/source read failed/);
  assert.match(wb.elements.get('log').value,/error\[E0308\]/);
  wb.elements.get('json').onclick();
  assert.equal(wb.downloads.length,0);
  await wb.elements.get('analyze').onclick();
  assert.equal(wb.elements.get('state').textContent,'Analysis complete');
  wb.elements.get('json').onclick();
  assert.equal(JSON.parse(wb.blobs.at(-1).parts[0]).context.sourceFiles,0);
});

const deepText=n=>typeof n==='string'?n:n.textContent+n.children.map(deepText).join(' ');
const comparisonOf=wb=>wb.elements.get('results').children.find(n=>n.className==='comparison');
const countsOf=wb=>comparisonOf(wb).children.find(n=>n.className==='comparison-counts').children.map(n=>n.textContent);
const rowsOf=wb=>comparisonOf(wb).children.find(n=>n.className==='comparison-rows').children[1].children[1].children
  .map(row=>row.children.map(cell=>deepText(cell).replace(/\s+/g,' ').trim()));
const before=[
  "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
  "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
  'Error: connect ECONNREFUSED 127.0.0.1:5432',
].join('\n');
const after=[
  "src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.",
  'npm error code ERESOLVE',
].join('\n');

test('a pasted baseline log is compared side by side with badges and counts in both languages',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  for(const id of ['baseline-log','baseline-drop-zone','baseline-files'])assert.match(wb.html,new RegExp(`id="${id}"`));
  const previous=wb.elements.get('baseline-log'),log=wb.elements.get('log');
  previous.value=before;previous.oninput();
  log.value=after;log.oninput();
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(countsOf(wb),['New 1','Fixed 1','Unchanged 1']);
  const rows=rowsOf(wb);
  assert.equal(rows.length,3);
  assert.match(rows[0][0],/^New .*npm error code ERESOLVE$/);
  assert.deepEqual(rows[0].slice(1),['absent','×1 pasted.log:2']);
  assert.match(rows[1][0],/^Fixed .*ECONNREFUSED 127\.0\.0\.1:5432$/);
  assert.deepEqual(rows[1].slice(1),['×1 baseline.log:3','absent']);
  assert.match(rows[2][0],/^Unchanged .*TS2322/);
  assert.deepEqual(rows[2].slice(1),['×2 baseline.log:1','×1 pasted.log:1']);
  // The failure groups below carry the same badges.
  const groups=wb.elements.get('results').children.filter(n=>n.className==='error-group');
  assert.deepEqual(groups.map(g=>g.children[0].children.slice(2).map(n=>n.textContent)).sort(),[['New'],['Unchanged']]);

  await wb.elements.get('language').onclick();
  assert.deepEqual(countsOf(wb),['Novo 1','Corrigido 1','Inalterado 1']);
  assert.match(deepText(comparisonOf(wb)),/Comparação com a referência.*Referência.*Atual.*ausente/);
  assert.doesNotMatch(deepText(comparisonOf(wb)),/Fixed|Unchanged|absent/);
  assert.match(previous.placeholder,/Cole aqui/);
});

test('a baseline log gives the same exported report as its JSON report',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const {analyze,exportReport}=await import('../src/engine.js');
  const exported=()=>{wb.elements.get('json').onclick();return JSON.parse(wb.blobs.at(-1).parts[0]);};
  wb.elements.get('baseline-files').files=[logFile('baseline.log',before)];
  await wb.elements.get('baseline-files').onchange();
  assert.match(wb.elements.get('baseline-log').value,/--- baseline\.log ---/);
  wb.elements.get('log').value=after;
  await wb.elements.get('analyze').onclick();
  const fromLog=exported();
  assert.deepEqual([fromLog.summary.new,fromLog.summary.resolved,fromLog.summary.unchanged],[1,1,1]);
  assert.doesNotMatch(JSON.stringify(fromLog),/ECONNREFUSED/);

  // Choosing the JSON report replaces the log and updates the shown report.
  const report=JSON.stringify(await exportReport(analyze([{name:'baseline.log',text:before}])));
  wb.elements.get('baseline').files=[logFile('report.json',report)];
  await wb.elements.get('baseline').onchange();
  assert.equal(wb.elements.get('baseline-log').value,'');
  assert.deepEqual(exported(),fromLog);
  const [,fixed]=rowsOf(wb);
  assert.match(fixed[0],/^Fixed \S/);
  assert.doesNotMatch(fixed[0],/ECONNREFUSED/);
  assert.deepEqual(fixed.slice(1),['×1 baseline.log:3','absent']);
});

test('a dropped baseline updates the shown comparison, and clearing it removes the comparison',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  wb.elements.get('log').value=after;
  await wb.elements.get('analyze').onclick();
  assert.equal(comparisonOf(wb),undefined);
  const zone=wb.elements.get('baseline-drop-zone');
  const drop=fileDrop([logFile('one.log',before),logFile('two.txt','npm error code ERESOLVE')]);
  zone.ondragover(drop);
  assert.equal(zone.dataset.dragging,'true');
  await zone.ondrop(drop);
  assert.equal(zone.dataset.dragging,'false');
  assert.deepEqual(countsOf(wb),['New 0','Fixed 1','Unchanged 2']);
  assert.equal(wb.elements.get('log').value,after);
  // An edited baseline is not compared until the next analysis.
  const previous=wb.elements.get('baseline-log');
  previous.value='ENOSPC';previous.oninput();
  assert.equal(comparisonOf(wb),undefined);
  assert.match(wb.elements.get('results').textContent,/Analyze log/);
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(countsOf(wb),['New 2','Fixed 1','Unchanged 0']);
  await wb.elements.get('clear-baseline').onclick();
  assert.equal(previous.value,'');
  assert.equal(comparisonOf(wb),undefined);
  assert.equal(wb.elements.get('state').textContent,'Analysis complete');
});

test('a baseline without failures marks everything as new, and a fixed build lists what it fixed',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const previous=wb.elements.get('baseline-log'),log=wb.elements.get('log');
  previous.value='all good';previous.oninput();
  log.value=after;log.oninput();
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(countsOf(wb),['New 2','Fixed 0','Unchanged 0']);
  previous.value=before;previous.oninput();
  log.value='all good';log.oninput();
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(countsOf(wb),['New 0','Fixed 2','Unchanged 0']);
  assert.equal(rowsOf(wb).length,2);
  previous.value='  ';previous.oninput();
  await wb.elements.get('analyze').onclick();
  assert.equal(comparisonOf(wb),undefined);
});

test('invalid baseline logs name the baseline, and older flat reports still get rows',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const previous=wb.elements.get('baseline-log'),results=wb.elements.get('results');
  wb.elements.get('log').value=after;
  previous.value='x'.repeat(20000);previous.oninput();
  await wb.elements.get('analyze').onclick();
  assert.match(results.textContent,/^Baseline log: Log exceeds line limits/);
  let reads=0;
  await wb.elements.get('baseline-drop-zone').ondrop(fileDrop([{name:'log.zip',size:1,arrayBuffer:async()=>{reads++;return new ArrayBuffer(1);}}]));
  assert.equal(reads,0);
  assert.match(results.textContent,/\.log.*\.txt/);

  const flat=JSON.stringify({schemaVersion:1,findings:[{signature:'disk-full:enospc'},{signature:'disk-full:enospc'}]});
  wb.elements.get('baseline').files=[logFile('old.json',flat)];
  await wb.elements.get('baseline').onchange();
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(countsOf(wb),['New 2','Fixed 1','Unchanged 0']);
  assert.deepEqual(rowsOf(wb)[2],['Fixed No details in the baseline report disk-full:enospc','present','absent']);
});

test('a slow baseline file does not replace a newer choice',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  let finish;
  const slow={name:'slow.log',size:1,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})};
  const previous=wb.elements.get('baseline-log');
  const pending=wb.elements.get('baseline-drop-zone').ondrop(fileDrop([slow]));
  previous.value='ENOSPC';previous.oninput();
  finish(new TextEncoder().encode('old').buffer);
  await pending;
  assert.equal(previous.value,'ENOSPC');
});

test('odd fields in a JSON baseline neither break the report nor inflate occurrences',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const load=async value=>{
    wb.elements.get('baseline').files=[logFile('odd.json',JSON.stringify(value))];
    await wb.elements.get('baseline').onchange();
  };
  const odd={toString:1,valueOf:1};
  wb.elements.get('log').value='ENOSPC';
  await load({schemaVersion:1,findings:[
    {signature:'x:y',title:'z'.repeat(5000),evidence:odd,count:-5,locations:[{file:'a.log',line:odd}]},
  ]});
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(rowsOf(wb)[1],[`Fixed ${'z'.repeat(300)} x:y`,'present','absent']);

  // Older versions stored several lines of one pytest failure.
  const lines=['=== FAILURES ===','___ test_total ___','    def test_total():','>       assert 3 == 2','E       assert 3 == 2',
    'tests/test_cart.py:5: AssertionError','=== short test summary info ===','FAILED tests/test_cart.py::test_total - assert 3 == 2'];
  const {signature}=await import('../src/engine.js');
  wb.elements.get('log').value=lines.join('\n');
  await load({schemaVersion:1,findings:lines.slice(5).filter(line=>!line.startsWith('=')).map(line=>({signature:signature('test-failure',line),count:1}))});
  await wb.elements.get('analyze').onclick();
  assert.deepEqual(countsOf(wb),['New 0','Fixed 0','Unchanged 1']);
  assert.equal(rowsOf(wb)[0][1],'present');

  wb.elements.get('baseline').value='bad.json';
  wb.elements.get('baseline').files=[logFile('bad.json','{')];
  await wb.elements.get('baseline').onchange();
  assert.equal(wb.elements.get('baseline').value,'');
});

test('the last chosen baseline wins, also while an analysis runs, and Clear session removes it',async t=>{
  const wb=await loadWorkbench();
  t.after(()=>wb.cleanup());
  const {analyze,exportReport}=await import('../src/engine.js');
  const previous=wb.elements.get('baseline-log'),report=wb.elements.get('baseline');
  const json=JSON.stringify(await exportReport(analyze([{name:'old.log',text:'ENOSPC'}])));
  const chooseReport=()=>{report.files=[logFile('old.json',json)];report.value='old.json';return report.onchange();};
  wb.elements.get('log').value=after;
  await chooseReport();
  await wb.elements.get('baseline-drop-zone').ondrop(fileDrop([logFile('empty.log','all good')]));
  assert.equal(report.value,'');
  await wb.elements.get('clear-baseline').onclick();
  await wb.elements.get('analyze').onclick();
  assert.equal(comparisonOf(wb),undefined);

  await chooseReport();
  previous.value=before;previous.oninput();
  assert.equal(report.value,'');
  previous.value='';previous.oninput();
  await wb.elements.get('analyze').onclick();
  assert.equal(comparisonOf(wb),undefined);

  const running=wb.elements.get('analyze').onclick();
  await Promise.all([running,wb.elements.get('baseline-drop-zone').ondrop(fileDrop([logFile('before.log',before)]))]);
  assert.deepEqual(countsOf(wb),['New 1','Fixed 1','Unchanged 1']);

  wb.elements.get('clear').onclick();
  assert.equal(previous.value,'');
  wb.elements.get('log').value=after;
  await wb.elements.get('analyze').onclick();
  assert.equal(comparisonOf(wb),undefined);
});

test('a restored shared report stays in place when a baseline log is pasted',async t=>{
  const {analyze,exportReport}=await import('../src/engine.js');
  const old=await exportReport(analyze([{name:'old.log',text:before}]));
  const hash=await compressShareHash(await exportReport(analyze([{name:'new.log',text:after}]),old));
  const wb=await loadWorkbench({location:{origin:'https://example.test',pathname:'/',search:'',hash}});
  t.after(()=>wb.cleanup());
  const previous=wb.elements.get('baseline-log');
  previous.value=before;previous.oninput();
  assert.equal(wb.elements.get('state').textContent,'Analysis complete');
  await wb.elements.get('language').onclick();
  assert.equal(comparisonOf(wb),undefined);
  assert.ok(wb.elements.get('results').children.some(n=>n.className==='error-group'));
});

test('workbench shortcuts navigate visible groups, focus search and clear both filters', async t => {
  const wb = await loadWorkbench();
  t.after(() => wb.cleanup());
  const {doc, elements} = wb;
  const press = (key, extra = {}) => {
    let handled = false;
    doc.onkeydown({key, target: doc.activeElement || doc, preventDefault() { handled = true; }, ...extra});
    return handled;
  };
  assert.equal(press('j'), false);
  elements.get('log').value = [
    'src/api.ts(1,2): error TS2322: Unexpected result',
    '[ERROR] COMPILATION ERROR :',
    'main.go:7:2: error: undefined name',
  ].join('\n');
  await elements.get('analyze').onclick();
  const results = elements.get('results');
  const groups = () => results.children.filter(el => el.className === 'error-group' && !el.hidden);
  const bar = results.children.find(el => el.className === 'tool-filter');
  const search = results.children.find(el => el.className === 'group-search');
  assert.equal(groups().length, 3);
  assert.equal(press('j'), true);
  assert.equal(doc.activeElement, groups()[0].children[0]);
  press('j');
  assert.equal(doc.activeElement, groups()[1].children[0]);
  press('k');
  assert.equal(doc.activeElement, groups()[0].children[0]);
  assert.equal(press('j', {ctrlKey:true}), false);
  assert.equal(press('/'), true);
  assert.equal(doc.activeElement, search);
  assert.equal(press('j'), false);
  search.value = 'TS2322';
  search.oninput();
  assert.equal(groups().length, 1);
  bar.children.find(chip => chip.textContent.startsWith('Go')).onclick();
  assert.equal(groups().length, 0);
  assert.equal(press('Escape'), true);
  assert.equal(search.value, '');
  assert.equal(groups().length, 3);
  assert.equal(bar.children[0].getAttribute('aria-pressed'), 'true');
  bar.children.find(chip => chip.textContent.startsWith('Go')).onclick();
  bar.children[0].focus();
  press('j');
  assert.equal(doc.activeElement, groups()[0].children[0]);
  elements.get('log').focus();
  for (const key of ['j', 'k', '/', 'Escape']) assert.equal(press(key), false);
  assert.equal(groups().length, 1);
  await elements.get('language').onclick();
  assert.equal(results.children.find(el => el.className === 'group-search').getAttribute('aria-label'), 'Filtrar grupos de falhas');
});

test('editing the analyzed log removes the old groups until the next analysis', async t => {
  const wb = await loadWorkbench();
  t.after(() => wb.cleanup());
  const log = wb.elements.get('log');
  const results = wb.elements.get('results');
  const state = wb.elements.get('state');
  const hasGroups = () => results.children.some(el => el.className === 'error-group');
  await wb.elements.get('sample').onclick();
  assert.ok(hasGroups());
  log.value = 'ENOSPC';
  log.oninput();
  assert.equal(hasGroups(), false);
  assert.equal(state.textContent, 'Ready');
  assert.match(results.textContent, /Analyze log/);
  await wb.elements.get('analyze').onclick();
  assert.ok(hasGroups());
  assert.equal(state.textContent, 'Analysis complete');
});

test('workbench copies a Markdown summary to the clipboard with localized feedback', async t => {
  const copied = [];
  const wb = await loadWorkbench({navigator: {clipboard: {writeText: async text => { copied.push(text); }}}});
  t.after(() => wb.cleanup());
  assert.match(wb.html, /<button id="copy-summary" data-i18n="copySummary">Copy summary<\/button>/);
  const btn = wb.elements.get('copy-summary');
  const statusEl = wb.elements.get('export-status');
  const resultsEl = wb.elements.get('results');

  // Empty session: notice and focus, no clipboard write.
  btn.focus();
  await btn.onclick({currentTarget: btn});
  assert.equal(copied.length, 0);
  assert.equal(wb.doc.activeElement, btn);
  assert.match(statusEl.textContent, /no report/i);

  wb.elements.get('log').value = 'src/api.ts(1,2): error TS2322: Unexpected result';
  await wb.elements.get('analyze').onclick();
  const snapshot = resultsEl.children.slice();
  await btn.onclick({currentTarget: btn});
  assert.equal(copied.length, 1);
  assert.match(copied[0], /^# CIFuse — failure report/);
  assert.match(copied[0], /TS2322/);
  assert.equal(wb.doc.activeElement, btn);
  assert.match(statusEl.textContent, /summary copied to clipboard/i);
  assert.deepEqual(resultsEl.children, snapshot);

  // Localized label and status in PT-BR.
  await wb.elements.get('language').onclick();
  assert.equal(btn.innerHTML, 'Copiar resumo');
  await btn.onclick({currentTarget: btn});
  assert.equal(copied.length, 2);
  assert.match(statusEl.textContent, /resumo em markdown copiado/i);

  // Clipboard API unavailable: message, focus kept, nothing thrown.
  const denied = await loadWorkbench({navigator: {}});
  t.after(() => denied.cleanup());
  denied.elements.get('log').value = 'src/api.ts(1,2): error TS2322: Unexpected result';
  await denied.elements.get('analyze').onclick();
  const dbtn = denied.elements.get('copy-summary');
  await dbtn.onclick({currentTarget: dbtn});
  assert.equal(denied.doc.activeElement, dbtn);
  assert.match(denied.elements.get('export-status').textContent, /could not copy the summary/i);
});

test('workbench exports a standalone escaped offline HTML report in EN and PT-BR', async t => {
  const wb = await loadWorkbench();
  t.after(() => wb.cleanup());

  assert.match(wb.html, /<button id="html" data-i18n="exportHtml">Export HTML<\/button>/);
  const htmlBtn = wb.elements.get('html');
  const langBtn = wb.elements.get('language');
  const statusEl = wb.elements.get('export-status');
  const resultsEl = wb.elements.get('results');

  // Empty session: localized feedback, focus preserved, no download.
  htmlBtn.focus();
  htmlBtn.onclick({currentTarget: htmlBtn});
  assert.equal(wb.downloads.length, 0);
  assert.equal(wb.doc.activeElement, htmlBtn);
  assert.match(statusEl.textContent, /no report/i);

  langBtn.onclick();
  assert.equal(htmlBtn.innerHTML, 'Exportar HTML');
  assert.match(statusEl.textContent, /nenhum relatório/i);

  // Switch back to EN, load a file with HTML-injection payloads and secrets, plus a baseline log.
  langBtn.onclick();
  assert.equal(htmlBtn.innerHTML, 'Export HTML');
  wb.elements.get('baseline-log').value = 'ENOSPC';
  wb.elements.get('baseline-log').oninput();
  const picker = wb.elements.get('files');
  picker.files = [logFile('ci-<script>alert(1)</script>.log', [
    'src/api.ts(12,7): error TS2322: <img src=x onerror=alert(1)> TOKEN=topSecretValue',
    'private-neighbor-line <svg/onload=alert(2)>',
  ].join('\n'))];
  await picker.onchange();
  await wb.elements.get('analyze').onclick();
  const snapshot = resultsEl.children.slice();

  htmlBtn.onclick({currentTarget: htmlBtn});
  assert.equal(wb.downloads.length, 1);
  assert.equal(wb.downloads[0].download, 'cifuse-report.html');
  assert.equal(wb.blobs[0].type, 'text/html;charset=utf-8');
  assert.equal(wb.doc.activeElement, htmlBtn);
  assert.match(statusEl.textContent, /HTML.*cifuse-report\.html/i);
  assert.deepEqual(resultsEl.children, snapshot);

  const enHtml = wb.blobs[0].parts[0];
  assert.ok(enHtml.startsWith('<!doctype html>\n<html lang="en">'));
  assert.match(enHtml, /script-src 'none'/);
  assert.doesNotMatch(enHtml, /<script|<img|<svg|onerror=|onload=|https?:\/\/|topSecretValue|private-neighbor-line/);
  assert.match(enHtml, /ci-&lt;script&gt;alert\(1\)&lt;\/script&gt;\.log/);
  assert.match(enHtml, /Signature comparison/);
  assert.match(enHtml, /TS2322/);

  // Switching language blocks stale download until localized re-analysis finishes, then exports PT-BR HTML.
  const localized = langBtn.onclick();
  htmlBtn.onclick({currentTarget: htmlBtn});
  assert.equal(wb.downloads.length, 1);
  await localized;
  htmlBtn.onclick({currentTarget: htmlBtn});
  assert.equal(wb.downloads.length, 2);
  assert.equal(wb.downloads[1].download, 'cifuse-report.html');
  assert.match(statusEl.textContent, /download.*HTML.*cifuse-report\.html/i);
  const ptHtml = wb.blobs[1].parts[0];
  assert.ok(ptHtml.startsWith('<!doctype html>\n<html lang="pt-BR">'));
  assert.match(ptHtml, /Comparação de assinaturas/);

  // Restored share-link reports can also be exported as standalone HTML.
  const {analyze, exportReport} = await import('../src/engine.js');
  const shared = await exportReport(analyze([{name: 'shared.log', text: 'npm error code ERESOLVE'}]));
  const hash = await compressShareHash(shared);
  const restored = await loadWorkbench({location: {origin: 'https://example.test', pathname: '/', search: '', hash}});
  t.after(() => restored.cleanup());
  restored.elements.get('html').onclick();
  assert.equal(restored.downloads.length, 1);
  assert.equal(restored.downloads[0].download, 'cifuse-report.html');
  assert.match(restored.blobs.at(-1).parts[0], /ERESOLVE/);
});

test('workbench stylesheet provides @media print rules for clean PDF exports', async () => {
  const css = await readFile('site/style.css', 'utf8');
  const printStart = css.indexOf('@media print{');
  assert.notEqual(printStart, -1, 'expected @media print block in site/style.css');
  const printBlock = css.slice(printStart);
  assert.match(printBlock, /background:#fff/);
  assert.match(printBlock, /color:#111/);
  assert.match(printBlock, /\.input-panel/);
  assert.match(printBlock, /\.exports/);
  assert.match(printBlock, /display:none!important/);
  assert.match(printBlock, /break-inside:avoid/);
});
