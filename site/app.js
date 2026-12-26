import {enrich} from './src/context.js';
import {analyze,markdown,MAX_BYTES,exportReport,parseBaseline} from './src/engine.js';
const $=id=>document.getElementById(id);
const translations={
source:'Código-fonte',eyebrow:'OPEN SOURCE / OFFLINE POR PRINCÍPIO',headline:'Menos tempo nos logs.<br><em>Mais entregas.</em>',intro:'Seu build falhou. Sua próxima hora não precisa.<br>Transforme logs extensos de CI em sinais agrupados, evidências exatas e um plano de investigação.',try:'Abrir bancada ↘',add:'Adicionar ao GitHub Actions →',trait1:'Sem chaves de API',trait2:'Sem upload de logs',trait3:'Sem dependências de execução',copy:'Copiar',workspace:'01 / BANCADA DE INVESTIGAÇÃO',worktitle:'Encontre por onde começar.',local:'● Processado no seu dispositivo',input:'Log de build',sample:'Carregar exemplo',paste:'Cole seu log de build',dropLogs:'Solte arquivos .log ou .txt aqui',upload:'Escolher arquivos de log',limit:'5 MiB no total · até 100 arquivos',compare:'Comparar com relatório anterior',baseline:'Relatório JSON anterior do CIFuse',clearBaseline:'Remover referência',analyze:'Analisar log →',privacy:'Os logs ficam na memória. Credenciais comuns são ocultadas nos relatórios, mas a proteção é parcial. Revise os arquivos antes de compartilhar.',report:'Relatório de investigação',ready:'Pronto',emptyTitle:'O sinal está aí.',empty:'Carregue o exemplo ou adicione um log para encontrar padrões de falha.',clear:'Limpar sessão',f1:'Evidências antes de suposições.',f1p:'Cada sinal indica arquivo e linha. As sugestões orientam a investigação; não comprovam a causa raiz.',f2:'Pare de ler o mesmo erro.',f2p:'Revise os erros por código e depois por arquivo. Compare relatórios JSON para encontrar assinaturas novas e resolvidas.',f3:'Um motor. Três formas de usar.',f3p:'Navegador, CLI e GitHub Action reutilizável usam as mesmas regras determinísticas. Sem modelo, conta ou backend.',community:'DESENVOLVIDO ABERTAMENTE',contribute:'Seu erro de build também cabe aqui.',contributeP:'Melhore uma regra, contribua com um log sem dados sensíveis ou mostre onde o relatório deixou passar uma evidência.',issue:'Enviar feedback →',footer:'Feito para o momento depois do check vermelho.',codeUpload:'Pasta de código e configuração (opcional, local)',codeHelp:'Até 500 arquivos / 4 MiB; 128 KiB por arquivo. node_modules, dist e .git são ignorados. Testes e correções são executados pela CLI.',limits:'Escopo e limitações'};
const originals=new Map([...document.querySelectorAll('[data-i18n]')].map(el=>[el,el.innerHTML]));
let lang='en',sources=[],baseline,report,codeFiles={};
let generation=0,logs=0,policies=0,code=0,shared,exportStatus,logLoadState;
const read=async file=>new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
function language(){document.documentElement.lang=lang;document.title=lang==='en'?'CIFuse · CI failure workbench':'CIFuse · Investigação de falhas de CI';for(const [el,original] of originals){el.innerHTML=lang==='en'?original:translations[el.dataset.i18n];}$('language').textContent=lang==='en'?'PT-BR':'EN';$('language').setAttribute('aria-label',lang==='en'?'Switch language to Brazilian Portuguese':'Mudar idioma para inglês');$('log').placeholder=lang==='en'?'Paste a CI log here…':'Cole um log de CI aqui…';if(report)return run();if(logLoadState)showLogLoadState(logLoadState);updateExportStatus();}
$('language').onclick=()=>{lang=lang==='en'?'pt-BR':'en';return language();};
const t=(en,pt)=>lang==='en'?en:pt;
const node=(tag,text,className)=>{const el=document.createElement(tag);el.textContent=text;if(className)el.className=className;return el;};
function updateExportStatus(){const el=$('export-status');if(!exportStatus){el.textContent='';return;}if(exportStatus==='empty'){el.textContent=t('No report to export. Analyze a log first.','Nenhum relatório para exportar. Analise um log primeiro.');return;}const format=exportStatus==='json'?'JSON':'Markdown';const file=exportStatus==='json'?'cifuse-report.json':'cifuse-report.md';el.textContent=t(`${format} report download requested (${file}).`,`Download do relatório ${format} solicitado (${file}).`);}
function setExportStatus(next){exportStatus=next;updateExportStatus();}
function error(e){logLoadState=undefined;generation++;shared=undefined;$('results').replaceChildren(node('p',e.message,'error'));$('state').textContent=t('Input error','Erro de entrada');report=undefined;setExportStatus();}
async function run(){if(logLoadState==='loading')return;logLoadState=undefined;const id=++generation;shared=undefined;setExportStatus();try{const input=sources.length?sources:[{name:'pasted.log',text:$('log').value}];if(!input.some(s=>s.text.trim()))throw Error(t('Add a log first.','Adicione um log primeiro.'));const current=enrich(analyze(input,{lang,baseline}),codeFiles);
  const next=await exportReport(current,baseline);
  if(id!==generation)return;
  shared=next;report=current;report.summary=next.summary;
  report.testObservations=next.testObservations;report.testChanges=next.testChanges;
  current.findings.forEach((f,i)=>{f.status=next.findings[i].status;});
  setExportStatus();
  render();
}catch(e){if(id===generation)error(e);}}
function renderFinding(finding, file, entry) {
  const card = node('article', '', 'finding');
  const status = baseline ? ' · ' + t(finding.status, finding.status === 'new' ? 'novo' : 'existente') : '';
  card.append(node('p', `×${entry.count}${status}`, 'diagnostic-count'), node('code', finding.evidence), node('p', finding.hint));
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
  if (baseline) root.append(node('p', `${stats.new} ${t('new', 'novos')} · ${stats.resolved} ${t('resolved signatures', 'assinaturas resolvidas')}`, 'stats'));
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
  for (const group of report.errorGroups) {
    const details = node('details', '', 'error-group');
    details.open = true;
    const title = group.code ? `${group.code} · ${group.title}` : group.title;
    details.append(groupSummary(title, group.count));
    for (const file of group.files) {
      const fileDetails = node('details', '', 'file-group');
      fileDetails.open = true;
      const label = file.kind === 'source' ? t('Source file', 'Arquivo') : 'Log';
      fileDetails.append(groupSummary(`${label}: ${file.path}`, file.count));
      for (const entry of file.findings) fileDetails.append(renderFinding(findings.get(entry.signature), file, entry));
      details.append(fileDetails);
    }
    root.append(details);
  }
  if (!stats.signals) root.append(node('p', t('No known failure patterns found. Inspect the original log for unsupported errors.', 'Nenhum padrão conhecido encontrado. Inspecione o log original para erros não suportados.')));
}

