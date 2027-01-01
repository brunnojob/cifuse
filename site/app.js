import {tools,toolOf} from './src/tools.js';
import {enrich} from './src/context.js';
import {analyze,markdown,htmlReport,MAX_BYTES,exportReport,parseBaseline,baselineMatches} from './src/engine.js';
const $=id=>document.getElementById(id);
const translations={
source:'Código-fonte',eyebrow:'OPEN SOURCE / OFFLINE POR PRINCÍPIO',headline:'Menos tempo nos logs.<br><em>Mais entregas.</em>',intro:'Seu build falhou. Sua próxima hora não precisa.<br>Transforme logs extensos de CI em sinais agrupados, evidências exatas e um plano de investigação.',try:'Abrir bancada ↘',add:'Adicionar ao GitHub Actions →',trait1:'Sem chaves de API',trait2:'Sem upload de logs',trait3:'Sem dependências de execução',copy:'Copiar',workspace:'01 / BANCADA DE INVESTIGAÇÃO',worktitle:'Encontre por onde começar.',local:'● Processado no seu dispositivo',input:'Log de build',sample:'Carregar exemplo',share:'Copiar link',exportHtml:'Exportar HTML',copySummary:'Copiar resumo',samplePresets:'Carregar um log de exemplo',paste:'Cole seu log de build',dropLogs:'Solte arquivos .log ou .txt aqui',upload:'Escolher arquivos de log',limit:'5 MiB no total · até 100 arquivos',compare:'Comparar com uma execução anterior',baselineLog:'Log de referência',dropBaseline:'Solte arquivos .log ou .txt de referência aqui',uploadBaseline:'Escolher logs de referência',baseline:'Ou um relatório JSON anterior do CIFuse',clearBaseline:'Remover referência',analyze:'Analisar log →',privacy:'Os logs ficam na memória. Credenciais comuns são ocultadas nos relatórios, mas a proteção é parcial. Revise os arquivos antes de compartilhar.',report:'Relatório de investigação',ready:'Pronto',emptyTitle:'O sinal está aí.',empty:'Carregue o exemplo ou adicione um log para encontrar padrões de falha.',clear:'Limpar sessão',f1:'Evidências antes de suposições.',f1p:'Cada sinal indica arquivo e linha. As sugestões orientam a investigação; não comprovam a causa raiz.',f2:'Pare de ler o mesmo erro.',f2p:'Revise os erros por código e depois por arquivo. Compare dois logs, ou um log e um relatório JSON, para encontrar falhas novas e corrigidas.',f3:'Um motor. Três formas de usar.',f3p:'Navegador, CLI e GitHub Action reutilizável usam as mesmas regras determinísticas. Sem modelo, conta ou backend.',community:'DESENVOLVIDO ABERTAMENTE',contribute:'Seu erro de build também cabe aqui.',contributeP:'Melhore uma regra, contribua com um log sem dados sensíveis ou mostre onde o relatório deixou passar uma evidência.',issue:'Enviar feedback →',footer:'Feito para o momento depois do check vermelho.',codeUpload:'Pasta de código e configuração (opcional, local)',codeHelp:'Até 500 arquivos / 4 MiB; 128 KiB por arquivo. node_modules, dist e .git são ignorados. Testes e correções são executados pela CLI.',limits:'Escopo e limitações'};
const originals=new Map([...document.querySelectorAll('[data-i18n]')].map(el=>[el,el.innerHTML]));
let lang='en',sources=[],baseline,report,codeFiles={};
let toolFilter,sharedOnly=false;
// A baseline is either a CIFuse JSON report or a second log. comparison holds what the last run compared with.
let baselineLog,comparison;
let generation=0,logs=0,policies=0,code=0,shared,exportStatus,logLoadState;
const SHARE_PREFIX='#report=v1.';
const MAX_SHARE_HASH_CHARS=8192;
const MAX_SHARE_JSON_BYTES=256*1024;
const shareStatusMessages={
  empty:['No report to export. Analyze a log first.','Nenhum relatório para exportar. Analise um log primeiro.'],
  'copy-copied':['Markdown summary copied to clipboard.','Resumo em Markdown copiado para a área de transferência.'],
  'copy-clipboard':['Could not copy the summary automatically. Allow clipboard access and try again.','Não foi possível copiar o resumo automaticamente. Permita o acesso à área de transferência e tente novamente.'],
  'share-copied':['Share link copied to clipboard.','Link compartilhado copiado para a área de transferência.'],
  'share-too-large':[`Report is too large for a share link (limit: ${MAX_SHARE_HASH_CHARS} characters). Export JSON or Markdown instead.`,`Relatório grande demais para link compartilhado (limite: ${MAX_SHARE_HASH_CHARS} caracteres). Exporte JSON ou Markdown.`],
  'share-unsupported':['Share links require a browser with CompressionStream support.','Links compartilhados exigem um navegador com suporte a CompressionStream.'],
  'share-clipboard':['Could not copy the share link automatically. Allow clipboard access and try again.','Não foi possível copiar o link automaticamente. Permita o acesso à área de transferência e tente novamente.'],
  'share-restored':['Restored sanitized report from shared link.','Relatório sanitizado restaurado a partir do link compartilhado.'],
  'share-invalid':['Invalid or oversized share link.','Link compartilhado inválido ou grande demais.'],
};
function toBase64Url(bytes){
  let binary='';
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
function fromBase64Url(value){
  if(!value||!/^[A-Za-z0-9_-]+$/.test(value)||value.length%4===1)throw Error('Invalid base64url');
  const padded=value.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(value.length/4)*4,'=');
  const binary=atob(padded);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
async function readStreamBounded(stream,limit){
  const reader=stream.getReader();
  const chunks=[];
  let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>limit){await reader.cancel();throw Error('Share payload exceeds limit');}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const out=new Uint8Array(total);
  let offset=0;
  for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength;}
  return out;
}
async function encodeShareReport(data){
  if(typeof CompressionStream!=='function')throw Error('share-unsupported');
  const raw=new TextEncoder().encode(JSON.stringify(data));
  if(raw.byteLength>MAX_SHARE_JSON_BYTES)throw Error('share-too-large');
  const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const maxCompressed=Math.floor((MAX_SHARE_HASH_CHARS-SHARE_PREFIX.length)*3/4);
  let compressed;
  try{compressed=await readStreamBounded(stream,maxCompressed);}
  catch{throw Error('share-too-large');}
  const hash=SHARE_PREFIX+toBase64Url(compressed);
  if(hash.length>MAX_SHARE_HASH_CHARS)throw Error('share-too-large');
  return hash;
}
function isValidShareReport(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||value.schemaVersion!==1)return false;
  if(value.lang!==undefined&&value.lang!=='en'&&value.lang!=='pt-BR')return false;
  const s=value.summary;
  if(!s||typeof s!=='object'||![s.groups,s.signals,s.lines].every(n=>Number.isSafeInteger(n)&&n>=0))return false;
  if(!Array.isArray(value.findings)||value.findings.length>5000||!Array.isArray(value.errorGroups))return false;
  const sigs=new Map();
  for(const f of value.findings){
    if(!f||typeof f!=='object'||typeof f.signature!=='string'||!/^sha256:[a-f0-9]{64}$/.test(f.signature)||typeof f.title!=='string'||typeof f.hint!=='string'||f.evidence!==f.title||!Array.isArray(f.locations))return false;
    if(f.locations.some(l=>!l||typeof l!=='object'||typeof l.file!=='string'||!Number.isSafeInteger(l.line)||l.line<1||(l.context!==undefined&&(!Array.isArray(l.context)||l.context.length))))return false;
    if(f.codeLocations!==undefined&&(!Array.isArray(f.codeLocations)||f.codeLocations.some(l=>!l||typeof l!=='object'||typeof l.path!=='string'||!Number.isSafeInteger(l.line)||l.line<1||!Array.isArray(l.snippet)||l.snippet.length)))return false;
    if(f.codeDiagnostics!==undefined&&(!Array.isArray(f.codeDiagnostics)||f.codeDiagnostics.some(d=>!d||typeof d!=='object'||typeof d.path!=='string'||!Number.isSafeInteger(d.line)||typeof d.specifier!=='string'||!Array.isArray(d.candidates))))return false;
    if(f.diagnosis!==undefined&&(!f.diagnosis||typeof f.diagnosis!=='object'||!Array.isArray(f.diagnosis.checks)||!Array.isArray(f.diagnosis.evidence)||f.diagnosis.evidence.length!==1||f.diagnosis.evidence[0]!==f.title))return false;
    sigs.set(f.signature,f);
  }
  for(const g of value.errorGroups){
    if(!g||typeof g!=='object'||typeof g.title!=='string'||!Number.isSafeInteger(g.count)||g.count<0||!Array.isArray(g.files))return false;
    for(const file of g.files){
      if(!file||typeof file!=='object'||typeof file.path!=='string'||!Number.isSafeInteger(file.count)||file.count<0||!Array.isArray(file.findings))return false;
      for(const entry of file.findings){
        const finding=entry&&typeof entry==='object'?sigs.get(entry.signature):undefined;
        if(!finding||!Number.isSafeInteger(entry.count)||entry.count<0||!Array.isArray(entry.locationIndexes))return false;
        if(entry.locationIndexes.some(i=>!Number.isSafeInteger(i)||i<0||i>=finding.locations.length))return false;
        if(!entry.locationIndexes.length&&(!entry.firstLocation||typeof entry.firstLocation!=='object'||typeof entry.firstLocation.file!=='string'||!Number.isSafeInteger(entry.firstLocation.line)||entry.firstLocation.line<1))return false;
      }
    }
  }
  if(value.testObservations!==undefined&&(!Array.isArray(value.testObservations)||value.testObservations.some(o=>!o||typeof o!=='object'||typeof o.name!=='string')))return false;
  if(value.testChanges!==undefined&&(!Array.isArray(value.testChanges)||value.testChanges.some(c=>!c||typeof c!=='object'||typeof c.name!=='string'||!c.previousLocation||!c.currentLocation)))return false;
  return true;
}
async function decodeShareReport(hash){
  if(typeof DecompressionStream!=='function')throw Error('share-unsupported');
  if(!hash||!hash.startsWith(SHARE_PREFIX)||hash.length>MAX_SHARE_HASH_CHARS)throw Error('share-invalid');
  const compressed=fromBase64Url(hash.slice(SHARE_PREFIX.length));
  const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const raw=await readStreamBounded(stream,MAX_SHARE_JSON_BYTES);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const parsed=parseBaseline(text);
  if(!isValidShareReport(parsed))throw Error('share-invalid');
  return parsed;
}
const read=async file=>new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
function language(){document.documentElement.lang=lang;document.title=lang==='en'?'CIFuse · CI failure workbench':'CIFuse · Investigação de falhas de CI';for(const [el,original] of originals){el.innerHTML=lang==='en'?original:translations[el.dataset.i18n];}$('language').textContent=lang==='en'?'PT-BR':'EN';$('language').setAttribute('aria-label',lang==='en'?'Switch language to Brazilian Portuguese':'Mudar idioma para inglês');$('log').placeholder=lang==='en'?'Paste a CI log here…':'Cole um log de CI aqui…';$('baseline-log').placeholder=lang==='en'?'Paste the log of an earlier run here…':'Cole aqui o log de uma execução anterior…';if(report){if(sharedOnly){render();updateExportStatus();return;}return run();}if(logLoadState)showLogLoadState(logLoadState);updateExportStatus();}
$('language').onclick=()=>{lang=lang==='en'?'pt-BR':'en';return language();};
const t=(en,pt)=>lang==='en'?en:pt;
const node=(tag,text,className)=>{const el=document.createElement(tag);el.textContent=text;if(className)el.className=className;return el;};
const exportFormats={
  json:{label:'JSON',file:'cifuse-report.json',type:'application/json',render:data=>JSON.stringify(data,null,2)},
  markdown:{label:'Markdown',file:'cifuse-report.md',type:'text/markdown',render:data=>markdown(data)},
  html:{label:'HTML',file:'cifuse-report.html',type:'text/html;charset=utf-8',render:data=>htmlReport(data)},
};
function updateExportStatus(){const el=$('export-status');if(!exportStatus){el.textContent='';return;}const msg=shareStatusMessages[exportStatus];if(msg){el.textContent=t(msg[0],msg[1]);return;}const info=exportFormats[exportStatus];if(!info){el.textContent='';return;}el.textContent=t(`${info.label} report download requested (${info.file}).`,`Download do relatório ${info.label} solicitado (${info.file}).`);}
function setExportStatus(next){exportStatus=next;updateExportStatus();}
function error(e){logLoadState=undefined;sharedOnly=false;generation++;shared=undefined;$('results').replaceChildren(node('p',e.message,'error'));$('state').textContent=t('Input error','Erro de entrada');report=undefined;setExportStatus();}
async function run(){if(logLoadState==='loading')return;logLoadState=undefined;sharedOnly=false;const id=++generation;shared=undefined;setExportStatus();try{const input=sources.length?sources:[{name:'pasted.log',text:$('log').value}];if(!input.some(s=>s.text.trim()))throw Error(t('Add a log first.','Adicione um log primeiro.'));const selectedLog=baselineLog,selectedReport=baseline,selectedCode=codeFiles;
  const previous=selectedLog&&analyzeBaseline(selectedLog);
  const selectedBaseline=previous?await exportReport(previous):selectedReport;
  const current=enrich(analyze(input,{lang,baseline:selectedBaseline}),selectedCode);
  const next=await exportReport(current,selectedBaseline);
  if(id!==generation)return;
  // A preset starts hashing immediately. If locale or optional local inputs
  // changed while hashing, re-analyze the same log with the current selection.
  if(current.lang!==lang || selectedLog!==baselineLog || selectedReport!==baseline || selectedCode!==codeFiles)return run();
  shared=next;report=current;report.summary=next.summary;
  comparison=selectedBaseline&&compareRows(current,next,selectedBaseline,previous);
  report.testObservations=next.testObservations;report.testChanges=next.testChanges;
  current.findings.forEach((f,i)=>{f.status=next.findings[i].status;});
  setExportStatus();
  render();
}catch(e){if(id===generation)error(e);}}
// Reads the baseline log with the same limits as the main log and says which one is at fault.
function analyzeBaseline(sources) {
  try { return analyze(sources, {lang}); }
  catch (e) { throw Error(`${t('Baseline log', 'Log de referência')}: ${e.message}`); }
}

