import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
