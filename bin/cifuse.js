#!/usr/bin/env node
import {lstat} from 'node:fs/promises';
import {appendSummary,boundedRead,boundedText,inputPath} from '../src/io.js';
import {enrich} from '../src/context.js';
import {fileURLToPath} from 'node:url';
import {analyze,annotations,junit,markdown,terminalReport,MAX_BYTES,exportReport,parseBaseline} from '../src/engine.js';
const demoStacks=['node','pytest','go','cargo'];
const usage=`CIFuse 0.2.1 — evidence first CI triage
Usage: cifuse [scan] [file.log ... | - | --demo [${demoStacks.join('|')}]] [--format json|markdown|github|junit | --local-details] [--lang en|pt-BR]
              [--baseline report.json] [--fail-on findings|new | --fail-on-new] [--top N] [--summary]
Exit: 0 completed, 1 threshold matched, 2 input/usage error.
Input limit: 5 MiB with names, 100 files, 100000 lines, 16384 units/line, 5000 signatures. Analysis is offline by default.
  gh run view ID --log-failed | cifuse scan -
                              Read failed job logs from the GitHub CLI.
                              Use ./scan for a log file named scan.
  cifuse scan -               Read a GitHub CLI log from stdin, when no local file is named scan.
                              Pipe gh run view ID --log-failed into this command.
  --local-details             Show filtered log and source excerpts on a local TTY only.
                              Cannot be redirected, used in CI or combined with --format.
Default Markdown and JSON omit excerpts. JSON diagnosis.evidence contains the rule title only.
  --format github             Print one GitHub annotation per error group and file
  --format junit              Print JUnit XML with one failing testcase per error group
  --top N                     Show only the top N highest-count failure groups
  --summary                   Append the Markdown report to GITHUB_STEP_SUMMARY when set
  --repo PATH                 Read tracked source/config files for context
  --repository OWNER/REPO     Link verified source locations (requires --commit)
  --commit SHA                Commit matching the supplied source checkout
  --github-run OWNER/REPO/ID   Download failed job logs (GITHUB_TOKEN optional)
  --validate '["node","--test"]' Run explicit argv in repository checkout
  --fix --patch PATH          Reproduce, repair and validate in temporary worktree
  --open-pr                   Push validated repair and open PR (git/gh auth required)
Validation executes project code. Only use trusted repositories and commands.`;
async function main() {
  const args=process.argv.slice(2), files=[],options={}; let format,localDetails=false,summary=false,failOn,top,repo,repository,commit,githubRun,command,fix=false,patchPath,openPr=false;
  const take=()=>{const value=args.shift();if(!value||value.startsWith('--'))throw Error('Missing option value');return value;};
  if(args[0]==='scan'&&args.length>1){
    const log=await lstat('scan').catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(!log)args.shift();
  }
  while(args.length) {
    const arg=args.shift();
    if(arg==='--help'||arg==='-h'){console.log(usage);return;}
    if(arg==='--version'){console.log('0.2.1');return;}
    if(arg==='--repo')repo=inputPath(take());
    else if(arg==='--repository')repository=take();
    else if(arg==='--commit')commit=take();
    else if(arg==='--github-run')githubRun=take();
    else if(arg==='--validate')command=JSON.parse(take());
    else if(arg==='--fix')fix=true;
    else if(arg==='--patch')patchPath=inputPath(take());
    else if(arg==='--open-pr')openPr=true;
    else if(arg==='--format')format=take();
    else if(arg==='--top')top=take();
    else if(arg==='--local-details')localDetails=true;
    else if(arg==='--summary')summary=true;
    else if(arg==='--lang')options.lang=take();
    else if(arg==='--baseline')options.baseline=parseBaseline(await boundedRead(take()));
    else if(arg==='--fail-on')failOn=take();
    else if(arg==='--fail-on-new')failOn='new';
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
  if(format && !['json','markdown','github','junit'].includes(format))throw Error('Format must be json, markdown, github or junit');
  if(top!==undefined){
    if(!/^[1-9]\d*$/.test(top)||!Number.isSafeInteger(Number(top)))throw Error('--top must be a positive integer');
    top=Number(top);
  }
  if(options.lang&&!['en','pt-BR'].includes(options.lang))throw Error('Language must be en or pt-BR');
  if(failOn&&!['findings','new'].includes(failOn))throw Error('Threshold must be findings or new');
  if(failOn==='new'&&!options.baseline)throw Error('--fail-on new requires --baseline');
  if(command!==undefined&&!Array.isArray(command))throw Error('Expected argv array');
  if(command&&(!command.length||command.some(x=>typeof x!=='string')||!command[0]||command[0].startsWith('-')))throw Error('Invalid validation command');
  if((fix||command)&&!repo)throw Error('--fix/--validate requires --repo');
  if(openPr&&!fix)throw Error('--open-pr requires --fix');
  if(patchPath&&!fix)throw Error('--patch requires --fix');
  if(fix&&!patchPath&&!openPr)throw Error('--fix requires --patch or --open-pr');
  if(!files.length&&!githubRun)throw Error('Provide a log path, - for stdin, or --demo');
  if(files.length>100)throw Error('Maximum 100 files');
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
  const report=enrich(analyze(sources,options),code,{repository,commit});
  const {repair,validateCommand}=fix||command?await import('../src/repair.js'):{};
  if(fix)report.repair=await repair(repo,report,{command,patchPath,openPr,repository});
  else if(command)report.validation=validateCommand(command,repo);
  if((report.validation&&!report.validation.passed)||(report.repair&&report.repair.status!=='validated'))process.exitCode=1;
  const shared=await exportReport(report,options.baseline);
  if(summary)await appendSummary(markdown(shared,{top}),shared.lang);
  const output=localDetails ? terminalReport(report,shared,{top}) :
    format==='json' ? JSON.stringify(shared,null,2) : format==='github' ? annotations(shared,{top}) :
    format==='junit' ? junit(shared,{top}) : markdown(shared,{top});
  if(output)console.log(output);
  if((failOn==='findings'&&shared.findings.length)||(failOn==='new'&&shared.summary.new))process.exitCode=1;
}
process.stdout.on('error',e=>process.exit(e.code==='EPIPE'?(process.exitCode||0):2));
process.once('SIGINT',()=>process.exit(130));
process.once('SIGTERM',()=>process.exit(143));
main().catch(e=>{
  const message=e.code||e.name!=='Error'?'Invalid input, arguments or unavailable operation':e.message;
  console.error('CIFuse: '+message);process.exitCode=2;
});