// One row per signature: its occurrences in the baseline next to those in the current log.
// A baseline log is still in memory, so its evidence can be shown. A JSON report only has titles.
function compareRows(current, exported, previousReport, previous) {
  const matches = baselineMatches(exported);
  const before = new Map(), fixed = [];
  const seen = new Set();
  previousReport.findings.forEach((finding, index) => {
    if (seen.has(finding.signature)) return;
    seen.add(finding.signature);
    const side = {finding: previous?.findings[index] ?? finding, count: finding.count, location: finding.locations?.[0]};
    const match = matches.get(finding.signature);
    if (!match) fixed.push({status: 'fixed', baseline: side});
    // Older reports can hold several signatures for one finding, which are not extra occurrences.
    else if (before.has(match)) before.get(match).count = undefined;
    else before.set(match, side);
  });
  const rows = current.findings.map((finding, index) => ({
    status: exported.findings[index].status,
    baseline: before.get(exported.findings[index].signature),
    current: {finding, count: finding.count, location: finding.locations[0]},
  }));
  return [...rows.filter(row => row.status === 'new'), ...fixed, ...rows.filter(row => row.status === 'existing')];
}

const statusLabel = status => ({
  new: t('New', 'Novo'), fixed: t('Fixed', 'Corrigido'), existing: t('Unchanged', 'Inalterado'),
}[status]);
function badge(status, count) {
  const el = node('span', count === undefined ? statusLabel(status) : `${statusLabel(status)} ${count}`, 'badge');
  el.dataset.status = status;
  return el;
}

