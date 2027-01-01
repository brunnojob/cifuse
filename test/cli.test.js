import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {analyze,annotations,junit,markdown,supportsColor} from '../src/engine.js';
import {rules} from '../src/rules.js';
const cli=(...args)=>spawnSync(process.execPath,['bin/cifuse.js',...args],{encoding:'utf8'});
test('local TTY distinguishes TS2322 messages at one position while exports stay private',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-local-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'test.log'),baseline=join(dir,'previous.json');
  await writeFile(file,[
    'TOKEN=neverDisplayThis',
    'src/a.ts(8,2): error TS2322: Type AlphaType is not assignable to BetaType.',
    'src/a.ts(8,2): error TS2322: Type GammaType is not assignable to DeltaType.'
  ].join('\n'));
  const json=cli(file,'--format','json');
  assert.equal(json.status,0);
  await writeFile(baseline,json.stdout);
  const report=JSON.parse(json.stdout);
  assert.equal(report.findings.length,2);
  for(const finding of report.findings){
    assert.deepEqual(finding.diagnosis.evidence,[finding.title]);
    assert.deepEqual(finding.locations[0].context,[]);
  }
  const env={...process.env};
  delete env.CI;
  delete env.GITHUB_ACTIONS;
  // Exercise the same stdout gate on Windows and POSIX without a PTY dependency.
  const tty=(args,extra={})=>spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js',file,...args
  ],{env:{...env,...extra},encoding:'utf8'});
  const local=tty(['--local-details','--baseline',baseline,'--fail-on','new']);
  assert.equal(local.status,0,local.stderr);
  assert.match(local.stdout,/^  > src\/a\.ts\(8,2\): .*AlphaType.*BetaType/m);
  assert.match(local.stdout,/^  > .*GammaType.*DeltaType/m);
  assert.equal(local.stdout.match(/· existing/g)?.length,2);
  assert.match(local.stdout, /\| New \| Resolved \| Unchanged \|\n[^\n]+\n\| 0 \| 0 \| 2 \|/);
  assert.doesNotMatch(local.stdout,/neverDisplayThis/);
  for(const result of [json,cli(file),tty([]),tty(['--format','markdown'])])
    assert.doesNotMatch(result.stdout,/AlphaType|GammaType|neverDisplayThis/);
  for(const result of [cli(file,'--local-details'),tty(['--local-details','--format','json']),
    tty(['--format','markdown','--local-details']),tty(['--local-details'],{CI:'true'}),
    tty(['--local-details'],{GITHUB_ACTIONS:'true'})]){
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.doesNotMatch(result.stderr,/AlphaType|GammaType|neverDisplayThis/);
  }
});
test('--redact masks addresses in every output and keeps lines, files and baselines',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-redact-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'jane@example.com.log');
  await writeFile(file,'setup\nError: cannot notify jane@example.com\nError: cannot notify joe@example.org\nAuthorization: Bearer abc.def\n');
  const run=(...args)=>cli(file,...args);
  const plain=JSON.parse(run('--format','json').stdout), masked=JSON.parse(run('--format','json','--redact').stdout);
  assert.equal(plain.findings.length,2);
  assert.deepEqual(masked.findings.map(f=>f.signature),plain.findings.map(f=>f.signature));
  assert.deepEqual(masked.findings.map(f=>f.locations.map(l=>l.line)),[[2],[3]]);
  for(const format of ['json','markdown','github','junit','sarif']){
    const result=run('--format',format,'--redact');
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/REDACTED/);
    assert.doesNotMatch(result.stdout,/jane|example\.(?:com|org)/);
  }
  const env={...process.env};delete env.CI;delete env.GITHUB_ACTIONS;
  const local=spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js',file,'--local-details','--redact'],{env,encoding:'utf8'});
  assert.equal(local.status,0,local.stderr);
  assert.equal(local.stdout.match(/^  > Error: cannot notify \[REDACTED\]$/gm)?.length,2);
  assert.doesNotMatch(local.stdout,/jane|joe|abc\.def/);
  const baseline=join(dir,'base.json');await writeFile(baseline,JSON.stringify(masked));
  assert.equal(run('--baseline',baseline,'--fail-on','new').status,0);
});
test('--list-parsers lists every registered rule and available demo in text and JSON',async()=>{
  for(const [lang,locale] of [['en',0],['pt-BR',1]]){
    const text=cli('--list-parsers','--lang',lang);
    assert.equal(text.status,0,text.stderr);
    assert.equal(text.stderr,'');
    const json=cli('--format','json','--list-parsers','--lang',lang);
    assert.equal(json.status,0,json.stderr);
    assert.equal(json.stderr,'');
    const catalog=JSON.parse(json.stdout);
    assert.deepEqual(catalog.parsers,rules.map(({id,title})=>({id,title:title[locale]})));
    assert.deepEqual([...catalog.demos].sort(),(await readdir('examples/demos')).map(file=>file.replace(/\.txt$/,'')).sort());
    for(const {id,title} of catalog.parsers)assert.ok(text.stdout.includes(id+' — '+title));
    for(const id of catalog.demos)assert.ok(text.stdout.includes(id));
  }
});

