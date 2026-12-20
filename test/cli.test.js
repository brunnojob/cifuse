import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const cli=(...args)=>spawnSync(process.execPath,['bin/cifuse.js',...args],{encoding:'utf8'});
test('demo produces parseable JSON',()=>{const r=cli('--demo','--format','json');assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).summary.signals,8);});
test('threshold and invalid arguments use distinct exit codes',()=>{assert.equal(cli('--demo','--fail-on','findings').status,1);for(const args of [['--nope'],['--demo','--format','xml'],['--demo','--lang','xx'],['--demo','--fail-on','new'],['absent.log']])assert.equal(cli(...args).status,2);});
test('stdin redacts and Portuguese works',()=>{const r=spawnSync(process.execPath,['bin/cifuse.js','-','--lang','pt-BR'],{input:'Error: TOKEN=veryprivate',encoding:'utf8'});assert.equal(r.status,0);assert.ok(!r.stdout.includes('veryprivate'));assert.match(r.stdout,/relatório/);});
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