function renderComparison() {
  const section = node('section', '', 'comparison');
  const {new: added, resolved, unchanged} = report.summary;
  const counts = node('p', '', 'comparison-counts');
  counts.append(badge('new', added), badge('fixed', resolved), badge('existing', unchanged));
  section.append(node('h2', t('Baseline comparison', 'Comparação com a referência')), counts,
    node('p', t('Counts are distinct failure signatures. Fixed means absent from the current log, not verified.',
      'Os números são assinaturas de falha distintas. Corrigido significa ausente do log atual, sem verificação.'), 'notice'));
  if (!comparison.length) return section;
  const details = node('details', '', 'comparison-rows');
  details.open = true;
  const table = node('table', ''), head = node('thead', ''), body = node('tbody', ''), titles = node('tr', '');
  for (const title of [t('Failure', 'Falha'), t('Baseline', 'Referência'), t('Current', 'Atual')]) {
    const cell = node('th', title);
    cell.setAttribute('scope', 'col');
    titles.append(cell);
  }
  head.append(titles);
  for (const row of comparison) {
    const line = node('tr', ''), failure = node('td', '');
    const {finding} = row.current ?? row.baseline;
    // A JSON report can hold anything in these fields.
    const title = typeof finding.title === 'string' ? finding.title.slice(0, 300) : undefined;
    failure.append(badge(row.status), node('span', title ?? t('No details in the baseline report', 'Sem detalhes no relatório de referência'), 'comparison-title'));
    const evidence = typeof finding.evidence === 'string' ? finding.evidence : finding.signature;
    if (evidence !== finding.title) failure.append(node('code', evidence.slice(0, 300)));
    line.append(failure, comparisonSide(row.baseline), comparisonSide(row.current));
    body.append(line);
  }
  table.append(head, body);
  details.append(node('summary', t('Side by side', 'Lado a lado')), table);
  section.append(details);
  return section;
}
function comparisonSide(side) {
  const cell = node('td', '');
  if (!side) {
    cell.append(node('span', t('absent', 'ausente'), 'notice'));
    return cell;
  }
  // Reports from other tools or versions may hold a signature and nothing else.
  cell.append(node('span', Number.isSafeInteger(side.count) && side.count > 0 ? `×${side.count}` : t('present', 'presente'), 'comparison-count'));
  if (typeof side.location?.file === 'string' && Number.isSafeInteger(side.location.line)) cell.append(node('div', `${side.location.file}:${side.location.line}`, 'location'));
  return cell;
}