test('--quiet prints nothing for a clean log and keeps findings, machine formats and exit codes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-quiet-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const clean=join(dir,'clean.log'),failed=join(dir,'failed.log'),saved=join(dir,'saved.md');
  await writeFile(clean,'setup\nall done\n');
  await writeFile(failed,'src/a.ts(8,2): error TS2322: Type A is not assignable to B.\n');
  assert.match(cli(clean).stdout,/failure report/);
  for(const args of [[],['--format','markdown'],['--lang','pt-BR'],['--fail-on','findings']]){
    const result=cli(clean,'--quiet',...args);
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout,'',args.join(' '));
    assert.equal(result.stderr,'',args.join(' '));
  }
  for(const format of ['json','junit','sarif']){
    const loud=cli(clean,'--format',format),quiet=cli(clean,'--quiet','--format',format);
    assert.equal(quiet.status,0,quiet.stderr);
    assert.notEqual(quiet.stdout,'');
    assert.equal(quiet.stdout,loud.stdout);
  }
  const output=cli(clean,'--quiet','--output',saved);
  assert.equal(output.status,0,output.stderr);
  assert.equal(output.stdout+output.stderr,'');
  assert.equal(await readFile(saved,'utf8'),cli(clean).stdout);
  const loud=cli(failed,'--fail-on','findings'),quiet=cli(failed,'--quiet','--fail-on','findings');
  assert.equal(quiet.status,1);
  assert.equal(quiet.stdout,loud.stdout);
  const baseline=join(dir,'baseline.json');
  await writeFile(baseline,cli(failed,'--format','json').stdout);
  const resolved=cli(clean,'--baseline',baseline,'--quiet');
  assert.equal(resolved.status,0);
  assert.match(resolved.stdout,/\| 0 \| 1 \| 0 \|/);
  const missing=cli(join(dir,'missing.log'),'--quiet');
  assert.equal(missing.status,2);
  assert.match(missing.stderr,/^CIFuse: /);
});

test('--quiet still prints a failed validation of a log without findings',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-quiet-validate-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const log=join(dir,'clean.log');
  await writeFile(log,'all done\n');
  assert.equal(spawnSync('git',['init','-q',dir]).status,0);
  const result=cli(log,'--quiet','--repo',dir,'--validate',JSON.stringify([process.execPath,'-e','process.exit(1)']));
  assert.equal(result.status,1,result.stderr);
  assert.match(result.stdout,/## Validation/);
});

test('--list-parsers cannot silently ignore scan or side-effect options',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-parser-list-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const output=join(dir,'report.json');
  for(const args of [
    ['--demo'],['-'],['examples/build.log'],['scan'],['--fail-on','findings'],['--fail-on-new'],
    ['--baseline','missing.json'],['--output',output],['--summary'],['--copy'],
    ['--repo',dir],['--validate','["node","--version"]'],['--fix'],['--open-pr'],
    ['--github-run','invalid-run'],['--local-details'],['--format','sarif'],['--lang','xx'],
  ]){
    const result=cli('--list-parsers',...args);
    assert.equal(result.status,2,args.join(' '));
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/CIFuse: .*--list-parsers/);
  }
  assert.deepEqual(await readdir(dir),[]);
  assert.equal(cli('--demo','--fail-on','findings').status,1);
});

test('demo produces parseable JSON',()=>{const r=cli('--demo','--format','json');assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).summary.signals,7);});
for(const [stack,signatures,groups] of [
  ['node',2,[['ERR_MODULE_NOT_FOUND',2],['test-failure',1]]],
  ['pytest',2,[['AssertionError',2]]],
  ['go',2,[['timeout',1],['test-failure',2]]],
  ['cargo',2,[['E0308',2],['E0425',1]]]
]){
  test(`--demo ${stack} groups the bundled diagnostics`,()=>{
    const result=cli('--demo',stack,'--format','json');
    assert.equal(result.status,0,result.stderr);
    const report=JSON.parse(result.stdout);
    assert.equal(report.summary.files,1);
    assert.equal(report.summary.groups,signatures);
    assert.deepEqual(report.errorGroups.map(g=>[g.code??g.rule,g.count]),groups);
  });
}
test('a log path after --demo still adds a second input',()=>{
  const result=cli('--demo','examples/build.log','--format','json');
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).summary.signals,14);
});
test('threshold and invalid arguments use distinct exit codes',()=>{assert.equal(cli('--demo','--fail-on','findings').status,1);for(const args of [['--nope'],['--demo','--format','xml'],['--demo','--lang','xx'],['--demo','--fail-on','new'],['--demo','--fail-on-new'],['absent.log']])assert.equal(cli(...args).status,2);});
test('JUnit maps each error group once and preserves log evidence without excerpts',()=>{
  const run=(...args)=>spawnSync(process.execPath,['bin/cifuse.js','-','--format','junit',...args],{
    input:['src/a.ts(2,1): error TS2322: Type PrivateType',
      'src/a.ts(3,1): error TS2322: Type OtherPrivateType',
      'src/b.ts(4,1): error TS2322: Type ThirdPrivateType',
      'fatal: TOKEN=neverDisplayThis'].join('\n'),encoding:'utf8'});
  const result=run();
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(result.stdout,/<testsuite name="CIFuse" tests="2" failures="2" errors="0" skipped="0">/);
  assert.equal(result.stdout.match(/<testcase /g)?.length,2);
  assert.match(result.stdout,/<testcase classname="CIFuse" name="TS2322 · Static type or compiler diagnostic">/);
  assert.match(result.stdout,/src\/a\.ts · .*stdin:1/);
  assert.match(result.stdout,/src\/b\.ts · .*stdin:3/);
  assert.doesNotMatch(result.stdout,/PrivateType|neverDisplayThis/);
  assert.equal(run('--fail-on','findings').status,1);
  const top=run('--top','1','--lang','pt-BR');
  assert.equal(top.status,0,top.stderr);
  assert.match(top.stdout,/tests="1" failures="1"/);
  assert.match(top.stdout,/<system-out>\+1 grupo oculto<\/system-out>/);
  assert.equal(run('--top','1','--fail-on','findings').status,1);
  assert.match(spawnSync(process.execPath,['bin/cifuse.js','-','--format','junit'],{
    input:'all good',encoding:'utf8'}).stdout,/tests="0" failures="0"/);
});

