import {severityOf} from './tools.js';
import {errorCode, hintFor, rules} from './rules.js';
import {sourceLocations} from './locations.js';
import {lintReader} from './lint.js';
import {shellReader} from './shell.js';
import {dockerReader} from './docker.js';
import {pytestReader} from './pytest.js';
import {pythonReader} from './python.js';
import {goReader} from './go.js';
import {kotlinReader} from './kotlin.js';
import {cppReader} from './cpp.js';
import {phpReader} from './php.js';
import {jsTestReader} from './js-tests.js';
import {terraformReader} from './terraform.js';
import {dotnetReader} from './dotnet.js';
import {swiftReader} from './swift.js';
import {e2eReader} from './e2e.js';
import {helmDiagnostic} from './helm.js';
import {bundlerReader} from './bundler.js';
import {rubyReader} from './ruby.js';
import {elixirReader} from './elixir.js';
import {zigNimReader} from './zig-nim.js';
import {dartReader} from './dart.js';
import {workflowReader} from './workflow.js';
import {ansibleReader} from './ansible.js';
import {nixReader} from './nix.js';
import {renderHtmlReport} from './html.js';
export const MAX_BYTES = 5 * 1024 * 1024;
const bytes = value => new TextEncoder().encode(value).length;
// Colours and cursor moves, then links and window titles with their text, then short
// codes such as the ESC ( B that tput sgr0 writes. Any other ESC goes alone, so that a
// link without an end or a stray ESC cannot hide an error or half of a secret's name.
const csi = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const terminalCodes = new RegExp(String.raw`${csi.source}|\x1b[\]PX^_][^\x07\x1b\r\n]*(?:\x07|\x1b\\)|\x1b(?:[#-/][0-~]|[78=>\\])?`, 'g');
export const redact = value => mask(String(value).replace(terminalCodes, ''));
function mask(text) {
  return text
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{16,}|xox[abeoprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{35})(?![A-Za-z0-9_])/g, '[REDACTED]')
    .replace(/(https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/)[^\s"'<>]+/gi, '$1[REDACTED]')
    // A service-account JSON file keeps its whole key on one line, with \n escapes.
    .replace(/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----(?:[^\r\n]*?-----END (?:[A-Z]+ )*PRIVATE KEY-----|[^\r\n]*)/g, '[REDACTED]')
    .replace(/\b(Authorization|Proxy-Authorization|Cookie|Set-Cookie)\s*:[^\r\n]*/gi,'$1: [REDACTED]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi, '$1[REDACTED]')
    .replace(/\b((?:[A-Z_]{0,128}(?:TOKEN|PASSWORD|SECRET|API_KEY)[A-Z_]{0,128})\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi, '$1[REDACTED]')
    .replace(/(https?:\/\/)[^:\s/@]+:[^\s/@]+@/g, '$1[REDACTED]@')
    .replace(/([?&](?:token|key|secret|password)=)[^&\s]+/gi, '$1[REDACTED]');
}
// Accents, %40 in source links and text right behind the address (jane@example.com_ci.log) all count.
const word=String.raw`\p{L}\p{N}\p{M}`, label=String.raw`(?:[${word}-]|%[89a-f][\da-f])+`;
const mailbox=String.raw`(?<![${word}_.%+-]|[${word}]'(?=[${word}]))(?!git(?:@|%40))(?:[${word}_.%+-]|(?<=[${word}])'(?=[${word}]))+(?:@|%40)`;
// git@host is a login, pkg@1.2.0-rc.next a version, icon@2x.png a file and getty@tty1.service a unit.
const lookAlike=String.raw`(?!v?\d+\.\d|(?:\d+x|[${word}_-]+)\.(?:png|jpe?g|gif|svg|webp|service|socket|timer)(?!\.?[${word}-]))`;
const address=new RegExp(String.raw`${mailbox}${lookAlike}(?:${label}\.)+(?:xn--[a-z\d-]+|[\p{L}\p{M}]{2,})`,'giu');
// Excerpts stop after 1200 characters, which can cut an address in two.
const cutAddress=new RegExp(String.raw`${mailbox}(?:[${word}.-]|%[89a-f][\da-f])*$`,'iu');
const temporaryKey=/(?<![A-Za-z0-9])ASIA[A-Z0-9]{16}(?![A-Za-z0-9])/g;
function redactPersonal(text) {
  const whole=text.length===1200?text.replace(cutAddress,'[REDACTED]'):text;
  return whole.replace(address,'[REDACTED]').replace(temporaryKey,'[REDACTED]');
}
// For --redact. Runs on a finished report and keeps signatures, so grouping and baselines do not change.
export function redactReport(value) {
  if (typeof value === 'string') return redactPersonal(value);
  if (Array.isArray(value)) return value.map(redactReport);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (key === 'signature') return [key, item];
    // A masked test name cannot be compared, and a baseline with one is refused.
    if (key === 'testObservations') item = item.filter(({name}) => redactPersonal(name) === name);
    return [key, redactReport(item)];
  }));
}
// GitHub CLI logs prefix lines with job, step and a UTC timestamp. Keep the
// original redacted signature available for comparing pre-normalization reports.
const ghColumns = /^[^\t]+\t[^\t]+\t\ufeff?(?=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z(?:\s|$))/;
// GitLab job logs start each line with a UTC timestamp, a stream number, O or E for the
// output it came from, and "+" when the line continues the one before.
const gitlabHeader = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z [\da-f]{2}[EO][ +]/;
const unwrap = line => line.replace(ghColumns, '').replace(gitlabHeader, '');
const legacyKeys = new WeakMap();
// Local too: which baseline signature stands for which finding of an exported report.
const matchedSignatures = new WeakMap();
/** Map each baseline signature to the finding signature it matched in a report from exportReport(report, baseline). */
export const baselineMatches = report => matchedSignatures.get(report) ?? new Map();
const dropTimestamp = text => text.replace(/^\d{4}-\d\d-\d\d[T ][\d:.]+Z?\s*/, '').trim();
const cleanTimestamp = line => dropTimestamp(redact(line));
const clean = line => cleanTimestamp(unwrap(line));
// As clean, with the spaces at the start of the line.
const indented = line => redact(unwrap(line)).replace(/^\d{4}-\d\d-\d\d[T ][\d:.]+Z? ?/, '');
const signatureFor = (rule, cleanLine) =>
  rule + ':' + cleanLine.replace(/\b\d+(?:\.\d+)?(?:ms|s|m)?\b/g, '#').replace(/\s+/g, ' ').toLowerCase();

