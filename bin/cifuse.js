#!/usr/bin/env node
import {lstat} from 'node:fs/promises';
import {parse} from 'node:path';
import {appendSummary,boundedRead,boundedText,inputPath,writeNew} from '../src/io.js';
import {copyMarkdown} from '../src/clipboard.js';
import {enrich} from '../src/context.js';
import {fileURLToPath} from 'node:url';
import packageMetadata from '../package.json' with {type:'json'};
import {rules} from '../src/rules.js';
import {filterReport,parseToolList} from '../src/tools.js';
import {analyze,annotations,csv,junit,markdown,ndjson,sarif,supportsColor,terminalReport,MAX_BYTES,exportReport,parseBaseline,redactReport} from '../src/engine.js';
import {watchFile} from '../src/watch.js';
const demoStacks=['node','pytest','go','cargo'];
const usage=`CIFuse ${packageMetadata.version} — evidence first CI triage
Usage: cifuse [scan] [file.log ... | - | --demo [${demoStacks.join('|')}]] [--format json|markdown|github|junit|sarif|csv|ndjson | --local-details] [--lang en|pt-BR]
              [--baseline report.json] [--fail-on findings|new | --fail-on-new] [--fail-on-count N] [--only TOOL[,TOOL...]] [--exclude TOOL[,TOOL...]]
              [--top N] [--max-lines N] [--redact] [--no-color] [--quiet] [--summary] [--copy] [--output PATH] [--watch]
       cifuse --list-parsers [--format json] [--lang en|pt-BR]
Exit: 0 completed, 1 threshold matched, 2 input/usage error.
Input limit: 5 MiB with names, 100 files, 100000 lines, 16384 units/line, 5000 signatures. Analysis is offline by default.
  gh run view ID --log-failed | cifuse scan -
                              Read failed job logs from the GitHub CLI.
                              Use ./scan for a log file named scan.
  cifuse scan -               Read a GitHub CLI log from stdin, when no local file is named scan.
                              Piped input is also read with no file argument (e.g. npm test 2>&1 | cifuse).
                              Pipe gh run view ID --log-failed into this command.
  --list-parsers              List registered diagnostic rule IDs and bundled demo IDs (no analysis)
  --local-details             Show filtered log and source excerpts on a local TTY only.
                              Cannot be redirected, used in CI or combined with --format or --output.
Default Markdown and JSON omit excerpts. JSON diagnosis.evidence contains the rule title only.
  --format markdown           Print Markdown with collapsible evidence for a PR or issue comment
  --format github             Print one GitHub annotation per error group and file
  --format junit              Print JUnit XML with one failing testcase per error group
  --format sarif              Print SARIF 2.1.0 with one result per error group and file
  --format csv                Print RFC 4180 CSV with one row per error group, file and signature:
                              signature,tool,severity,count,location,sample
  --format ndjson             Print one JSON object per error group and line
  --only TOOL[,TOOL...]       Keep only findings for the named tool(s); repeatable
  --exclude TOOL[,TOOL...]    Hide findings for the named tool(s); repeatable
                              Tools: maven, cargo, python, go, node, other
  --min-severity LEVEL        Keep only findings at or above LEVEL: error, warning, info
  --top N                     Show only the top N highest-count failure groups
  --fail-on-count N           Exit 1 when there are N or more failure groups, after --only/--exclude.
                              --top does not change the count.
  --max-lines N               Cap the evidence lines shown per failure group in --local-details
                              (log context and verified source snippets).
  --redact                    Also mask email addresses and temporary AWS key IDs in the report.
                              Leaves out test names with an address. Does not change --patch files.
                              Common tokens and keys are always masked.
  --no-color                  Disable ANSI colors (also respects NO_COLOR and non-TTY stdout)
  --quiet                     Print no Markdown report when there is nothing to report.
                              Other formats, exit codes and errors on stderr do not change.
  --summary                   Append the Markdown report to GITHUB_STEP_SUMMARY when set
  --copy                      Copy the shared Markdown report to the local clipboard
  --output PATH               Write the report to a new UTF-8 file instead of stdout.
                              Creates missing directories and never replaces a file.
  --watch                     Report again whenever the log file changes, until Ctrl+C. Takes one file and
                              no output, exit code, validation or repair option.
  --repo PATH                 Read tracked source/config files for context
  --repository OWNER/REPO     Link verified source locations (requires --commit)
  --commit SHA                Commit matching the supplied source checkout
  --github-run OWNER/REPO/ID   Download failed job logs (GITHUB_TOKEN optional)
  --validate '["node","--test"]' Run explicit argv in repository checkout
  --fix --patch PATH          Reproduce, repair and validate in temporary worktree
  --open-pr                   Push validated repair and open PR (git/gh auth required)
Validation executes project code. Only use trusted repositories and commands.`;
function listParsers(args) {
  const portuguese=args.some((arg,i)=>arg==='--lang'&&args[i+1]==='pt-BR');
  const invalid=()=>{throw Error(portuguese
    ? '--list-parsers aceita somente --format json e --lang en|pt-BR'
    : '--list-parsers accepts only --format json and --lang en|pt-BR');};
  const seen=new Set();
  let json=false,locale=0;
  for(let i=0;i<args.length;i++){
    const arg=args[i];
    if(seen.has(arg))invalid();
    seen.add(arg);
    if(arg==='--list-parsers')continue;
    if(arg==='--format'&&args[i+1]==='json'){json=true;i++;}
    else if(arg==='--lang'&&['en','pt-BR'].includes(args[i+1])){locale=args[++i]==='pt-BR'?1:0;}
    else invalid();
  }
  const parsers=rules.map(({id,title})=>({id,title:title[locale]}));
  if(json)console.log(JSON.stringify({parsers,demos:demoStacks},null,2));
  else console.log([
    locale?'Regras de diagnóstico registradas:':'Registered diagnostic rules:',
    ...parsers.map(({id,title})=>id+' — '+title),
    '',
    locale?'Demonstrações disponíveis (--demo):':'Available demos (--demo):',
    ...demoStacks
  ].join('\n'));
}
const errorMessage=e=>e.code||e.name!=='Error'?'Invalid input, arguments or unavailable operation':e.message;
function watchLog(path,lang,report){
  const portuguese=lang==='pt-BR',stop=new AbortController();
  process.off('SIGINT',interrupt);
  process.once('SIGINT',()=>stop.abort());
  let started=false;
  return watchFile(path,async()=>{
    if(started&&process.stdout.isTTY)process.stdout.write('\x1b[H\x1b[2J');
    try{await report();}
    catch(e){
      // A log that cannot be read at the start is an input error. Later it may be removed or half written for a moment.
      if(!started)throw e;
      const gone=await lstat(path).then(()=>false,error=>error.code==='ENOENT');
      console.error('CIFuse: '+(!gone?errorMessage(e):portuguese?'o arquivo de log não existe no momento':'the log file does not exist at the moment'));
    }
    started=true;
    const time=new Date().toTimeString().slice(0,8);
    console.error(portuguese
      ? `CIFuse: ${time}, observando ${path}. Ctrl+C encerra.`
      : `CIFuse: ${time}, watching ${path}. Press Ctrl+C to stop.`);
  },stop.signal);
}
async function main(argv) {
  const args=[...argv];
  // The catalog is metadata only: reject scan/repair/threshold options before reading anything.
  if(args.includes('--list-parsers')){listParsers(args);return;}
  const files=[],options={},only=new Set(),exclude=new Set(); let format,localDetails=false,summary=false,redacted=false,noColor=false,quiet=false,copy=false,failOn,failOnCount,top,maxLines,repo,repository,commit,githubRun,command,fix=false,patchPath,openPr=false,outputPath,watching=false,minSeverity;
  const take=()=>{const value=args.shift();if(!value||value.startsWith('--'))throw Error('Missing option value');return value;};
  if(args[0]==='scan'&&args.length>1){
    const log=await lstat('scan').catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(!log)args.shift();
  }
  while(args.length) {
    const arg=args.shift();
    if(arg==='--help'||arg==='-h'){console.log(usage);return;}
    if(arg==='--version'){console.log(packageMetadata.version);return;}
    if(arg==='--repo')repo=inputPath(take());
    else if(arg==='--repository')repository=take();
    else if(arg==='--commit')commit=take();
    else if(arg==='--github-run')githubRun=take();
    else if(arg==='--validate')command=JSON.parse(take());
    else if(arg==='--fix')fix=true;
    else if(arg==='--patch')patchPath=inputPath(take());
    else if(arg==='--open-pr')openPr=true;
    else if(arg==='--format')format=take();
    else if(arg==='--only')for(const tool of parseToolList(take(),'--only'))only.add(tool);
    else if(arg==='--exclude')for(const tool of parseToolList(take(),'--exclude'))exclude.add(tool);
    else if(arg==='--min-severity')minSeverity=take().toLowerCase();
    else if(arg==='--top')top=take();
    else if(arg==='--max-lines')maxLines=take();
    else if(arg==='--local-details')localDetails=true;
    else if(arg==='--summary')summary=true;
    else if(arg==='--redact')redacted=true;
    else if(arg==='--no-color')noColor=true;
    else if(arg==='--quiet')quiet=true;
    else if(arg==='--copy')copy=true;
    else if(arg==='--watch')watching=true;
    else if(arg==='--output')outputPath=inputPath(take());
    else if(arg==='--lang')options.lang=take();
    else if(arg==='--baseline')options.baseline=parseBaseline(await boundedRead(take()));
    else if(arg==='--fail-on')failOn=take();
    else if(arg==='--fail-on-new')failOn='new';
    else if(arg==='--fail-on-count')failOnCount=take();
    else if(arg==='--demo'){
      // Only consume known stack names: a file or stdin can follow the default demo.
      const sample=demoStacks.includes(args[0])?`demos/${args.shift()}.txt`:'build.log';
      files.push(fileURLToPath(new URL(`../examples/${sample}`,import.meta.url)));
    }
    else if(arg.startsWith('-')&&arg!=='-')throw Error('Unknown option');
    else files.push(arg);
  }
  if(localDetails && (format || !process.stdout.isTTY || process.env.CI || process.env.GITHUB_ACTIONS))
    throw Error('--local-details requires a local interactive terminal without --format or CI');
  if(localDetails&&outputPath)throw Error('--local-details cannot be combined with --output');
  if(format && !['json','markdown','github','junit','sarif','csv','ndjson'].includes(format))throw Error('Format must be json, markdown, github, junit, sarif, csv or ndjson');
  if(minSeverity&&!['error','warning','info'].includes(minSeverity))throw Error('--min-severity must be error, warning or info');
  if(top!==undefined){
    if(!/^[1-9]\d*$/.test(top)||!Number.isSafeInteger(Number(top)))throw Error('--top must be a positive integer');
    top=Number(top);
  }
  if(maxLines!==undefined){
    if(!/^[1-9]\d*$/.test(maxLines)||!Number.isSafeInteger(Number(maxLines)))throw Error('--max-lines must be a positive integer');
    maxLines=Number(maxLines);
  }
  if(options.lang&&!['en','pt-BR'].includes(options.lang))throw Error('Language must be en or pt-BR');
  if(failOn&&!['findings','new'].includes(failOn))throw Error('Threshold must be findings or new');
  if(failOn==='new'&&!options.baseline)throw Error('--fail-on new requires --baseline');
  if(failOnCount!==undefined){
    if(!/^[1-9]\d*$/.test(failOnCount)||!Number.isSafeInteger(Number(failOnCount)))throw Error('--fail-on-count must be a positive integer');
    failOnCount=Number(failOnCount);
  }
  if(command!==undefined&&!Array.isArray(command))throw Error('Expected argv array');
  if(command&&(!command.length||command.some(x=>typeof x!=='string')||!command[0]||command[0].startsWith('-')))throw Error('Invalid validation command');
  if((fix||command)&&!repo)throw Error('--fix/--validate requires --repo');
  if(openPr&&!fix)throw Error('--open-pr requires --fix');
  if(patchPath&&!fix)throw Error('--patch requires --fix');
  if(fix&&!patchPath&&!openPr)throw Error('--fix requires --patch or --open-pr');
  // A piped stdin needs no placeholder argument: `npm test 2>&1 | cifuse` reads it as stdin.
  if(!files.length&&!githubRun){
    if(!process.stdin.isTTY)files.push('-');
    else throw Error('Provide a log path, - for stdin, or --demo');
  }
  if(watching){
    if(files.length!==1||files[0]==='-'||githubRun)throw Error('--watch requires exactly one log file');
    if(format||outputPath||summary||copy||failOn||failOnCount!==undefined||command||fix)
      throw Error('--watch cannot be combined with --format, --output, --summary, --copy, --fail-on, --fail-on-count, --validate or --fix');
    return watchLog(inputPath(files[0]),options.lang,()=>main(argv.filter(arg=>arg!=='--watch')));
  }
  if(files.length>100)throw Error('Maximum 100 files');
  if(outputPath&&outputPath===patchPath)throw Error('--output and --patch must use different paths');
  // Fail before --summary, --patch or --open-pr change anything. writeNew still refuses a file created meanwhile.
  if(outputPath&&await lstat(outputPath).catch(error=>{if(error.code!=='ENOENT')throw error;}))
    throw Error('--output path already exists');
  let size=0;const sources=[];
  for(const file of files){
    const name=file==='-'?'stdin':file;
    const remaining=MAX_BYTES-size-Buffer.byteLength(name);
    if(remaining<0)throw Error('Input exceeds 5 MiB');
    const text=file==='-'?await boundedText(process.stdin,remaining):await boundedRead(file,remaining);
    size+=Buffer.byteLength(text)+Buffer.byteLength(name);if(size>MAX_BYTES)throw Error('Input exceeds 5 MiB');
    sources.push({name,text});
  }
  if(githubRun){const {runLogs}=await import('../src/github.js');const remote=await runLogs(githubRun,MAX_BYTES-size,100-sources.length);sources.push(...remote.sources);repository=remote.repository;commit=remote.commit;}
  const {readRepository,git}=repo?await import('../src/repository.js'):{};
  const code=repo?await readRepository(repo):{};
  if(repo&&commit&&git(repo,['rev-parse','HEAD'])!==commit)throw Error('Source checkout must match --commit / workflow head SHA');
  if(repo&&commit&&git(repo,['status','--porcelain','--untracked-files=no']))throw Error('Source links require an unmodified checkout');
  const report=enrich(analyze(sources,{...options,trackSeverity:Boolean(minSeverity)}),code,{repository,commit});
  const {repair,validateCommand}=fix||command?await import('../src/repair.js'):{};
  if(fix)report.repair=await repair(repo,report,{command,patchPath,openPr,repository});
  else if(command)report.validation=validateCommand(command,repo);
  if((report.validation&&!report.validation.passed)||(report.repair&&report.repair.status!=='validated'))process.exitCode=1;
  const exported=await exportReport(report,options.baseline);
  const shared=redacted?redactReport(exported):exported;
  const hasFilter=only.size||exclude.size||minSeverity;
  const filterSpec=hasFilter?{only,exclude,minSeverity}:undefined;
  const view=filterSpec?filterReport(shared,filterSpec,report):shared;
  const localView=localDetails?(filterSpec?filterReport(redacted?redactReport(report):report,filterSpec,report):(redacted?redactReport(report):report)):undefined;
  // Every Markdown copy in one run uses the same layout: --format markdown, --summary and --copy.
  const markdownOptions={top,collapsible:format==='markdown'};
  if(summary&&!outputPath)await appendSummary(markdown(view,markdownOptions),view.lang);
  const useColor=supportsColor({noColor:noColor||Boolean(outputPath),isTTY:Boolean(process.stdout.isTTY),env:process.env,format});
  const output=localDetails ? terminalReport(localView,view,{top,color:useColor,maxLines}) :
    format==='json' ? JSON.stringify(view,null,2) : format==='github' ? annotations(view,{top}) :
    format==='junit' ? junit(view,{top}) :
    format==='sarif' ? JSON.stringify(sarif(view,{top}),null,2) :
    format==='csv' ? csv(view,{top}) : format==='ndjson' ? ndjson(view,{top}) : markdown(view,{...markdownOptions,color:useColor});
  const ending=format==='csv'?'\r\n':'\n';
  const portuguese=view.lang==='pt-BR';
  // Machine formats stay valid documents, so --quiet only drops a Markdown report with nothing to report.
  const silent=quiet&&!view.summary.resolved&&!view.findings.length&&!view.testObservations?.length&&!view.testObservationsTruncated&&
    !view.testChanges?.length&&!view.validation&&!view.repair;
  if(outputPath){
    await writeNew(outputPath,output&&output+ending,[parse(outputPath).root]);
    if(summary)await appendSummary(markdown(view,markdownOptions),view.lang);
    if(!silent)console.error(portuguese?`CIFuse: relatório salvo em ${outputPath}`:`CIFuse: report written to ${outputPath}`);
  }else if(output&&!(silent&&(!format||format==='markdown')))process.stdout.write(output+ending);
  if(copy&&!copyMarkdown(markdown(view,markdownOptions)))console.error(portuguese
    ? `CIFuse: área de transferência indisponível; o relatório ainda está ${outputPath?'no arquivo de saída':'na saída padrão'}.`
    : `CIFuse: clipboard unavailable; the report is still ${outputPath?'in the output file':'on stdout'}.`);
  if((failOn==='findings'&&view.findings.length)||(failOn==='new'&&view.summary.new))process.exitCode=1;
  const groupCount=view.errorGroups.length;
  if(failOnCount!==undefined&&groupCount>=failOnCount){
    console.error(portuguese
      ? `CIFuse: grupos de falhas: ${groupCount}; limite --fail-on-count ${failOnCount} atingido`
      : `CIFuse: failure groups: ${groupCount}; --fail-on-count limit ${failOnCount} reached`);
    process.exitCode=1;
  }
}
process.stdout.on('error',e=>process.exit(e.code==='EPIPE'?(process.exitCode||0):2));
const interrupt=()=>process.exit(130);
process.once('SIGINT',interrupt);
process.once('SIGTERM',()=>process.exit(143));
main(process.argv.slice(2)).catch(e=>{
  console.error('CIFuse: '+errorMessage(e));process.exitCode=2;
});