test('JUnit escapes XML metacharacters and removes invalid XML characters',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-junit-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  // Windows disallows several XML-sensitive characters in file names.
  const file=join(dir,"a&b's.log");
  await writeFile(file,'fatal: private details');
  const result=cli(file,'--format','junit');
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/a&amp;b&apos;s\.log:1/);
  assert.doesNotMatch(result.stdout,/private details/);
  const xml=junit(analyze([{name:"x<&>\"'\u0001\uFFFE😀.log",text:'fatal: private details'}]));
  assert.ok(xml.includes('x&lt;&amp;&gt;&quot;&apos;  😀.log:1'));
  assert.doesNotMatch(xml,/private details|[\u0001\uFFFE]/);
});

test('--fail-on-count fails only when error groups reach the threshold',()=>{
  // examples/build.log has 4 error groups and 5 signatures.
  const log='examples/build.log';
  const plain=cli(log,'--format','json');
  const below=cli(log,'--format','json','--fail-on-count','5');
  assert.equal(below.status,0,below.stderr);
  assert.equal(below.stderr,'');
  assert.equal(below.stdout,plain.stdout);
  const equal=cli(log,'--format','json','--fail-on-count','4');
  assert.equal(equal.status,1);
  assert.equal(equal.stderr,'CIFuse: failure groups: 4; --fail-on-count limit 4 reached\n');
  assert.equal(equal.stdout,plain.stdout);
  const above=cli(log,'--fail-on-count','3','--lang','pt-BR');
  assert.equal(above.status,1);
  assert.equal(above.stderr,'CIFuse: grupos de falhas: 4; limite --fail-on-count 3 atingido\n');
});
test('--fail-on-count ignores --top, follows tool filters and combines with --fail-on',()=>{
  const log='examples/build.log';
  assert.equal(cli(log,'--top','1','--fail-on-count','4').status,1);
  assert.equal(cli(log,'--exclude','node','--fail-on-count','4').status,0);
  assert.equal(cli(log,'--fail-on','findings','--fail-on-count','5').status,1);
});
test('--fail-on-count rejects values that are not positive integers',()=>{
  for(const args of [[],['0'],['-1'],['1.5'],['abc'],['1e2'],['9007199254740993']]){
    const result=cli('--demo','--fail-on-count',...args);
    assert.equal(result.status,2,args.join());
    assert.equal(result.stdout,'');
  }
  assert.match(cli('--demo','--fail-on-count','0').stderr,/--fail-on-count must be a positive integer/);
});
test('stdin redacts and Portuguese works',()=>{const r=spawnSync(process.execPath,['bin/cifuse.js','-','--lang','pt-BR'],{input:'Error: TOKEN=veryprivate',encoding:'utf8'});assert.equal(r.status,0);assert.ok(!r.stdout.includes('veryprivate'));assert.match(r.stdout,/relatório/);});
test('baseline counts distinct signatures, not error codes or occurrences',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-delta-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const log=join(dir,'build.log'),base=join(dir,'previous.json');
  await writeFile(log,'fatal: stable\nfatal: fixed alpha\nfatal: fixed beta');
  const before=cli(log,'--format','json');
  assert.equal(before.status,0,before.stderr);
  await writeFile(base,before.stdout);
  await writeFile(log,'fatal: stable\nfatal: stable\nfatal: added alpha\nfatal: added beta\nfatal: added gamma');
  const args=[log,'--baseline',base];
  const json=cli(...args,'--format','json','--fail-on','new');
  assert.equal(json.status,1,json.stderr);
  const {summary}=JSON.parse(json.stdout);
  assert.deepEqual([summary.new,summary.resolved,summary.unchanged],[3,2,1]);
  const alias=cli(...args,'--format','json','--fail-on-new');
  assert.equal(alias.status,json.status,alias.stderr);
  assert.equal(alias.stdout,json.stdout);
  const md=cli(...args,'--format','markdown','--lang','pt-BR');
  assert.equal(md.status,0,md.stderr);
  assert.match(md.stdout,/\| Novas \| Resolvidas \| Inalteradas \|\n[^\n]+\n\| 3 \| 2 \| 1 \|/);
  assert.doesNotMatch(cli(log).stdout,/Unchanged/);
  await writeFile(log,'fatal: stable\nfatal: stable');
  assert.equal(cli(...args,'--fail-on-new').status,0);
});