function renderFinding(finding, file, entry) {
  const card = node('article', '', 'finding');
  const count = node('p', `×${entry.count}`, 'diagnostic-count');
  if (comparison && !sharedOnly) count.append(' ', badge(finding.status));
  card.append(count, node('code', finding.evidence), node('p', finding.hint));
  if (finding.diagnosis?.rootCause) {
    const cause = node('p', '', 'likely-cause');
    cause.append(node('strong', t('Likely cause', 'Causa provável')), ' · ' + finding.diagnosis.rootCause.explanation);
    card.append(cause);
  }
  for (const diagnostic of finding.codeDiagnostics || []) {
    if (file.kind === 'source' && file.path !== diagnostic.path) continue;
    card.append(node('p', `${diagnostic.path}:${diagnostic.line}: ${diagnostic.specifier} → ${diagnostic.candidates.join(', ') || t('unresolved in supplied files', 'não resolvido nos arquivos fornecidos')}`));
  }
  for (const check of finding.diagnosis?.checks.slice(1) || []) card.append(node('p', check));
  for (const location of finding.codeLocations || []) {
    if (file.kind === 'source' && file.path !== location.path) continue;
    const detail = node('details', '');
    const verified = location.verified ? t('verified', 'verificado') : t('file not supplied or invalid line', 'arquivo não fornecido ou linha inválida');
    detail.append(node('summary', `${t('Code', 'Código')}: ${location.path}:${location.line} · ${verified}`),
      node('pre', location.snippet.map(line => `${line.line}: ${line.text}`).join('\n')));
    card.append(detail);
  }
  const retained = entry.locationIndexes.map(index => finding.locations[index]);
  for (const location of retained.length ? retained : [entry.firstLocation]) {
    card.append(node('div', `${location.file}:${location.line}`, 'location'));
    if (location.context) {
      const detail = node('details', '');
      detail.append(node('summary', t('Show context', 'Mostrar contexto')), node('pre', location.context.join('\n')));
      card.append(detail);
    }
  }
  return card;
}

