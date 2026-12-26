import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {analyze,annotations,junit,markdown} from '../src/engine.js';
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
test('demo produces parseable JSON',()=>{const r=cli('--demo','--format','json');assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).summary.signals,8);});
for(const [stack,signatures,groups] of [
  ['node',2,[['ERR_MODULE_NOT_FOUND',2],['test-failure',1]]],
  ['pytest',2,[['test-failure',2]]],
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
  assert.equal(JSON.parse(result.stdout).summary.signals,16);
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
 assert.equal(report.summary.groups,6);
 assert.equal(report.errorGroups.length,4);
 assert.match(await readFile(stepOutput,'utf8'),/groups=6\nsignals=8\nnew=\nresolved=\n/);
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