test('scan reads a piped gh run view log and scans files',()=>{
  const input=['22','24'].map(v=>`test (${v})\tRun npm test\t2026-01-01T10:00:00.1234567Z src/a.ts(3,5): error TS2322: Type A`).join('\n');
  const run=(...args)=>spawnSync(process.execPath,['bin/cifuse.js',...args,'--format','json'],{input,encoding:'utf8'});
  const piped=run('scan','-');
  assert.equal(piped.status,0,piped.stderr);
  const report=JSON.parse(piped.stdout);
  assert.equal(report.summary.groups,1);
  assert.equal(report.summary.signals,2);
  assert.equal(report.errorGroups[0].files[0].path,'src/a.ts');
  assert.equal(run('-').stdout,piped.stdout);
  assert.equal(cli('scan','examples/build.log','--format','json').stdout,cli('examples/build.log','--format','json').stdout);
  assert.equal(cli('scan').status,2);
});
test('baseline CLI compares reports',async()=>{const dir=await mkdtemp(join(tmpdir(),'cifuse-'));try{const path=join(dir,'baseline.json');await writeFile(path,cli('--demo','--format','json').stdout);assert.equal(cli('--demo','--baseline',path,'--fail-on','new').status,0);}finally{await rm(dir,{recursive:true,force:true});}});
test('Action wrapper handles shell metacharacters as a literal filename',async()=>{const dir=await mkdtemp(join(tmpdir(),'cifuse-'));try{const path=join(dir,'log ; echo injected.txt'),summary=join(dir,'summary');await writeFile(path,'ENOSPC');const r=spawnSync(process.execPath,['src/action.js'],{env:{...process.env,RUNNER_TEMP:dir,CIFUSE_LOG:path,GITHUB_STEP_SUMMARY:summary},encoding:'utf8'});assert.equal(r.status,0);assert.match(await readFile(summary,'utf8'),/storage exhausted/);}finally{await rm(dir,{recursive:true,force:true});}});
test('Action emits counts and nested JSON artifact even when threshold fails',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cifuse-'));try{
 const output=join(dir,'nested','report.json'),summary=join(dir,'summary'),stepOutput=join(dir,'outputs');
 const r=spawnSync(process.execPath,['src/action.js'],{env:{...process.env,RUNNER_TEMP:dir,CIFUSE_LOG:'examples/build.log',CIFUSE_RUN:'',CIFUSE_FAIL_ON:'findings',CIFUSE_OUTPUT:output,GITHUB_STEP_SUMMARY:summary,GITHUB_OUTPUT:stepOutput},encoding:'utf8'});
 assert.equal(r.status,1);
 const report=JSON.parse(await readFile(output,'utf8'));
 assert.equal(report.summary.groups,5);
 assert.equal(report.errorGroups.length,4);
 assert.match(await readFile(stepOutput,'utf8'),/groups=5\nsignals=7\nnew=\nresolved=\n/);
 assert.match(await readFile(summary,'utf8'),/## TS2322 · [^\n]+ \(3\)[\s\S]*### Source file: src\/api\.ts \(2\)[\s\S]*### Source file: src\/worker\.ts \(1\)/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('Action rejects conflicting sources and invalid comment settings',()=>{
 for(const env of [{CIFUSE_LOG:'examples/build.log',CIFUSE_RUN:'a/b/1'},{CIFUSE_LOG:'examples/build.log',CIFUSE_COMMENT:'yes'},{CIFUSE_LOG:'examples/build.log',CIFUSE_OUTPUT:'bad\noutput'}]){
 const r=spawnSync(process.execPath,['src/action.js'],{env:{...process.env,...env},encoding:'utf8'});assert.notEqual(r.status,0);
 }
});
test('GitHub format prints one redacted annotation per error group and file',()=>{
  const r=spawnSync(process.execPath,['bin/cifuse.js','-','--format','github'],{encoding:'utf8',input:[
    'src/a.ts(8,2): error TS2322: TOKEN=neverDisplayThis AlphaType',
    'src/a.ts(9,2): error TS2322: Type GammaType is not assignable to DeltaType.',
    'src/b,c.ts(3,1): error TS2304: Cannot find name 100%.',
    'ENOSPC: no space left on device'
  ].join('\n')});
  assert.equal(r.status,0,r.stderr);
  const rows=r.stdout.trimEnd().split('\n');
  assert.equal(rows.length,3);
  assert.match(rows[0],/^::error title=TS2322 · [^:,]+::src\/a\.ts · ×2 · .+first seen: stdin:1\)$/);
  assert.match(rows[2],/^::error title=[^:,]+::×1 · .+first seen: stdin:4\)$/);
  assert.doesNotMatch(r.stdout,/neverDisplayThis|AlphaType|GammaType/);
});
test('GitHub annotations escape workflow command syntax',()=>{
  const finding={signature:'s',title:'a:b,c%\r\n::warning::x',hint:'100%\r\n::set-output name=x::y',codeLocations:[{path:'src/a,b:c%.ts',line:4,verified:true}]};
  const file=(path,kind)=>({path,kind,count:1,findings:[{signature:'s',firstLocation:{file:'x\n::error::y',line:1}}]});
  const rows=annotations({lang:'en',findings:[finding],errorGroups:[{code:null,title:finding.title,files:[file('src/a,b:c%.ts','source'),file('/abs/z.ts','source')]}]}).split('\n');
  assert.equal(rows.length,2);
  assert.ok(rows[0].startsWith('::error file=src/a%2Cb%3Ac%25.ts,line=4,title=a%3Ab%2Cc%25%0D%0A%3A%3Awarning%3A%3Ax::×1 · 100%25%0D%0A::set-output'));
  assert.match(rows[1],/^::error title=[^,]+::\/abs\/z\.ts · ×1/);
  assert.match(rows[0], /x%0A::error::y/);
});
test('GitHub format prints nothing without findings',()=>{
  const r=spawnSync(process.execPath,['bin/cifuse.js','-','--format','github'],{input:'all good',encoding:'utf8'});
  assert.equal(r.status,0);assert.equal(r.stdout,'');
});
test('summary option appends the redacted report only when the variable is set',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-summary-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const summary=join(dir,'summary');
  await writeFile(summary,'before\n');
  const run=extra=>{
    const env={...process.env,...extra};
    if(!extra.GITHUB_STEP_SUMMARY)delete env.GITHUB_STEP_SUMMARY;
    return spawnSync(process.execPath,['bin/cifuse.js','-','--format','github','--summary','--lang','pt-BR','--fail-on','findings'],
      {input:'src/a.ts(8,2): error TS2322: TOKEN=neverDisplayThis',encoding:'utf8',env});
  };
  assert.equal(run({}).status,1);
  assert.equal(await readFile(summary,'utf8'),'before\n');
  const r=run({GITHUB_STEP_SUMMARY:summary});
  assert.equal(r.status,1,r.stderr);
  assert.match(r.stdout,/^::error .*primeira ocorrência/);
  const text=await readFile(summary,'utf8');
  assert.match(text,/^before\n# CIFuse — relatório de falhas/);
  assert.doesNotMatch(text,/neverDisplayThis/);
});