function render() {
  const root = $('results');
  root.replaceChildren();
  $('state').textContent = t('Analysis complete', 'Análise concluída');
  const stats = report.summary;
  root.append(node('div', `${report.errorGroups.length} ${t('groups', 'grupos')} / ${stats.groups} ${t('signatures', 'assinaturas')} / ${stats.signals} ${t('signals', 'sinais')} / ${stats.lines} ${t('lines', 'linhas')}`, 'stats'));
  if (comparison && !sharedOnly) root.append(renderComparison());
  root.append(node('p', t('A quiet report does not prove a successful build.', 'A ausência de sinais não comprova sucesso.'), 'notice'));

  const outcomeLabel = outcome => t(outcome, outcome==='passed'?'passou':'falhou');
  const evidenceLabel = location => `${location.file}:${location.line}`;
  if(report.testObservations?.length){
    root.append(node('h2',t('Observed test outcomes','Resultados de testes observados')));
    for(const observation of report.testObservations) for(const outcome of ['passed','failed']) if(observation[outcome])
      root.append(node('p',`${observation.name} · ${outcomeLabel(outcome)} · ${evidenceLabel(observation[outcome])}`));
    root.append(node('p',t('Reruns and investigation are needed to establish flakiness.','Novas execuções e investigação são necessárias para estabelecer instabilidade.'),'notice'));
  }
  if(report.testObservationsTruncated)root.append(node('p',t(
    'The observation limit was reached. This report does not compare test outcomes across runs.',
    'O limite de observações foi atingido. Este relatório não compara resultados de testes entre execuções.'),'notice'));
  if(report.testChanges?.length){
    root.append(node('h2',t('Changed observations across runs','Observações alteradas entre execuções')));
    for(const change of report.testChanges)
      root.append(node('p',`${change.name} · ${outcomeLabel(change.previous)} (${evidenceLabel(change.previousLocation)}) → ${outcomeLabel(change.current)} (${evidenceLabel(change.currentLocation)})`));
  }

  const findings = new Map(report.findings.map(finding => [finding.signature, finding]));
  // Local finding keys differ from the signatures in shared reports and downloads.
  const signatures = new Map(report.findings.map((finding, i) => [finding.signature, shared.findings[i].signature]));
  const groups = [];
  for (const group of report.errorGroups) {
    const details = node('details', '', 'error-group');
    details.open = true;
    const title = group.code ? `${group.code} · ${group.title}` : group.title;
    const summary = groupSummary(title, group.count);
    if (comparison && !sharedOnly) {
      const statuses = new Set(group.files.flatMap(file => file.findings.map(entry => findings.get(entry.signature).status)));
      summary.append(...['new', 'existing'].filter(status => statuses.has(status)).map(status => badge(status)));
    }
    details.append(summary);
    const item = {element: details, counter: summary.children[1], files: []};
    groups.push(item);
    for (const file of group.files) {
      const fileDetails = node('details', '', 'file-group');
      fileDetails.open = true;
      const label = file.kind === 'source' ? t('Source file', 'Arquivo') : 'Log';
      const fileSummary = groupSummary(`${label}: ${file.path}`, file.count);
      fileDetails.append(fileSummary);
      const entries = file.findings.map(entry => {
        const finding = findings.get(entry.signature);
        const element = renderFinding(finding, file, entry);
        fileDetails.append(element);
        const text = [title, file.path, finding.evidence].join(' ').toLowerCase();
        return {element, count: entry.count, tool: toolOf(finding, file), signature: signatures.get(entry.signature), text};
      });
      item.files.push({element: fileDetails, counter: fileSummary.children[1], entries});
      details.append(fileDetails);
    }
  }
  if (groups.length) addFilters(root, groups);
  root.append(...groups.map(group => group.element));
  if (!stats.signals) root.append(node('p', t('No known failure patterns found. Inspect the original log for unsupported errors.', 'Nenhum padrão conhecido encontrado. Inspecione o log original para erros não suportados.')));
}