function groupSummary(title, count) {
  const summary = node('summary', '');
  summary.append(node('span', title, 'group-title'), node('span', `×${count}`, 'group-count'));
  return summary;
}

$('code-files').onchange=async()=>{const id=++code;try{
 const selected=[...$('code-files').files].map(f=>({file:f,path:(f.webkitRelativePath||f.name).replace(/^[^/]+\//,'')})).filter(({file,path})=>file.size<=128*1024&&/\.(?:[cm]?[jt]sx?|py|rs|go|c|cpp|h|cs|json|ya?ml)$/.test(path)&&!/(^|\/)(node_modules|vendor|dist|\.git)\//.test(path)&&!/(?:^|\/)(?:package-lock|pnpm-lock|yarn\.lock)/.test(path));
 if(selected.length>500||selected.reduce((n,{file})=>n+file.size,0)>4*1024*1024)throw Error(t('Source limit: 500 files / 4 MiB.','Limite de código: 500 arquivos / 4 MiB.'));
 const next=Object.create(null);
 for(const {file,path} of selected){
   if(id!==code)return;
   if(/\\|^\/|^[a-z]:|(?:^|\/)\.\.(?:\/|$)/i.test(path))throw Error('Invalid path');
   next[path]=await read(file);
 }
 if(id!==code)return;
 codeFiles=next;
 $('code-count').textContent=`${selected.length} ${t('source/config files loaded','arquivos de código/configuração carregados')}`;if(report)run();
}catch(e){if(id!==code)return;codeFiles={};$('code-count').textContent='';error(e);}};
$('analyze').onclick=run;
$('log').oninput=()=>{generation++;logs++;shared=report=undefined;setExportStatus();sources=[];$('files').value='';if(logLoadState)showLogLoadState('ready');};
function showLogLoadState(state){
  logLoadState=state;
  const loading=state==='loading';
  $('state').textContent=loading?t('Loading logs','Carregando logs'):t('Ready','Pronto');
  $('results').replaceChildren(node('p',loading?t('Loading log files…','Carregando arquivos de log…'):
    t('Select Analyze log to inspect the input.','Selecione Analisar log para examinar a entrada.'),'notice'));
}
async function loadLogs(files){
  if(!files.length)return;
  const id=++logs;
  generation++;shared=report=undefined;setExportStatus();sources=[];$('log').value='';showLogLoadState('loading');
  try{
    if(files.some(f=>!/\.(?:log|txt)$/i.test(f.name)))throw Error(t('Choose .log or .txt files.','Escolha arquivos .log ou .txt.'));
    if(files.length>100||files.reduce((s,f)=>s+f.size+new TextEncoder().encode(f.name).length,0)>MAX_BYTES)throw Error(t('Maximum 100 files / 5 MiB total.','Máximo de 100 arquivos / 5 MiB no total.'));
    const next=await Promise.all(files.map(async f=>({name:f.name,text:await read(f)})));
    if(id!==logs)return;
    generation++;shared=report=undefined;setExportStatus();sources=next;$('log').value=sources.map(s=>`--- ${s.name} ---\n${s.text}`).join('\n');showLogLoadState('ready');
  }catch(e){if(id===logs)error(e);}
}
$('files').onchange=()=>loadLogs([...$('files').files]);
const dropZone=$('log-drop-zone');
dropZone.ondragover=e=>{
  if(!Array.from(e.dataTransfer?.types??[]).includes('Files'))return;
  e.preventDefault();e.dataTransfer.dropEffect='copy';dropZone.dataset.dragging='true';
};
dropZone.ondragleave=()=>{dropZone.dataset.dragging='false';};
dropZone.ondrop=e=>{
  dropZone.dataset.dragging='false';
  if(!Array.from(e.dataTransfer?.types??[]).includes('Files'))return;
  e.preventDefault();
  const files=[...e.dataTransfer.files];
  if(!files.length)return;
  $('files').value='';
  return loadLogs(files);
};
$('baseline').onchange=async()=>{const id=++policies;try{baseline=undefined;const f=$('baseline').files[0];if(!f)return;if(f.size>MAX_BYTES)throw Error(t('Baseline exceeds 5 MiB.','Referência excede 5 MiB.'));const text=await read(f);if(id!==policies)return;const value=parseBaseline(text);analyze([],{baseline:value});baseline=value;if(report)run();}catch(e){if(id===policies)error(e);}};
$('clear-baseline').onclick=()=>{policies++;baseline=undefined;$('baseline').value='';if(report)run();};
const sample=`Starting build (illustrative fixture)
src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.
src/api.ts(12,7): error TS2322: Type 'string' is not assignable to type 'number'.
src/worker.ts(26,4): error TS2322: Type 'boolean' is not assignable to type 'number'.
Error: connect ECONNREFUSED 127.0.0.1:5432
Error: connect ECONNREFUSED 127.0.0.1:5432
FAIL tests/auth.test.ts
AssertionError: expected 200, received 503
Process completed with exit code 1`;
$('sample').onclick=()=>{logLoadState=undefined;logs++;sources=[];$('files').value='';$('log').value=sample;return run();};
for(const format of ['json','markdown'])$(format).onclick=e=>{const button=e?.currentTarget||$(format);if(!shared){setExportStatus('empty');button.focus();return;}const a=document.createElement('a');const url=URL.createObjectURL(new Blob([format==='json'?JSON.stringify(shared,null,2):markdown(shared)],{type:format==='json'?'application/json':'text/markdown'}));a.href=url;a.download=`cifuse-report.${format==='json'?'json':'md'}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setExportStatus(format);button.focus();};
$('clear').onclick=()=>{logLoadState=undefined;generation++;logs++;policies++;code++;shared=undefined;sources=[];baseline=undefined;report=undefined;codeFiles={};$('code-files').value='';$('code-count').textContent='';$('log').value='';$('files').value='';$('baseline').value='';$('results').replaceChildren(node('p',t('Session cleared. Add a new log to begin.','Sessão limpa. Adicione um log para começar.')));$('state').textContent=t('Ready','Pronto');setExportStatus();};
$('copy-command').onclick=async()=>{try{await navigator.clipboard.writeText('npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 --demo');$('copy-command').textContent=t('Copied','Copiado');}catch{$('copy-command').textContent=t('Select the command to copy','Selecione o comando para copiar');}};
language();