test('GitHub annotations attach only one unambiguous verified source location', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-annotations-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const git=args=>spawnSync('git',args,{cwd:dir,encoding:'utf8'});
  assert.equal(git(['init','-q']).status,0);
  await writeFile(join(dir,'app.ts'),'const value: string = 1;\n');
  assert.equal(git(['add','app.ts']).status,0);
  const result=spawnSync(process.execPath,['bin/cifuse.js','-','--format','github','--repo',dir],
    {input:'app.ts(1,1): error TS2322: Type number is not assignable to type string.',encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/^::error file=app\.ts,line=1,title=TS2322/);
});
test('GitHub summary stops at the budget across repeated appends', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-summary-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const summary=join(dir,'summary');
  const initial='x'.repeat(900*1024-120);
  await writeFile(summary,initial);
  for(let i=0;i<3;i++){
    const result=spawnSync(process.execPath,['bin/cifuse.js','--demo','--summary','--lang','pt-BR'],
      {encoding:'utf8',env:{...process.env,GITHUB_STEP_SUMMARY:summary}});
    assert.equal(result.status,0,result.stderr);
  }
  const written=await readFile(summary,'utf8');
  assert.ok(written.startsWith(initial));
  assert.equal((written.match(/Resumo truncado/g)??[]).length,1);
  assert.ok(Buffer.byteLength(written)<=900*1024);
});

test('piped stdin is read without a file argument',()=>{
  const result=spawnSync(process.execPath,['bin/cifuse.js','--format','json'],{input:'Error: connect ECONNREFUSED host\n',encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.summary.files,1);
  assert.equal(report.findings[0].locations[0].file,'stdin');
});

test('a local file named scan remains usable alongside piped stdin', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-scan-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'scan'),'ENOSPC');
  const cliPath=join(process.cwd(),'bin','cifuse.js');
  const result=spawnSync(process.execPath,[cliPath,'scan','-','--format','json'],
    {input:'Error: connect ECONNREFUSED host',encoding:'utf8',cwd:dir});
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.summary.files,2);
  assert.deepEqual(report.findings.map(f=>f.locations[0].file),['scan','stdin']);
});

test('--max-lines caps evidence snippet lines per group around the failing line',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-maxlines-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'build.log');
  await writeFile(file,['line one','line two','Error: connect ECONNREFUSED host','line four','line five'].join('\n'));
  const env={...process.env}; delete env.CI; delete env.GITHUB_ACTIONS;
  const local=(...args)=>spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js',file,'--local-details',...args
  ],{env,encoding:'utf8'});
  const full=local();
  assert.equal(full.status,0,full.stderr);
  assert.match(full.stdout,/^    line two\n  > Error: connect ECONNREFUSED host\n    line four$/m);
  const one=local('--max-lines','1');
  assert.equal(one.status,0,one.stderr);
  assert.match(one.stdout,/^  > Error: connect ECONNREFUSED host\n  … 2 more line\(s\) truncated$/m);
  assert.doesNotMatch(one.stdout,/line two|line four/);
  const two=local('--max-lines','2');
  assert.equal(two.status,0,two.stderr);
  assert.match(two.stdout,/^  > Error: connect ECONNREFUSED host\n    line four\n  … 1 more line\(s\) truncated$/m);
  const pt=local('--max-lines','1','--lang','pt-BR');
  assert.match(pt.stdout,/linha\(s\) truncada\(s\)/);
  for(const bad of [['--max-lines'],['--max-lines','0'],['--max-lines','-1'],['--max-lines','1.5'],['--max-lines','abc']]){
    const result=local(...bad);
    assert.equal(result.status,2,bad.join(' '));
    assert.match(result.stderr,/Missing option value|--max-lines must be a positive integer/);
  }
});

test('--top caps grouped output by highest impact across Markdown, local text and GitHub annotations',()=>{
  // Order puts the smallest group first to verify ranking by occurrence count.
  const input=[
    'ENOSPC',
    'TimeoutError: slow call',
    'TimeoutError: slow call',
    'src/a.ts(1,1): error TS2322: bad',
    'src/a.ts(1,1): error TS2322: bad',
    'src/a.ts(1,1): error TS2322: bad',
    'src/a.ts(1,1): error TS2322: bad',
    'Error: connect ECONNREFUSED host',
    'Error: connect ECONNREFUSED host',
    'Error: connect ECONNREFUSED host'
  ].join('\n');
  const run=(...args)=>spawnSync(process.execPath,['bin/cifuse.js','-',...args],{input,encoding:'utf8'});

  const headings=text=>text.match(/^## .+ \(\d+\)$/gm);
  const top1=run('--top','1');
  assert.equal(top1.status,0,top1.stderr);
  assert.match(top1.stdout,/4 groups · 4 signatures · 10 signals/);
  assert.deepEqual(headings(top1.stdout),['## TS2322 · Static type or compiler diagnostic (4)']);
  assert.match(top1.stdout,/\+3 more groups hidden$/m);

  const top3=run('--top','3','--format','markdown');
  assert.equal(top3.status,0,top3.stderr);
  assert.deepEqual(headings(top3.stdout),[
    '## TS2322 · Static type or compiler diagnostic (4)',
    '## ECONNREFUSED · Network or name resolution failure (3)',
    '## Operation timed out (2)'
  ]);
  assert.match(top3.stdout,/\+1 more group hidden$/m);

  const top3Pt=run('--top','3','--lang','pt-BR');
  assert.equal(top3Pt.status,0,top3Pt.stderr);
  assert.match(top3Pt.stdout,/\+1 grupo oculto$/m);

  const top1Pt=run('--top','1','--lang','pt-BR');
  assert.equal(top1Pt.status,0,top1Pt.stderr);
  assert.match(top1Pt.stdout,/\+3 grupos ocultos$/m);

  const top99=run('--top','99');
  assert.equal(top99.status,0,top99.stderr);
  assert.equal(headings(top99.stdout)?.length,4);
  assert.doesNotMatch(top99.stdout,/more groups? hidden/);

  const env={...process.env};
  delete env.CI;
  delete env.GITHUB_ACTIONS;
  const local=spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js','-','--local-details','--top','1'
  ],{input,env,encoding:'utf8'});
  assert.equal(local.status,0,local.stderr);
  assert.deepEqual(headings(local.stdout),['## TS2322 · Static type or compiler diagnostic (4)']);
  assert.match(local.stdout,/\+3 more groups hidden$/m);

  const gh=run('--top','1','--format','github');
  assert.equal(gh.status,0,gh.stderr);
  const rows=gh.stdout.trimEnd().split('\n');
  assert.equal(rows.length,2);
  assert.match(rows[0],/^::error title=TS2322 · /);
  assert.equal(rows[1],'::notice title=CIFuse::+3 more groups hidden');

  const json=run('--top','1','--format','json');
  assert.equal(json.status,0,json.stderr);
  assert.equal(JSON.parse(json.stdout).errorGroups.length,4);

  for(const bad of [['--top'],['--top','0'],['--top','-1'],['--top','1.5'],['--top','abc'],['--top','1e2'],['--top','+1'],['--top','9007199254740993']]){
    const result=cli('--demo',...bad);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/Missing option value|--top must be a positive integer/);
  }
  assert.throws(()=>markdown({lang:'en',summary:{groups:0,signals:0,lines:0},findings:[],errorGroups:[]},{top:0}),RangeError);
  assert.throws(()=>annotations({lang:'en',findings:[],errorGroups:[]},{top:1.5}),RangeError);
});