// Hide findings in place so filtering preserves open sections and focus.
function addFilters(root, groups) {
  const search = node('input', '', 'group-search');
  search.type = 'search';
  search.setAttribute('aria-label', t('Filter failure groups', 'Filtrar grupos de falhas'));
  search.setAttribute('aria-keyshortcuts', '/');
  search.placeholder = t('Error, file or signature (/)', 'Erro, arquivo ou assinatura (/)');
  search.oninput = apply;
  root.append(node('p', t('J/K: next/previous group · /: search · Esc: clear filters',
    'J/K: próximo grupo/grupo anterior · /: buscar · Esc: limpar filtros'), 'notice'), search);
  const empty = node('p', t('No matches. Press Esc to clear filters.', 'Nenhum resultado. Pressione Esc para limpar os filtros.'), 'notice');
  empty.setAttribute('role', 'status');
  const entries = groups.flatMap(group => group.files.flatMap(file => file.entries));
  const total = key => entries.reduce((sum, entry) => sum + (!key || entry.tool === key ? entry.count : 0), 0);
  const keys = [...tools.map(([name]) => name), 'other'].filter(key => total(key));
  if (keys.length < 2 || !keys.includes(toolFilter)) toolFilter = undefined;
  const bar = node('div', '', 'tool-filter');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', t('Filter by tool', 'Filtrar por ferramenta'));
  const chips = [undefined, ...keys].map(key => {
    const label = key === undefined ? t('All', 'Todas') : key === 'other' ? t('Other', 'Outras') : key;
    const chip = node('button', `${label} (${total(key)})`);
    chip.onclick = () => { toolFilter = key; apply(); };
    bar.append(chip);
    return [key, chip];
  });
  if (keys.length > 1) root.append(bar);
  root.append(empty);
  function apply() {
    const query = search.value.trim().toLowerCase();
    const bySignature = query.startsWith('sha256:');
    const matches = entry => (!toolFilter || entry.tool === toolFilter) &&
      (entry.text.includes(query) || (bySignature && entry.signature.startsWith(query)));
    for (const [key, chip] of chips) chip.setAttribute('aria-pressed', key === toolFilter);
    const show = (item, count) => {
      item.element.hidden = !count;
      if (item.counter) item.counter.textContent = `×${count}`;
      return count;
    };
    for (const group of groups)
      show(group, group.files.reduce((sum, file) => sum + show(file, file.entries.reduce(
        (n, entry) => n + show(entry, matches(entry) ? entry.count : 0), 0)), 0));
    empty.hidden = groups.some(group => !group.element.hidden);
  }
  apply();
}