export const signature = (rule, line) => signatureFor(rule, clean(line));

function classify(line) {
  const rule = rules.find(entry => entry.match.test(line));
  const code = errorCode(rule?.id, line);
  return {rule: rule ?? (code ? rules.at(-1) : undefined), code};
}

// Only explicit pytest node IDs and outcomes are observations, not diagnoses.
const pytestName = String.raw`[\w@./\\-]+\.py::(?:[A-Za-z_]\w*::)*[A-Za-z_]\w*(?:\[[^\]\r\n]*\])?`;
const nodeId = new RegExp(`^${pytestName}$`);
const verboseOutcome = new RegExp(`^(${pytestName})\\s+(PASSED|FAILED)(?:\\s+\\[\\s*\\d{1,3}%\\])?$`);
const summaryOutcome = new RegExp(`^(PASSED|FAILED)\\s+(${pytestName})(?:\\s+-\\s+.*)?$`);
const privateTestNames = new WeakMap();
const publicTestName = name => name.includes('[') ? name.slice(0,name.indexOf('['))+'[param]' : name;
const observationKey = item => privateTestNames.get(item) ?? item.id ?? (item.name.endsWith('[param]') ? undefined : item.name);
const testSource = name => name.split('::',1)[0].replaceAll('\\','/').replace(/^\.\//,'');
function testOutcome(line) {
  const verbose = verboseOutcome.exec(line), summary = verbose ? null : summaryOutcome.exec(line);
  const name = verbose?.[1] ?? summary?.[2], outcome = verbose?.[2] ?? summary?.[1];
  if (!name || name.length>1200 || name.includes('[REDACTED]')) return;
  return {name:publicTestName(name),key:name,source:testSource(name),outcome:outcome.toLowerCase()};
}

function baselineObservations(baseline) {
  const list = baseline?.testObservations;
  if (list === undefined) return [];
  const invalid = () => {throw new TypeError('Invalid CIFuse v1 test observations');};
  if (!Array.isArray(list) || list.length>5000) invalid();
  const names = new Set();
  let retained = 0;
  return list.map(item => {
    if (typeof item?.name!=='string' || item.name.length>1200) invalid();
    const name=redact(item.name);
    if(!nodeId.test(name))invalid();
    const observation={name:publicTestName(name),source:testSource(name)};
    if(item.id!==undefined){
      if((observation.name===name&&!name.endsWith('[param]'))|| typeof item.id!=='string'||!/^sha256:[a-f0-9]{64}$/.test(item.id))invalid();
      observation.id=item.id;
    }else if(privateTestNames.has(item)||name!==observation.name){
      privateTestNames.set(observation,privateTestNames.get(item)??name);
    }
    const key=observationKey(observation);
    if(key&&names.has(key))invalid();
    if(key)names.add(key);
    for (const outcome of ['passed','failed']) {
      if (item[outcome]===undefined) continue;
      const location = item[outcome];
      if (typeof location?.file!=='string' || location.file.length>4096 ||
          !Number.isSafeInteger(location.line) || location.line<1 || location.line>100000) invalid();
      const file = redact(location.file);
      if ((retained+=name.length+file.length)>5_000_000) invalid();
      observation[outcome]={file,line:location.line};
    }
    if (!observation.passed && !observation.failed) invalid();
    return observation;
  });
}

function compareObservations(previous, current) {
  const old = new Map(previous.filter(observationKey).map(o=>[observationKey(o),o]));
  const state = o => o?.passed && !o.failed ? 'passed' : o?.failed && !o.passed ? 'failed' : undefined;
  return current.flatMap(observation => {
    if (observation.name.includes('[REDACTED]')) return [];
    const prior = old.get(observationKey(observation)), before = state(prior), after = state(observation);
    return before && after && before!==after ? [{name:observation.name,previous:before,current:after,
      previousLocation:prior[before],currentLocation:observation[after],...(observation.id?{id:observation.id}:{})}] : [];
  });
}

function compareSignatures(previous, lookup) {
  const existing = new Set(), matches = new Map();
  let resolved = 0;
  for (const key of previous) {
    const match = lookup(key);
    if (match) {
      existing.add(match);
      matches.set(key, match);
    } else resolved++;
  }
  return {existing, resolved, matches};
}

// Without a tool prefix, require mypy's file position and two spaces before the error code.
const mypyError = /^(?:##\[error\]\s*)?(?:[A-Za-z]:)?[\w.\/\\-]+\.pyi?:\d+(?::\d+)?: error: \S.*  \[([a-z][a-z0-9-]*)\]$/;

// Rust prints "error: message" with the source span on the next line. Clippy
// names the lint in the help link of that block, which ends at a blank line.
const rustError = /^(?:##\[error\]\s*)?error(?:\[E\d{4}\])?:/i;
const compilerRule = rules.find(rule => rule.id === 'type-error');
const lintRule = rules.find(rule => rule.id === 'lint-error');
const dockerRule = rules.find(rule => rule.id === 'docker-build');
const kotlinRule = rules.find(rule => rule.id === 'kotlin-compilation');
const cppRule = rules.find(rule => rule.id === 'cpp-compilation');
const swiftRule = rules.find(rule => rule.id === 'swift-compilation');
const helmRule = rules.find(rule => rule.id === 'helm-kubernetes-validation');
const broadRules = ['generic-error', 'test-failure'];
function rustDiagnostic(line, all, index) {
  if (!rustError.test(line) || !/^-->\s+\S/.test(clean(all[index + 1] ?? ''))) return;
  for (let i = index + 2; i < Math.min(all.length, index + 60); i++) {
    const text = clean(all[i]);
    if (!text || rustError.test(text)) break;
    const lint = /\/rust-clippy\/\S*#([a-z][a-z0-9_]*)$/.exec(text)?.[1];
    if (lint) return {code: 'clippy::' + lint};
  }
  return {code: null};
}

function reportedFile(line, nextLine, rule) {
  if (rule === 'rust-panic' || rule === 'test-failure') {
    const place = /\b(?:panicked at (?:'.*', )?|did not panic as expected at )(\S.*?):\d+:\d+:?$/.exec(line)?.[1];
    if (place) return place.replaceAll('\\', '/').replace(/^\.\//, '');
  }
  const options = {relativeOnly: false, diagnosticOnly: true};
  const source = sourceLocations(line, options)[0];
  if (source) return source.path;
  if (rustError.test(line)) {
    const span = /^-->\s+(.+)$/.exec(clean(nextLine ?? ''));
    return span ? sourceLocations(span[1], options)[0]?.path : undefined;
  }
  if (rule === 'test-failure') {
    const testFile = /^FAIL(?:ED)?\s+([\w@.\/\\-]+\.[A-Za-z][\w]*)(?=\s|$)/i.exec(line)?.[1];
    return testFile?.replaceAll('\\', '/').replace(/^\.\//, '');
  }
}

// Current Rust versions print the panic message on the line after the location.
function evidenceFor(rule, line, nextLine) {
  const message = rule === 'rust-panic' && line.endsWith(':') ? clean(nextLine ?? '') : '';
  return (message ? line + ' ' + message : line).slice(0, 1200);
}

function recordError(errorGroups, finding, code, sourcePath, logFile, logLine, locationIndex) {
  const key = code ?? finding.rule;
  let group = errorGroups.get(key);
  if (!group) {
    group = {code, rule: finding.rule, title: finding.title, count: 0, files: new Map()};
    errorGroups.set(key, group);
  }

  const path = sourcePath ?? logFile;
  const kind = sourcePath ? 'source' : 'log';
  const fileKey = kind + ':' + path;
  let file = group.files.get(fileKey);
  if (!file) {
    file = {path, kind, count: 0, findings: new Map()};
    group.files.set(fileKey, file);
  }

  let entry = file.findings.get(finding.signature);
  if (!entry) {
    entry = {signature: finding.signature, count: 0, firstLocation: {file: logFile, line: logLine}, locationIndexes: []};
    file.findings.set(finding.signature, entry);
  }

  group.count++;
  file.count++;
  entry.count++;
  if (locationIndex !== undefined) entry.locationIndexes.push(locationIndex);
}

export function parseBaseline(text){
  try{
    const report=JSON.parse(text);
    const visit=(value,depth)=>{
      if(!value||typeof value!=='object')return;
      if(depth>32)throw Error();
      for(const key of Object.keys(value)){
        if(['__proto__','constructor','prototype'].includes(key))throw Error();
        visit(value[key],depth+1);
      }
    };
    visit(report,0);
    if(!report)throw Error();
    return report;
  }catch{throw Error('Invalid baseline JSON');}
}

function deltaCounts(findings, resolved) {
  const added = findings.filter(f => f.status === 'new').length;
  return {new: added, resolved, unchanged: findings.length - added};
}

export function analyze(sources, {lang='en', baseline, trackSeverity=false}={}) {
  if (!Array.isArray(sources) || sources.some(s=>typeof s.name!=='string'||typeof s.text!=='string')) throw new TypeError('Expected an array of {name, text} logs');
  if (sources.length>100 || sources.reduce((sum,s)=>sum+bytes(s.text)+bytes(s.name),0)>MAX_BYTES) throw new RangeError('Log limit: 100 files / 5 MiB total');
  if(baseline!==undefined && (baseline?.schemaVersion!==1||!Array.isArray(baseline.findings)||baseline.findings.length>5000||
    baseline.findings.some(f=>typeof f?.signature!=='string')))throw new TypeError('Invalid CIFuse v1 baseline report');
  const previousObservations = baselineObservations(baseline), observations=new Map();
  let retained=0, observationBytes=0, testObservationsTruncated=false;
  const aliases=new Map();
  const rememberAlias=(alias,key)=>{
    const prior=aliases.get(alias);
    aliases.set(alias,prior===undefined||prior===key?key:null);
  };
  const locale=lang==='pt-BR'?1:0, groups=new Map(), errorGroups=new Map(); let lines=0;
  for (const source of sources) {
    if(source.name.length>4096)throw Error('Log name exceeds limit');
    const logFile = redact(source.name);
    if(logFile.length>4096||source.text.includes('\0')||/^PK(?:\x03\x04|\x05\x06|\x07\x08)/.test(source.text))throw Error('Expected a UTF-8 text log');
    const all=source.text.split(/\r?\n/,100001-lines); lines+=all.length;
    if(lines>100000||all.some(line=>line.length>16384))throw Error('Log exceeds line limits');
    const readLint=lintReader(all,clean), readShell=shellReader(all,{clean,text:indented,stream:raw=>ghColumns.exec(raw)?.[0]??''}), tests=pytestReader(all,{clean,classify,signatureFor,rules}), python=pythonReader(all,{clean,classify,signatureFor,rules});
    const e2e=e2eReader(all,{clean,signatureFor,rules,stream:raw=>ghColumns.exec(raw)?.[0] ?? ''});
    const readGo=goReader(all,clean), goPackages=new Map();
const blocks={clean,classify,signatureFor,rules,stream:raw=>ghColumns.exec(raw)?.[0]??''};
const php=phpReader(all,blocks), dotnet=dotnetReader(all,blocks), jsTests=jsTestReader(all,blocks), terraform=terraformReader(all,blocks), bundler=bundlerReader(all,blocks), ruby=rubyReader(all,blocks), elixir=elixirReader(all,blocks), zigNim=zigNimReader(all,blocks), dart=dartReader(all,blocks), workflow=workflowReader(all,blocks), ansible=ansibleReader(all,blocks), nix=nixReader(all,blocks);
let readDocker=dockerReader(), readKotlin=kotlinReader(), readCpp=cppReader(), readSwift=swiftReader(), dockerStream='', yarnLockfileKey;
    for (let i=0;i<all.length;i++) {
      const raw=all[i], prefix=ghColumns.exec(raw)?.[0] ?? '', unwrapped=unwrap(raw);
      // A combined GitHub CLI log reuses BuildKit step IDs across jobs and steps.
      // Do not let one stream's incomplete step describe another stream's error.
      if(prefix!==dockerStream){dockerStream=prefix;readDocker=dockerReader();readKotlin=kotlinReader();readCpp=cppReader();readSwift=swiftReader();yarnLockfileKey=undefined;}
      const line=cleanTimestamp(unwrapped), outcome=testOutcome(line);
      if(outcome){
        let observation=observations.get(outcome.key);
        if(!observation?.[outcome.outcome]){
          const cost=logFile.length+outcome.key.length+outcome.source.length;
          if((!observation&&observations.size>=5000)||observationBytes+cost>5_000_000)testObservationsTruncated=true;
          else {
            if(!observation){
              observation={name:outcome.name,source:outcome.source};
              if(outcome.name!==outcome.key)privateTestNames.set(observation,outcome.key);
              observations.set(outcome.key,observation);
            }
            observation[outcome.outcome]={file:logFile,line:i+1};
            observationBytes+=cost;
          }
        }
      }
      const shell=readShell(line,i);
      let lint=readLint(line,i);
      if(shell)lint=shell;
      const go=lint?undefined:readGo(line,i);
      if(outcome?.outcome==='passed')continue;
      let {rule,code}=classify(line);
      const formerRule=rule;
      if(yarnLockfileKey&&/^(?:##\[error\]\s*)?(?:➤\s*)?YN0000:\s*(?:·\s*)?(?:Yarn \d|Done in )/.test(line))yarnLockfileKey=undefined;
      if(yarnLockfileKey&&/^(?:##\[error\]\s*)?(?:➤\s*)?YN0000:\s*(?:·\s*)?Failed with errors\b/.test(line)){
        if(rule)rememberAlias(signature(rule.id,line),yarnLockfileKey);
        yarnLockfileKey=undefined;
        continue;
      }
      const dockerLine=readDocker(line), blockLine=php.get(i)??dotnet.get(i)??jsTests.get(i)??ruby.get(i)??elixir.get(i)??zigNim.get(i)??dart.get(i)??workflow.get(i)??ansible.get(i)??nix.get(i), test=tests.get(i)??python.get(i)??e2e.get(i)??terraform.get(i)??((!rule||broadRules.includes(rule.id))?blockLine:undefined)??((!rule||broadRules.includes(rule.id)||rule.id==='missing-module')?bundler.get(i):undefined);
      if(test?.total)continue;
      if(test?.duplicateOf){
        // Older baselines hold a signature for each of these lines.
        if(rule)rememberAlias(signature(rule.id,line),test.duplicateOf.signature);
        continue;
      }
      const docker=test?undefined:dockerLine;
      const kotlin=test||docker||go?undefined:readKotlin(line);
      if(kotlin?.path){kotlin.path=redact(kotlin.path);kotlin.evidence=redact(kotlin.evidence);}
      // A more specific diagnosis wins, such as a full disk reported by the compiler.
      const cppLine=readCpp(line), cpp=test||docker||go||kotlin||lint||(rule&&!broadRules.includes(rule.id))?undefined:cppLine;
      const swiftLine=readSwift(line), swift=test||docker||go||kotlin||cpp||lint||(rule&&!broadRules.includes(rule.id))?undefined:swiftLine;
if(swift?.path){swift.path=redact(swift.path);swift.evidence=redact(swift.evidence);}
      const helm=test||docker||go||kotlin||cpp||swift||lint||(rule&&!broadRules.includes(rule.id))?undefined:helmDiagnostic(line);
      // Helm's schema header is identical for every failure. Include the
      // following chart and bullet diagnostics (bounded, within this stream)
      // so different schema failures are not all collapsed into one finding.
      if(helm?.schema){
        const details=[];
        for(let j=i+1;j<Math.min(i+31,all.length);j++){
          if((ghColumns.exec(all[j])?.[0]??'')!==prefix)break;
          const next=clean(all[j]);
          if(!/^(?:[\w.-]+:|-[ \t]+\S.*)$/.test(next))break;
          if(details.join('\n').length+next.length>1000)break;
          details.push(next);
        }
        if(details.length){
          helm.detail += '\n'+details.join('\n');
          helm.evidence = helm.detail;
        }
      }
      if(docker?.skip || lint?.skip || lint?.warning)continue;
      if(docker){rule=dockerRule;code=docker.code===null?null:'Docker exit '+docker.code;lint=undefined;}

      // A parsing error names no lint rule, so a more specific diagnosis wins.
      if(lint&&!lint.code&&rule&&rule.id!=='generic-error')lint=undefined;
      if(lint){
        rule=lintRule;
        code=lint.code;
      }
      if(!test&&go&&(!rule||broadRules.includes(rule.id))){
        if(!go.rule){
          // Older baselines stored this line instead of the failures of its package.
          if(rule&&goPackages.has(go.covered))rememberAlias(signature(rule.id,line),goPackages.get(go.covered));
          continue;
        }
        rule=rules.find(entry=>entry.id===go.rule);
        code=go.code;
        lint=go;
      }
      if(kotlin){rule=kotlinRule;code=null;}
      if(cpp){rule=cppRule;code=null;}
      if(swift){rule=swiftRule;code=null;}
      if(helm){rule=helmRule;code=null;}
      if(test)({rule,code}=test);
      const found=test??kotlin??cpp??swift??helm??lint;
      if(!rule)continue;
      // A cargo summary repeats the failed tests already reported above; only keep it when nothing else did.
      if(rule.id==='test-failure'&&/^test result: FAILED(?=[.\s]|$)/.test(line)&&[...groups.values()].some(item=>item.rule==='test-failure'))continue;
      const rust=rule.id==='generic-error'?rustDiagnostic(line,all,i):undefined;
      const mypy=rule.id==='generic-error'?mypyError.exec(line):undefined;
      if(rust||mypy){
        rule=compilerRule;
        code??=rust?.code??mypy?.[1];
      }
      const key=test?test.signature:kotlin||cpp||swift?signatureFor(rule.id,(kotlin??cpp??swift).detail):docker?signatureFor(rule.id+':'+docker.stage+(code?':'+code:''),docker.detail):helm?signatureFor(`${rule.id}:${helm.path??''}`,helm.detail):lint?signatureFor(`${rule.id}:${lint.path??''}`,lint.detail):signature(rule.id,line);
      if(code==='YN0028')yarnLockfileKey=key;
      // These lines used to be generic errors; keep older baselines comparable.
      if(lint?.pkg&&!goPackages.has(lint.pkg))goPackages.set(lint.pkg,key);
      if(rust||mypy)aliases.set(signature('generic-error',line),key);
      if(docker&&formerRule)rememberAlias(signature(formerRule.id,line),key);
      // Only colours and cursor moves used to be removed.
      const withCodes=unwrapped.replace(csi,'');
      if(withCodes.includes('\x1b')){
        const oldLine=dropTimestamp(dropTimestamp(mask(withCodes))), previousRule=classify(oldLine).rule;
        if(previousRule)rememberAlias(signatureFor(previousRule.id,oldLine),key);
      }
      if(found&&formerRule)rememberAlias(signature(formerRule.id,line),key);
      if(!found&&rule.reclassifies){
        const older=rules.find(entry=>!entry.reclassifies&&entry.match.test(line));
        if(older)rememberAlias(signature(older.id,line),key);
      }
      if(raw!==unwrapped){
        const oldLine=cleanTimestamp(raw), previousRule=classify(oldLine).rule;
        if(previousRule){
          rememberAlias(signatureFor(previousRule.id,cleanTimestamp(oldLine)),key);
        }
      }
      let item=groups.get(key);
      if (!item) {
        if(groups.size>=5000)throw Error('Log exceeds 5000 signatures');
        const evidence=docker?docker.detail.slice(0,1200):found?found.evidence.slice(0,1200):evidenceFor(rule.id,line,all[i+1]);
        item={signature:key,rule:rule.id,title:rule.title[locale],hint:hintFor(rule,evidence,locale),evidence,count:0,locations:[]};
        groups.set(key,item);
      }
      if (trackSeverity) {
        const level = severityOf({evidence:line});
        if (!item.severity || item.severity === 'info' || level === 'error') item.severity = level;
      }
      item.count++;
      const locationIndex = item.locations.length < 10 ? item.locations.length : undefined;
      if(locationIndex!==undefined&&(retained+=logFile.length+Math.min(docker?.detail.length??kotlin?.evidence.length??cpp?.evidence.length??swift?.evidence.length??helm?.evidence.length??line.length,1200))>5_000_000)
        throw Error('Report exceeds evidence budget');
      if (locationIndex !== undefined) item.locations.push({file:logFile,line:i+1,context:all.slice(Math.max(0,i-1),i+2).map(x=>redact(unwrap(x)).slice(0,1200))});
      if (swift?.path && locationIndex !== undefined) {
  item.codeLocations ??= [];

  if (
    item.codeLocations.length < 10 &&
    !item.codeLocations.some(location =>
      location.path === swift.path &&
      location.line === swift.line &&
      location.column === swift.column
    )
  ) {
    item.codeLocations.push({
      path: swift.path,
      line: swift.line,
      column: swift.column,
      verified: false
    });
  }
}
      const sourcePath = docker ? undefined : found ? found.path : reportedFile(line.slice(0, 1200), all[i + 1]?.slice(0, 1200), rule.id);
      recordError(errorGroups, item, code, sourcePath, logFile, i + 1, locationIndex);
    }
  }
  const previous=new Set(baseline?.findings.map(f=>f.signature)??[]);
  const comparison=compareSignatures(previous,key=>groups.has(key)?key:aliases.get(key));
  const findings=[...groups.values()].map(f=>({...f,status:baseline?(comparison.existing.has(f.signature)?'existing':'new'):'uncompared'}));
  const grouped = Array.from(errorGroups.values(), ({files, ...group}) => ({
    ...group,
    files: Array.from(files.values(), ({findings, ...file}) => ({...file, findings: [...findings.values()]}))
  }));
  // Rank TypeScript and C# codes within their original slots so unrelated CI groups keep their order.
  for (const compilerCode of [/^TS\d{4,5}$/, /^CS\d{4,5}$/]) {
    const indexes = [];
    for (const [index, group] of grouped.entries()) {
      if (compilerCode.test(group.code)) indexes.push(index);
    }
    const ranked = indexes.map(index => grouped[index]).sort((a, b) => b.count - a.count);
    indexes.forEach((index, position) => { grouped[index] = ranked[position]; });
  }
  const delta = baseline ? deltaCounts(findings, comparison.resolved) : {new: null, resolved: null};
  const report={schemaVersion:1,lang:locale?'pt-BR':'en',summary:{files:sources.length,lines,signals:findings.reduce((n,f)=>n+f.count,0),groups:findings.length,...delta},findings,errorGroups:grouped};
  if(observations.size){
    report.testObservations=[...observations.values()];
    const changes=!testObservationsTruncated&&!baseline?.testObservationsTruncated
      ? compareObservations(previousObservations,report.testObservations) : [];
    if(changes.length)report.testChanges=changes;
  }
  if(testObservationsTruncated)report.testObservationsTruncated=true;
  if(aliases.size)legacyKeys.set(report,aliases);
  return report;
}
const escapeMd = s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/([\\`*_{}\[\]()#+!|])/g,'\\$1').replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g,' ').replace(/[@~]/g,c=>'&#'+c.charCodeAt(0)+';');
const terminalText = text => text.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, ' ');
const paint = (enabled, code, text) => enabled ? `\x1b[${code}m${text}\x1b[0m` : text;
/** Enable ANSI colors only for interactive terminal output unless opted out via --no-color, NO_COLOR, or TERM=dumb. */
export function supportsColor({noColor = false, isTTY = false, env = {}, format} = {}) {
  if (noColor || format || !isTTY) return false;
  if (env.NO_COLOR) return false;
  if (env.TERM === 'dumb') return false;
  return true;
}
function appendEvidence(rows, finding, locations, pt, sourcePath, details, color = false, maxLines) {
  rows.push(escapeMd(finding.title), '', escapeMd(finding.hint), '');
  if (details) {
    const firstLocation = locations[0];
    const context = firstLocation?.context;
    const active = firstLocation?.line === 1 ? 0 : 1;
    const showEvidence = ['docker-build', 'terraform-error'].includes(finding.rule);
    const evidenceLines = [];
    if (showEvidence) evidenceLines.push('  > ' + terminalText(finding.evidence));
    if (context?.length) {
      context.forEach((line, i) => evidenceLines.push((i === active ? '  > ' : '    ') + terminalText(line)));
    } else if (!showEvidence) evidenceLines.push('  > ' + terminalText(finding.evidence));
    // Keep the window around the active line so capping never hides the failing line itself.
    const first = maxLines === undefined ? 0 : Math.min(Math.max(active - Math.floor((maxLines - 1) / 2), 0), Math.max(0, evidenceLines.length - maxLines));
    const kept = maxLines === undefined ? evidenceLines : evidenceLines.slice(first, first + maxLines);
    rows.push(...kept);
    if (kept.length < evidenceLines.length) rows.push('  ' + (pt
      ? '… ' + (evidenceLines.length - kept.length) + ' linha(s) truncada(s)'
      : '… ' + (evidenceLines.length - kept.length) + ' more line(s) truncated'));
    rows.push('');
  }
  if (finding.diagnosis?.rootCause) {
    const label = paint(color, '1;33', `**${pt ? 'Causa provável' : 'Likely cause'}**`);
    rows.push(`${label} · ${escapeMd(finding.diagnosis.rootCause.explanation)}`, '');
  }
  for (const location of finding.codeLocations || []) {
    if (sourcePath && sourcePath !== location.path) continue;
    const verified = location.verified ? (pt ? 'verificado' : 'verified') : (pt ? 'não verificado' : 'unverified');
    rows.push(`- ${pt ? 'Código' : 'Code'}: ${escapeMd(location.path)}:${location.line}${location.column ? ':' + location.column : ''} (${verified})${location.url ? ' ' + location.url : ''}`);
    if (details && location.verified) {
      const snippet = maxLines === undefined ? location.snippet : location.snippet.slice(0, maxLines);
      for (const line of snippet) rows.push(`    ${line.line}: ${terminalText(line.text)}`);
      if (snippet.length < location.snippet.length) rows.push('    ' + (pt
          ? '… ' + (location.snippet.length - snippet.length) + ' linha(s) truncada(s)'
          : '… ' + (location.snippet.length - snippet.length) + ' more line(s) truncated'));
    }
  }
  for (const diagnostic of finding.codeDiagnostics || []) {
    if (sourcePath && sourcePath !== diagnostic.path) continue;
    rows.push(escapeMd(`${diagnostic.path}:${diagnostic.line}: ${diagnostic.specifier} — ${diagnostic.status}; ${diagnostic.candidates.join(', ')}`), '');
  }
  for (const check of finding.diagnosis?.checks.slice(1) || []) rows.push(escapeMd(check), '');
  rows.push(...locations.map(location => `- ${escapeMd(location.file)}:${location.line}`), '');
}

export function markdown(report, options) {
  return renderReport(report, false, options);
}

export function htmlReport(report, options) {
  return renderHtmlReport(report, {...options, redact});
}

function limitGroups(errorGroups, top) {
  if (top === undefined) return {groups: errorGroups, hidden: 0};
  if (!Number.isSafeInteger(top) || top < 1) throw new RangeError('top must be a positive integer');
  const ranked = [...errorGroups].sort((a, b) => b.count - a.count);
  return {groups: ranked.slice(0, top), hidden: Math.max(0, ranked.length - top)};
}
const hiddenNotice = (hidden, pt) => pt
  ? `+${hidden} ${hidden === 1 ? 'grupo oculto' : 'grupos ocultos'}`
  : `+${hidden} more ${hidden === 1 ? 'group' : 'groups'} hidden`;

const commandText = text => redact(text).toWellFormed().replace(
  /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' '
).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const commandProperty = text => commandText(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

// XML 1.0 only allows these Unicode ranges; escape both attributes and text.
const escapeXml = value => redact(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ' ')
  .replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);

export function junit(report, {top} = {}) {
  const pt = report.lang === 'pt-BR';
  const {groups, hidden} = limitGroups(report.errorGroups, top);
  const rows = ['<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="CIFuse" tests="${groups.length}" failures="${groups.length}" errors="0" skipped="0">`];
  for (const group of groups) {
    const title = group.code ? `${group.code} · ${group.title}` : group.title;
    const evidence = group.files.map(file => {
      const log = file.findings[0].firstLocation;
      const prefix = file.kind === 'source' ? file.path + ' · ' : '';
      return `${prefix}×${file.count} · ${pt ? 'primeira ocorrência' : 'first seen'}: ${log.file}:${log.line}`;
    }).join('\n');
    rows.push(`  <testcase classname="CIFuse" name="${escapeXml(title)}">`,
      `    <failure message="${escapeXml(group.title)}">${escapeXml(evidence)}</failure>`,
      '  </testcase>');
  }
  if (hidden) rows.push(`  <system-out>${escapeXml(hiddenNotice(hidden, pt))}</system-out>`);
  rows.push('</testsuite>');
  return rows.join('\n');
}

// One GitHub workflow command per error group and file.
// Relative paths stay relative to the checkout; absolute ones become file URIs.
function fileUri(path) {
  const parts = redact(path).toWellFormed().replaceAll('\\', '/').split('/').map(encodeURIComponent);
  if (/^[a-z]:[\\/]/i.test(path)) return 'file:///' + [path.slice(0, 2), ...parts.slice(1)].join('/');
  return (path.startsWith('/') ? 'file://' : '') + parts.join('/');
}
/** SARIF 2.1.0 with one result per error group and file. */
export function sarif(report, {top} = {}) {
  const pt = report.lang === 'pt-BR';
  const findings = new Map(report.findings.map(finding => [finding.signature, finding]));
  const {groups, hidden} = limitGroups(report.errorGroups, top);
  const rules = new Map(), results = [];
  const place = (path, line) => ({physicalLocation: {
    artifactLocation: {uri: fileUri(path)}, ...(line > 0 ? {region: {startLine: line}} : {})
  }});
  for (const group of groups) {
    for (const file of group.files) {
      const entry = file.findings[0], {hint, title} = findings.get(entry.signature);
      if (!rules.has(group.rule)) rules.set(group.rule, {id: group.rule, shortDescription: {text: title}, help: {text: hint}});
      const log = entry.firstLocation;
      // The log can name several lines of one file. The first is the place of the result.
      const lines = file.kind === 'log' ? [log.line] : [...new Set(file.findings.flatMap(({signature}) =>
        (findings.get(signature).codeLocations ?? []).filter(location => location.path === file.path).map(location => location.line)
      ))].sort((a, b) => a - b);
      const related = lines.slice(1).map(line => place(file.path, line));
      if (file.kind === 'source') related.push({...place(log.file, log.line), message: {text: pt ? 'Primeira ocorrência no log' : 'First seen in the log'}});
      results.push({
        ruleId: group.rule,
        ruleIndex: [...rules.keys()].indexOf(group.rule),
        level: 'error',
        message: {text: redact(`${group.code ? group.code + ' · ' : ''}${group.title} (×${file.count}). ${hint}`)},
        locations: [place(file.path, lines[0])],
        ...(related.length ? {relatedLocations: related} : {}),
        partialFingerprints: {'cifuseSignature/v1': entry.signature}
      });
    }
  }
  return {
    $schema: 'https://docs.oasis-open.org/sarif/sarif/v2.1.0/os/schemas/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {driver: {name: 'CIFuse', informationUri: 'https://github.com/brunnojob/cifuse', rules: [...rules.values()]}},
      language: report.lang,
      invocations: [{
        executionSuccessful: true,
        ...(hidden ? {toolExecutionNotifications: [{level: 'note', message: {text: hiddenNotice(hidden, pt)}}]} : {})
      }],
      results
    }]
  };
}
// RFC 4180: a cell with a comma, a quote or a line break is quoted, and its quotes are doubled.
// A semicolon is quoted too, because some spreadsheet locales split cells on it.
// Keep formula-like text literal even when a spreadsheet trims leading whitespace.
const csvCell = value => {
  const text = String(value).toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, ' ');
  const safe = /^[\t\r\n]|^\s*[=+@-]/u.test(text) ? "'" + text : text;
  return /[",;\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
};
/** RFC 4180 CSV with one row per error group, file and signature. */
export function csv(report, {top} = {}) {
  const rows = [['signature', 'tool', 'severity', 'count', 'location', 'sample']];
  for (const group of limitGroups(report.errorGroups, top).groups) {
    const sample = group.code ? `${group.code} · ${group.title}` : group.title;
    for (const file of group.files) {
      for (const entry of file.findings) {
        // One signature can cover several lines of a source file, so only a log location has a line.
        // The line is added after redacting, or a name such as secret.log would hide it.
        const location = redact(file.path) + (file.kind === 'log' ? ':' + entry.firstLocation.line : '');
        rows.push([entry.signature, group.rule, 'error', entry.count, location, redact(sample)]);
      }
    }
  }
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
/** One compact JSON object per error group and line, as in errorGroups of the JSON report. */
export function ndjson(report, {top} = {}) {
  // JSON allows U+2028 and U+2029 unescaped, but some line readers split on them.
  return limitGroups(report.errorGroups, top).groups
    .map(group => JSON.stringify(group).replace(/[\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16)))
    .join('\n');
}
export function annotations(report, {top} = {}) {
  const pt = report.lang === 'pt-BR';
  const findings = new Map(report.findings.map(finding => [finding.signature, finding]));
  const {groups, hidden} = limitGroups(report.errorGroups, top);
  const rows = [];
  for (const group of groups) {
    const title = group.code ? `${group.code} · ${group.title}` : group.title;
    for (const file of group.files) {
      const entry = file.findings[0];
      const finding = findings.get(entry.signature);
      const locations = file.kind === 'source' ? (finding.codeLocations ?? []).filter(location =>
        location.verified && location.path === file.path && Number.isSafeInteger(location.line) && location.line > 0
      ) : [];
      const path = file.path;
      const location = locations.length === 1 &&
        !/^[a-z]:|[\\\x00-\x1f\x7f-\x9f\u2028-\u202e]/i.test(path) &&
        !path.split('/').some(part => !part || part === '.' || part === '..') ? locations[0] : undefined;
      const properties = [
        ...(location ? [`file=${commandProperty(location.path)}`, `line=${location.line}`] : []),
        `title=${commandProperty(title)}`
      ];
      const log = `${entry.firstLocation.file}:${entry.firstLocation.line}`;
      const source = file.kind === 'source' && !location ? file.path + ' · ' : '';
      rows.push(`::error ${properties.join(',')}::${commandText(`${source}×${file.count} · ${finding.hint} (${pt ? 'primeira ocorrência' : 'first seen'}: ${log})`)}`);
    }
  }
  if (hidden) rows.push(`::notice title=CIFuse::${commandText(hiddenNotice(hidden, pt))}`);
  return rows.join('\n');
}

// Keep the original grouping keys local. Only the export boundary reconciles hashed baselines.
export function terminalReport(local, shared, options) {
  const findings = local.findings.map((f, i) => ({...f, status: shared.findings[i].status}));
  return renderReport({...local, findings, summary: shared.summary, testChanges:shared.testChanges}, true, options);
}

// GitHub renders Markdown inside <details> only after a blank line.
const openDetails = summary => ['<details>', `<summary>${summary}</summary>`, ''];

function renderReport(report, details, {top, color = false, maxLines, collapsible = false} = {}) {
  const pt = report.lang === 'pt-BR';
  const groupCount = report.errorGroups?.length ?? report.summary.groups;
  const rows = [
    paint(color, '1;36', `# CIFuse — ${pt ? 'relatório de falhas' : 'failure report'}`),
    '',
    `${groupCount} ${pt ? 'grupos' : 'groups'} · ${report.summary.groups} ${pt ? 'assinaturas' : 'signatures'} · ${report.summary.signals} ${pt ? 'sinais' : 'signals'} · ${report.summary.lines} ${pt ? 'linhas' : 'lines'}`,
    '',
    pt ? 'A ausência de sinais não comprova sucesso.' : 'No signals does not prove a successful build.',
    ''
  ];
  const {new: added, resolved, unchanged} = report.summary;
  if (unchanged != null) rows.push(
    pt ? '**Comparação de assinaturas**' : '**Signature comparison**', '',
    ...(resolved == null
      ? [pt ? '| Novas | Inalteradas |' : '| New | Unchanged |', '| ---: | ---: |', `| ${added} | ${unchanged} |`, '']
      : [pt ? '| Novas | Resolvidas | Inalteradas |' : '| New | Resolved | Unchanged |', '| ---: | ---: | ---: |', `| ${added} | ${resolved} | ${unchanged} |`, ''])
  );
  const outcomeLabel = outcome => pt ? (outcome==='passed'?'passou':'falhou') : outcome;
  const evidenceLabel = location => `${escapeMd(location.file)}:${location.line}`;
  if(report.testObservations?.length){
    rows.push(`## ${pt ? 'Resultados de testes observados' : 'Observed test outcomes'}`, '');
    const total = report.testObservations.length;
    if (collapsible) rows.push(...openDetails(`${total} ${pt ? (total === 1 ? 'teste' : 'testes') : (total === 1 ? 'test' : 'tests')}`));
    for(const observation of report.testObservations){
      for(const outcome of ['passed','failed']) if(observation[outcome])
        rows.push(`- ${escapeMd(observation.name)} · ${outcomeLabel(outcome)} · ${evidenceLabel(observation[outcome])}`);
    }
    if (collapsible) rows.push('', '</details>');
    rows.push('', pt ? 'Novas execuções e investigação são necessárias para estabelecer instabilidade.' :
      'Reruns and investigation are needed to establish flakiness.', '');
  }
  if(report.testObservationsTruncated)rows.push(pt
    ? 'O limite de observações foi atingido. Este relatório não compara resultados de testes entre execuções.'
    : 'The observation limit was reached. This report does not compare test outcomes across runs.', '');
  if(report.testChanges?.length){
    rows.push(`## ${pt ? 'Observações alteradas entre execuções' : 'Changed observations across runs'}`, '');
    for(const change of report.testChanges) rows.push(`- ${escapeMd(change.name)} · ${outcomeLabel(change.previous)} (${evidenceLabel(change.previousLocation)}) → ${outcomeLabel(change.current)} (${evidenceLabel(change.currentLocation)})`);
    rows.push('');
  }
  if (report.context) rows.push(`## ${pt ? 'Contexto do projeto' : 'Project context'}`, '', escapeMd(JSON.stringify(report.context)), '', escapeMd(report.investigation.explanation), '');
  if (report.validation) rows.push(`## ${pt ? 'Validação' : 'Validation'}`, '', escapeMd(JSON.stringify(report.validation)), '');
  if (report.repair) rows.push(`## ${pt ? 'Correção' : 'Repair'}`, '', escapeMd(JSON.stringify(report.repair)), '');

  if (!report.errorGroups) {
    const {groups, hidden} = limitGroups(report.findings, top);
    for (const finding of groups) {
      rows.push(`## ${escapeMd(finding.title)} (${finding.count})`, '');
      appendEvidence(rows, finding, finding.locations, pt, undefined, details, color, maxLines);
    }
    if (hidden) rows.push(hiddenNotice(hidden, pt), '');
    return rows.join('\n');
  }

  const findings = new Map(report.findings.map(finding => [finding.signature, finding]));
  const {groups, hidden} = limitGroups(report.errorGroups, top);
  for (const group of groups) {
    const title = group.code ? `${group.code} · ${group.title}` : group.title;
    rows.push(`## ${escapeMd(title)} (${group.count})`, '');
    const total = group.files.length;
    if (collapsible) rows.push(...openDetails(pt
      ? `Evidências em ${total} ${total === 1 ? 'arquivo' : 'arquivos'}`
      : `Evidence in ${total} ${total === 1 ? 'file' : 'files'}`));
    for (const file of group.files) {
      const label = file.kind === 'source' ? (pt ? 'Arquivo' : 'Source file') : 'Log';
      rows.push(`### ${label}: ${escapeMd(file.path)} (${file.count})`, '');
      for (const entry of file.findings) {
        const finding = findings.get(entry.signature);
        const status = {
          new: pt ? 'novo' : 'new',
          existing: pt ? 'existente' : 'existing'
        }[finding.status];
        rows.push(`${paint(color, '1;31', `**×${entry.count}**`)}${status ? ' · ' + status : ''}`, '');
        const retained = entry.locationIndexes.map(index => finding.locations[index]);
        const locations = retained.length ? retained : [entry.firstLocation];
        appendEvidence(rows, finding, locations, pt, file.kind === 'source' ? file.path : undefined, details, color, maxLines);
      }
    }
    if (collapsible) rows.push('</details>', '');
  }
  if (hidden) rows.push(hiddenNotice(hidden, pt), '');
  return rows.join('\n');
}

// Preserve schema v1 and compare both legacy and opaque signatures at the export boundary.
export async function exportReport(report,baseline){
  const hashes=new Map(),encoder=new TextEncoder(),lookup=new Map();
  async function fingerprint(key){
    const digest=await crypto.subtle.digest('SHA-256',encoder.encode(key));
    return 'sha256:'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  await Promise.all(report.findings.map(async ({signature})=>{
    const hash=await fingerprint(signature);
    hashes.set(signature,hash);
    lookup.set(signature,signature);
    lookup.set(hash,signature);
  }));
  const previous=new Set(baseline?.findings.map(f=>f.signature));
  const aliases=legacyKeys.get(report);
  if(aliases&&previous.size){
    const missingHashes=new Set([...previous].filter(key=>key.startsWith('sha256:')&&!lookup.has(key)));
    let batch=[];
    async function matchBatch(){
      await Promise.all(batch.map(async ([alias,signature])=>{
        const hash=await fingerprint(alias);
        if(missingHashes.delete(hash))lookup.set(hash,signature);
      }));
      batch=[];
    }
    for(const [alias,signature] of aliases){
      if(!signature)continue;
      if(previous.has(alias)&&!lookup.has(alias))lookup.set(alias,signature);
      if(missingHashes.size&&!hashes.has(alias)){
        batch.push([alias,signature]);
        if(batch.length===256)await matchBatch();
      }
    }
    if(batch.length)await matchBatch();
  }
  const comparison=compareSignatures(previous,key=>lookup.get(key));
  const findings=report.findings.map(f=>{
    const signature=hashes.get(f.signature);
    return {...f,signature,status:baseline?(comparison.existing.has(f.signature)?'existing':'new'):f.status,
      evidence:f.title,locations:f.locations.map(l=>({...l,context:[]})),
      ...(f.codeLocations?{codeLocations:f.codeLocations.map(l=>({...l,snippet:[]}))}:{}),
      ...(f.diagnosis?{diagnosis:{...f.diagnosis,evidence:[f.title]}}:{})};
  });
  const summary=baseline?{...report.summary,...deltaCounts(findings,comparison.resolved)}:report.summary;
  const errorGroups=report.errorGroups.map(g=>({...g,files:g.files.map(file=>({...file,
    findings:file.findings.map(entry=>({...entry,signature:hashes.get(entry.signature)}))}))}));
  const out={...report,summary,findings,errorGroups};
  const shareObservations = list => Promise.all(list.map(async item => privateTestNames.has(item)
    ? {...item,id:await fingerprint('pytest:'+privateTestNames.get(item))}
    : item));
  if(report.testObservations)out.testObservations=await shareObservations(report.testObservations);
  if(baseline!==undefined){
    const prior=baselineObservations(baseline);
    const changes=!report.testObservationsTruncated&&!baseline.testObservationsTruncated
      ? compareObservations(await shareObservations(prior),out.testObservations??[]) : [];
    if(changes.length)out.testChanges=changes;
    else delete out.testChanges;
  }
  if(out.investigation)out.investigation={...out.investigation,primarySignature:hashes.get(out.investigation.primarySignature)??null};
  if(baseline)matchedSignatures.set(out,new Map([...comparison.matches].map(([key,signature])=>[key,hashes.get(signature)])));
  return out;
}