test('supportsColor checks TTY, --no-color, NO_COLOR, TERM, and explicit format',()=>{
  assert.equal(supportsColor({isTTY:true,env:{}}),true);
  assert.equal(supportsColor({isTTY:false,env:{}}),false);
  assert.equal(supportsColor({isTTY:true,noColor:true,env:{}}),false);
  assert.equal(supportsColor({isTTY:true,env:{NO_COLOR:'1'}}),false);
  assert.equal(supportsColor({isTTY:true,env:{NO_COLOR:'0'}}),false);
  assert.equal(supportsColor({isTTY:true,env:{NO_COLOR:''}}),true);
  assert.equal(supportsColor({isTTY:true,env:{TERM:'dumb'}}),false);
  for(const format of ['markdown','json','github','junit'])
    assert.equal(supportsColor({isTTY:true,env:{},format}),false);
  assert.equal(supportsColor(),false);
});

test('--no-color, NO_COLOR, and non-TTY disable ANSI escape codes in CLI output',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-color-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const summary=join(dir,'summary.md');
  const baseEnv={...process.env};
  delete baseEnv.NO_COLOR;
  delete baseEnv.CI;
  delete baseEnv.GITHUB_ACTIONS;
  delete baseEnv.TERM;
  const tty=(args,extra={})=>spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js','--demo',...args
  ],{env:{...baseEnv,...extra},encoding:'utf8'});
  const ansi=/\x1b\[[0-9;]*m/;

  // Interactive TTY without opt-out emits ANSI styling.
  const coloredDefault=tty([]);
  assert.equal(coloredDefault.status,0,coloredDefault.stderr);
  assert.match(coloredDefault.stdout,ansi);

  const coloredLocal=tty(['--local-details','--summary'],{GITHUB_STEP_SUMMARY:summary});
  assert.equal(coloredLocal.status,0,coloredLocal.stderr);
  assert.match(coloredLocal.stdout,ansi);
  // Summary file always stays plain Markdown without ANSI codes.
  assert.doesNotMatch(await readFile(summary,'utf8'),/\x1b\[/);

  // Empty NO_COLOR does not disable colors per no-color.org.
  const emptyNoColor=tty([],{NO_COLOR:''});
  assert.equal(emptyNoColor.status,0,emptyNoColor.stderr);
  assert.match(emptyNoColor.stdout,ansi);

  // --no-color, non-empty NO_COLOR, TERM=dumb, non-TTY, and explicit formats emit plain output.
  for(const result of [
    cli('--demo'),
    tty(['--no-color']),
    tty(['--local-details','--no-color']),
    tty(['--no-color','--lang','pt-BR']),
    tty([],{NO_COLOR:'1'}),
    tty(['--local-details'],{NO_COLOR:'0'}),
    tty([],{TERM:'dumb'}),
    tty(['--format','markdown']),
    tty(['--format','json']),
    tty(['--format','github']),
    tty(['--format','junit'])
  ]){
    assert.equal(result.status,0,result.stderr);
    assert.doesNotMatch(result.stdout,/\x1b\[/);
  }
});
test('--output writes each format to a new file and only a confirmation to stderr',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-output-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for(const format of ['json','markdown','github','junit','sarif']){
    const path=join(dir,'missing','parents',format);
    const result=cli('--demo','--format',format,'--output',path);
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout,'');
    assert.equal(result.stderr,`CIFuse: report written to ${path}\n`);
    assert.equal(await readFile(path,'utf8'),cli('--demo','--format',format).stdout);
  }
  const report=join(dir,'relatório.md');
  const translated=cli('--demo','--lang','pt-BR','--output',report,'--fail-on','findings');
  assert.equal(translated.status,1);
  assert.equal(translated.stderr,`CIFuse: relatório salvo em ${report}\n`);
  assert.equal(await readFile(report,'utf8'),cli('--demo','--lang','pt-BR').stdout);

  // The JSON file works as a baseline, and a report without findings still creates the file.
  assert.equal(cli('--demo','--baseline',join(dir,'missing','parents','json'),'--fail-on-new').status,0);
  const clean=join(dir,'clean.log'),empty=join(dir,'empty.txt');
  await writeFile(clean,'all good\n');
  assert.equal(cli(clean,'--format','github','--output',empty).status,0);
  assert.equal(await readFile(empty,'utf8'),'');
});
test('--output keeps existing files, rejects local details and stays plain on a TTY',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-output-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const existing=join(dir,'report.md');
  await writeFile(existing,'keep me');
  const summary=join(dir,'summary.md');
  const refused=spawnSync(process.execPath,['bin/cifuse.js','--demo','--summary','--output',existing],
    {env:{...process.env,GITHUB_STEP_SUMMARY:summary},encoding:'utf8'});
  assert.equal(refused.status,2);
  assert.equal(refused.stderr,'CIFuse: --output path already exists\n');
  await assert.rejects(readFile(summary),{code:'ENOENT'});
  assert.equal(await readFile(existing,'utf8'),'keep me');
  assert.equal(cli('--demo','--output').status,2);

  const env={...process.env};
  for(const name of ['CI','GITHUB_ACTIONS','NO_COLOR','TERM'])delete env[name];
  const tty=(...args)=>spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js','--demo',...args
  ],{env,encoding:'utf8'});
  const plain=join(dir,'plain.md'),details=join(dir,'details.md');
  assert.equal(tty('--output',plain).status,0);
  assert.doesNotMatch(await readFile(plain,'utf8'),/\x1b\[/);
  const rejected=tty('--local-details','--output',details);
  assert.equal(rejected.status,2);
  assert.match(rejected.stderr,/--local-details cannot be combined with --output/);
  await assert.rejects(readFile(details),{code:'ENOENT'});
});