document.onkeydown = event => {
  const {key, target} = event;
  if (!report || !['j', 'k', '/', 'Escape'].includes(key) || event.defaultPrevented ||
      event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
  if (target.isContentEditable || ['TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  if (target.closest && target !== document.body && !target.closest('#workbench')) return;
  const results = [...$('results').children];
  const search = results.find(el => el.className === 'group-search');
  if (!search || (target.tagName === 'INPUT' && (target !== search || key !== 'Escape'))) return;
  if (key === '/') {
    event.preventDefault();
    search.focus();
    return;
  }
  if (key === 'Escape') {
    if (!toolFilter && !search.value && target !== search) return;
    event.preventDefault();
    toolFilter = undefined;
    search.value = '';
    search.oninput();
    if (target !== search) return;
  }
  const groups = results.filter(el => el.className === 'error-group' && !el.hidden);
  if (!groups.length) return;
  const current = groups.findIndex(group => group.children[0] === target || group.contains?.(target));
  const next = key === 'k' ? (current < 1 ? groups.length - 1 : current - 1) : (current + 1) % groups.length;
  event.preventDefault();
  groups[next].children[0].focus();
};

function groupSummary(title, count) {
  const summary = node('summary', '');
  summary.append(node('span', title, 'group-title'), node('span', `×${count}`, 'group-count'));
  return summary;
}

$('code-files').onchange=async()=>{const id=++code;try{
 const selected=[...$('code-files').files].map(f=>({file:f,path:(f.webkitRelativePath||f.name).replace(/^[^/]+\//,'')})).filter(({file,path})=>file.size<=128*1024&&/\.(?:[cm]?[jt]sx?|py|rs|go|c|cpp|h|cs|tf|json|ya?ml)$/.test(path)&&!/(^|\/)(node_modules|vendor|dist|\.git)\//.test(path)&&!/(?:^|\/)(?:package-lock|pnpm-lock|yarn\.lock)/.test(path));
 if(selected.length>500||selected.reduce((n,{file})=>n+file.size,0)>4*1024*1024)throw Error(t('Source limit: 500 files / 4 MiB.','Limite de código: 500 arquivos / 4 MiB.'));
 const next=Object.create(null);
 for(const {file,path} of selected){
   if(id!==code)return;
   if(/\\|^\/|^[a-z]:|(?:^|\/)\.\.(?:\/|$)/i.test(path))throw Error('Invalid path');
   next[path]=await read(file);
 }
 if(id!==code)return;
 codeFiles=next;
 $('code-count').textContent=`${selected.length} ${t('source/config files loaded','arquivos de código/configuração carregados')}`;if(report&&!sharedOnly)run();
}catch(e){if(id!==code)return;codeFiles={};$('code-count').textContent='';error(e);}};
$('analyze').onclick=()=>{toolFilter=undefined;return run();};
$('log').oninput=()=>{generation++;logs++;sharedOnly=false;shared=report=undefined;setExportStatus();sources=[];$('files').value='';showLogLoadState('ready');};
function showLogLoadState(state){
  logLoadState=state;
  const loading=state==='loading';
  $('state').textContent=loading?t('Loading logs','Carregando logs'):t('Ready','Pronto');
  $('results').replaceChildren(node('p',loading?t('Loading log files…','Carregando arquivos de log…'):
    t('Select Analyze log to inspect the input.','Selecione Analisar log para examinar a entrada.'),'notice'));
}
async function readLogs(files){
  if(files.some(f=>!/\.(?:log|txt)$/i.test(f.name)))throw Error(t('Choose .log or .txt files.','Escolha arquivos .log ou .txt.'));
  if(files.length>100||files.reduce((s,f)=>s+f.size+new TextEncoder().encode(f.name).length,0)>MAX_BYTES)throw Error(t('Maximum 100 files / 5 MiB total.','Máximo de 100 arquivos / 5 MiB no total.'));
  return Promise.all(files.map(async f=>({name:f.name,text:await read(f)})));
}
const joinLogs=logs=>logs.map(s=>`--- ${s.name} ---\n${s.text}`).join('\n');
async function loadLogs(files){
  if(!files.length)return;
  const id=++logs;
  generation++;sharedOnly=false;shared=report=undefined;setExportStatus();sources=[];$('log').value='';showLogLoadState('loading');
  try{
    const next=await readLogs(files);
    if(id!==logs)return;
    generation++;shared=report=undefined;setExportStatus();sources=next;$('log').value=joinLogs(sources);showLogLoadState('ready');
  }catch(e){if(id===logs)error(e);}
}
function acceptLogs(zone,input,load){
  input.onchange=()=>load([...input.files]);
  zone.ondragover=e=>{
    if(!Array.from(e.dataTransfer?.types??[]).includes('Files'))return;
    e.preventDefault();e.dataTransfer.dropEffect='copy';zone.dataset.dragging='true';
  };
  zone.ondragleave=()=>{zone.dataset.dragging='false';};
  zone.ondrop=e=>{
    zone.dataset.dragging='false';
    if(!Array.from(e.dataTransfer?.types??[]).includes('Files'))return;
    e.preventDefault();
    const files=[...e.dataTransfer.files];
    if(!files.length)return;
    input.value='';
    return load(files);
  };
}
acceptLogs($('log-drop-zone'),$('files'),loadLogs);
acceptLogs($('baseline-drop-zone'),$('baseline-files'),loadBaselineLogs);
function clearBaselineLog(){baselineLog=undefined;$('baseline-log').value='';$('baseline-files').value='';}
async function loadBaselineLogs(files){
  if(!files.length)return;
  const id=++policies;
  clearBaselineLog();baseline=undefined;$('baseline').value='';
  try{
    const next=await readLogs(files);
    if(id!==policies)return;
    baselineLog=next;$('baseline-log').value=joinLogs(next);
    if(report&&!sharedOnly)return run();
  }catch(e){if(id===policies)error(e);}
}
// Like the main log, an edited baseline needs a new analysis before it is compared.
$('baseline-log').oninput=()=>{
  policies++;baseline=undefined;$('baseline').value='';$('baseline-files').value='';
  const text=$('baseline-log').value;
  baselineLog=text.trim()?[{name:'baseline.log',text}]:undefined;
  if(sharedOnly||logLoadState==='loading')return;
  generation++;shared=report=undefined;setExportStatus();showLogLoadState('ready');
};
$('baseline').onchange=async()=>{const id=++policies;try{baseline=undefined;const f=$('baseline').files[0];if(!f)return;if(f.size>MAX_BYTES)throw Error(t('Baseline exceeds 5 MiB.','Referência excede 5 MiB.'));const text=await read(f);if(id!==policies)return;const value=parseBaseline(text);analyze([],{baseline:value});clearBaselineLog();baseline=value;if(report&&!sharedOnly)return run();}catch(e){if(id===policies){$('baseline').value='';error(e);}}};
$('clear-baseline').onclick=()=>{policies++;baseline=undefined;$('baseline').value='';clearBaselineLog();if(report&&!sharedOnly)return run();};
const sample=`Starting build (illustrative fixture)
src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.
src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.
src/worker.ts(26,4): error TS2322: Type 'boolean' is not assignable to type 'number'.
Error: connect ECONNREFUSED 127.0.0.1:5432
Error: connect ECONNREFUSED 127.0.0.1:5432
FAIL tests/auth.test.ts
AssertionError: expected 200, received 503
Process completed with exit code 1`;
// These short sanitized samples are embedded so they work with connect-src 'none'.
const presets={
  node:"TAP version 13\nError [ERR_MODULE_NOT_FOUND]: Cannot find package 'demo-theme' imported from src/render.js\nError [ERR_MODULE_NOT_FOUND]: Cannot find package 'demo-theme' imported from src/render.js\nAssertionError [ERR_ASSERTION]: Expected values to be strictly equal",
  npm:"npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree\nnpm error While resolving: demo-app@1.0.0\nnpm error Found: demo-core@1.4.0\nnpm error Could not resolve dependency:\nnpm error peer demo-core@\"^2.0.0\" from demo-ui@3.1.0\nnpm error Fix the upstream dependency conflict, or retry\nnpm error this command with --legacy-peer-deps",
  typescript:"src/cart.ts(18,5): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc/cart.ts(18,5): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc/checkout.ts(42,12): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc/checkout.ts(47,3): error TS2304: Cannot find name 'subtotal'.",
  go:"panic: test timed out after 30s\nFAIL    demo/queue    30.004s\nFAIL    demo/queue    30.007s",
  pytest:"=========================== short test summary info ============================\nFAILED tests/test_cart.py::test_quantity - assert 3 == 2\nFAILED tests/test_cart.py::test_subtotal - assert 12 == 8",
  rust:"error[E0308]: mismatched types\n  --> src/lib.rs:8:5\nerror[E0308]: mismatched types\n  --> src/parser.rs:13:9\nerror[E0425]: cannot find value `total` in this scope\n  --> src/lib.rs:21:5",
  docker:"#4 [builder 1/4] FROM docker.io/library/node:22\n#4 DONE 0.4s\n#7 [builder 3/4] RUN npm ci\n#8 [runtime 2/3] COPY dist /app\n#7 0.27 npm ERR! code ERESOLVE\n#8 ERROR: failed to calculate checksum of ref abc: \"/dist\": not found\n#7 ERROR: process \"/bin/sh -c npm ci\" did not complete successfully: exit code: 1"
};
function loadSample(text,name){
  toolFilter=undefined;logs++;shared=report=undefined;setExportStatus();
  sources=name?[{name,text}]:[];$('files').value='';$('log').value=text;
  showLogLoadState('ready');
  return run();
}
$('sample').onclick=()=>loadSample(sample);
for(const [key,text] of Object.entries(presets))
  $('sample-'+key).onclick=()=>loadSample(text,'sample-'+key+'.log');
for(const [format,info] of Object.entries(exportFormats))$(format).onclick=e=>{const button=e?.currentTarget||$(format);if(!shared){setExportStatus('empty');button.focus();return;}const a=document.createElement('a');const url=URL.createObjectURL(new Blob([info.render(shared)],{type:info.type}));a.href=url;a.download=info.file;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setExportStatus(format);button.focus();};
$('copy-summary').onclick=async e=>{
  const button=e?.currentTarget||$('copy-summary');
  if(!shared){setExportStatus('empty');button.focus();return;}
  if(!globalThis.navigator?.clipboard?.writeText){setExportStatus('copy-clipboard');button.focus();return;}
  const id=generation;
  try{
    await globalThis.navigator.clipboard.writeText(markdown(shared));
    if(id===generation)setExportStatus('copy-copied');
  }catch{
    if(id===generation)setExportStatus('copy-clipboard');
  }
  button.focus();
};
$('share').onclick=async e=>{
  const button=e?.currentTarget||$('share');
  if(!shared){setExportStatus('empty');button.focus();return;}
  const id=generation;
  try{
    const hash=await encodeShareReport(shared);
    if(id!==generation)return;
    const loc=globalThis.location;
    const base=loc?`${loc.origin??''}${loc.pathname??''}`:'';
    const url=base?`${base}${hash}`:hash;
    if(!globalThis.navigator?.clipboard?.writeText){setExportStatus('share-clipboard');button.focus();return;}
    try{
      await globalThis.navigator.clipboard.writeText(url);
      if(id===generation)setExportStatus('share-copied');
    }catch{
      if(id===generation)setExportStatus('share-clipboard');
    }
  }catch(err){
    if(id!==generation)return;
    setExportStatus(err?.message==='share-too-large'||err?.message==='share-unsupported'?err.message:'share-invalid');
  }
  button.focus();
};
async function restoreFromHash(){
  const hash=globalThis.location?.hash;
  if(!hash||!hash.startsWith('#report='))return;
  const id=++generation;
  try{
    const restored=await decodeShareReport(hash);
    if(id!==generation)return;
    shared=restored;report=restored;sharedOnly=true;toolFilter=undefined;
    if(restored.lang==='pt-BR'||restored.lang==='en')lang=restored.lang;
    setExportStatus('share-restored');
    language();
  }catch(err){
    if(id!==generation)return;
    const key=err?.message==='share-unsupported'?'share-unsupported':'share-invalid';
    error(Error(t(shareStatusMessages[key][0],shareStatusMessages[key][1])));
    setExportStatus(key);
  }
}
$('clear').onclick=()=>{clearBaselineLog();comparison=undefined;logLoadState=undefined;sharedOnly=false;generation++;logs++;policies++;code++;shared=undefined;sources=[];baseline=undefined;report=undefined;codeFiles={};$('code-files').value='';$('code-count').textContent='';$('log').value='';$('files').value='';$('baseline').value='';$('results').replaceChildren(node('p',t('Session cleared. Add a new log to begin.','Sessão limpa. Adicione um log para começar.')));$('state').textContent=t('Ready','Pronto');setExportStatus();};
$('copy-command').onclick=async()=>{try{await navigator.clipboard.writeText('npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 --demo');$('copy-command').textContent=t('Copied','Copiado');}catch{$('copy-command').textContent=t('Select the command to copy','Selecione o comando para copiar');}};
language();
await restoreFromHash();