test('--only and --exclude filter mixed logs across formatters and before --top',()=>{
  const input=[
    "src/api.ts(1,2): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/api.ts(1,2): error TS2322: Type 'string' is not assignable to type 'number'.",
    'FAILED tests/test_cart.py::test_quantity - assert 3 == 2',
    'error[E0308]: mismatched types',
    ' --> src/main.rs:4:5',
    'main.go:7:2: error: undefined name',
    '[ERROR] COMPILATION ERROR :',
    'Error: connect ECONNREFUSED 127.0.0.1:5432',
    'FAIL tests/auth.test.ts'
  ].join('\n');
  const run=(...args)=>spawnSync(process.execPath,['bin/cifuse.js','-',...args],{input,encoding:'utf8'});
  const json=(...args)=>{const r=run('--format','json',...args);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
  const onlyNode=json('--only','Node');
  assert.deepEqual([onlyNode.summary.groups,onlyNode.summary.signals],[2,3]);
  assert.deepEqual(onlyNode.errorGroups.map(g=>[g.code??g.rule,g.count]),[['TS2322',2],['test-failure',1]]);
  // Shared test-failure group splits cleanly between python and node.
  const onlyPy=json('--only','python');
  assert.deepEqual([onlyPy.summary.groups,onlyPy.summary.signals],[1,1]);
  assert.deepEqual(onlyPy.errorGroups.map(g=>[g.rule,g.count]),[['test-failure',1]]);
  assert.deepEqual(json('--only','node,python,cargo','--only','go','--exclude','cargo','--exclude','go,node'),onlyPy);
  assert.deepEqual(json('--only','other').errorGroups.map(g=>g.code),['ECONNREFUSED']);
  assert.deepEqual(json('--exclude','node,other').errorGroups.map(g=>g.rule),['test-failure','type-error','generic-error','maven-compilation']);
  const topMd=run('--only','node,cargo','--top','1');
  assert.equal(topMd.status,0,topMd.stderr);
  assert.match(topMd.stdout,/3 groups · 3 signatures · 4 signals/);
  assert.match(topMd.stdout,/^## TS2322 .* \(2\)$/m);
  assert.match(topMd.stdout,/\+2 more groups hidden$/m);
  const gh=run('--only','maven','--format','github');
  assert.equal(gh.status,0,gh.stderr);
  assert.match(gh.stdout,/^::error .*Maven compilation failure/);
  assert.match(run('--only','cargo','--format','junit').stdout,/tests="1" failures="1"/);
  assert.equal(JSON.parse(run('--only','python','--format','sarif').stdout).runs[0].results.length,1);
  assert.equal(run('--only','node','--exclude','node','--fail-on','findings').status,0);
  assert.equal(run('--only','node','--fail-on','findings').status,1);
  for(const bad of [['--only'],['--exclude'],['--only',''],['--only',','],['--only','node,'],
    ['--only','unknown'],['--exclude','rust'],['--only','node,bogus']]){
    const res=run(...bad);
    assert.equal(res.status,2,bad.join(' '));
    assert.equal(res.stdout,'');
    assert.match(res.stderr,/Missing option value|requires at least one tool name|Unknown tool/);
  }
});

test('--only and --exclude omit resolved counts when comparing against a baseline',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-filter-baseline-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const before=join(dir,'before.log'),after=join(dir,'after.log'),baseline=join(dir,'baseline.json');
  await writeFile(before,[
    "src/api.ts(1,2): error TS2322: Type 'string' is not assignable to type 'number'.",
    'FAILED tests/test_cart.py::test_quantity - assert 3 == 2'
  ].join('\n'));
  const base=cli(before,'--format','json');
  assert.equal(base.status,0,base.stderr);
  await writeFile(baseline,base.stdout);
  await writeFile(after,[
    'FAILED tests/test_cart.py::test_quantity - assert 3 == 2',
    'FAILED tests/test_cart.py::test_total - assert 5 == 4'
  ].join('\n'));
  // Unfiltered comparison still counts the disappeared Node failure as resolved.
  const full=JSON.parse(cli(after,'--baseline',baseline,'--format','json').stdout);
  assert.deepEqual([full.summary.new,full.summary.resolved,full.summary.unchanged],[1,1,1]);
  // Filtered comparisons scope new/unchanged and omit resolved rather than leaking Node's count.
  const py=JSON.parse(cli(after,'--baseline',baseline,'--only','python','--format','json').stdout);
  assert.deepEqual([py.summary.new,py.summary.resolved,py.summary.unchanged],[1,null,1]);
  const md=cli(after,'--baseline',baseline,'--only','python');
  assert.equal(md.status,0,md.stderr);
  assert.match(md.stdout,/\| New \| Unchanged \|\n[^\n]+\n\| 1 \| 1 \|/);
  assert.doesNotMatch(md.stdout,/Resolved|\| null \|/);
  const mdPt=cli(after,'--baseline',baseline,'--only','python','--lang','pt-BR');
  assert.equal(mdPt.status,0,mdPt.stderr);
  assert.match(mdPt.stdout,/\| Novas \| Inalteradas \|\n[^\n]+\n\| 1 \| 1 \|/);
  assert.doesNotMatch(mdPt.stdout,/Resolvidas|\| null \|/);
  // --quiet suppresses a filtered report with no matching findings even when another tool resolved.
  const goAfter=join(dir,'go-after.log');
  await writeFile(goAfter,'main.go:7:2: error: undefined name\n');
  const quietNode=cli(goAfter,'--baseline',baseline,'--only','node','--quiet');
  assert.equal(quietNode.status,0,quietNode.stderr);
  assert.equal(quietNode.stdout,'');
  // Local TTY uses the same scoped comparison table without leaking Resolved or null.
  const env={...process.env};delete env.CI;delete env.GITHUB_ACTIONS;
  const local=spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js',after,'--baseline',baseline,'--only','python','--local-details'
  ],{env,encoding:'utf8'});
  assert.equal(local.status,0,local.stderr);
  assert.match(local.stdout,/\| New \| Unchanged \|\n[^\n]+\n\| 1 \| 1 \|/);
  assert.doesNotMatch(local.stdout,/Resolved|\| null \|/);
});

test('--min-severity filters findings consistently across text, JSON and Markdown',async t=>{
  const {filterReport,severityOf}=await import('../src/tools.js');
  const dir=await mkdtemp(join(tmpdir(),'cifuse-sev-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'mixed.log');
  await writeFile(file,[
    'src/a.ts(1,1): error TS2322: Type string is not assignable to number.',
    'WARNING: deprecated configuration option used',
  ].join('\n'));
  const base=JSON.parse(cli(file,'--format','json').stdout);
  assert.equal(base.findings.length,1);
  // Unit-level verification of severityOf + filterReport across error, warning and info.
  const synthetic={
    ...base,
    summary:{...base.summary,signals:3,groups:3},
    findings:[
      {...base.findings[0],signature:'sig-err',severity:'error',count:1},
      {...base.findings[0],signature:'sig-warn',severity:'warning',count:1,title:'Deprecated option'},
      {...base.findings[0],signature:'sig-info',severity:'info',count:1,title:'Info note'},
    ],
    errorGroups:[
      {...base.errorGroups[0],id:'g-err',count:1,files:[{...base.errorGroups[0].files[0],count:1,findings:[{...base.errorGroups[0].files[0].findings[0],signature:'sig-err'}]}]},
      {...base.errorGroups[0],id:'g-warn',count:1,files:[{...base.errorGroups[0].files[0],count:1,findings:[{...base.errorGroups[0].files[0].findings[0],signature:'sig-warn'}]}]},
      {...base.errorGroups[0],id:'g-info',count:1,files:[{...base.errorGroups[0].files[0],count:1,findings:[{...base.errorGroups[0].files[0].findings[0],signature:'sig-info'}]}]},
    ],
  };
  assert.equal(severityOf({evidence:'warning: unused variable'}),'warning');
  assert.equal(severityOf({evidence:'note: consider upgrading'}),'info');
  assert.equal(severityOf({evidence:'error TS2322: bad type'}),'error');
  assert.equal(filterReport(synthetic,{minSeverity:'error'}).findings.length,1);
  assert.equal(filterReport(synthetic,{minSeverity:'warning'}).findings.length,2);
  assert.equal(filterReport(synthetic,{minSeverity:'info'}).findings.length,3);

  // CLI verification across JSON, Markdown and local TTY text output.
  const warnOnly=join(dir,'warn.log');
  await writeFile(warnOnly,'INFO: build cache primed\n');
  const jsonErr=cli(file,'--min-severity','error','--format','json');
  assert.equal(jsonErr.status,0,jsonErr.stderr);
  assert.equal(JSON.parse(jsonErr.stdout).findings.length,1);
  const mdErr=cli(file,'--min-severity','error','--format','markdown');
  assert.equal(mdErr.status,0,mdErr.stderr);
  assert.match(mdErr.stdout,/TS2322/);
  const env={...process.env};delete env.CI;delete env.GITHUB_ACTIONS;
  const ttyErr=spawnSync(process.execPath,[
    '--import','data:text/javascript,'+encodeURIComponent("Object.defineProperty(process.stdout,'isTTY',{value:true})"),
    'bin/cifuse.js',file,'--min-severity','error','--local-details'
  ],{env,encoding:'utf8'});
  assert.equal(ttyErr.status,0,ttyErr.stderr);
  assert.match(ttyErr.stdout,/TS2322/);
  const bad=cli(file,'--min-severity','fatal');
  assert.equal(bad.status,2);
  assert.match(bad.stderr,/--min-severity must be error, warning or info/);
});

test('severity filters real formatter warnings before rendering and gating',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cifuse-level-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'format.log');
  await writeFile(file,'[warn] Code style issues found in 2 files. Forgot to run Prettier?');
  for(const format of ['json','markdown','ndjson']){
    const run=level=>cli(file,'--format',format,'--min-severity',level,'--fail-on','findings');
    assert.equal(run('error').status,0);
    assert.equal(run('warning').status,1);
  }
});
