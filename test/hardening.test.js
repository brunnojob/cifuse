import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {analyze,exportReport,markdown,htmlReport,parseBaseline,MAX_BYTES} from '../src/engine.js';
import {enrich} from '../src/context.js';
import {validateCommand} from '../src/repair.js';
import {runLogs} from '../src/github.js';
import {boundedRead,writeNew,inputPath} from '../src/io.js';
import packageMetadata from '../package.json' with {type:'json'};

const cli=(args,input,guard='')=>spawnSync(process.execPath,
  ['--import','data:text/javascript,'+encodeURIComponent(guard),'bin/cifuse.js',...args],
  {input,encoding:'utf8',timeout:5000});

test('offline CLI, stable results and clean errors',()=>{
  const guard="import net from 'node:net';import cp from 'node:child_process';globalThis.fetch=net.Socket.prototype.connect=cp.spawnSync=cp.execFileSync=()=>process.exit(97);(await import('node:module')).syncBuiltinESMExports()";
  for(const path of ['--demo','examples/build.log','-']){
    const args=[path,'--format','json'];
    const r=cli(args,'ENOSPC\r\n',guard);
    assert.equal(r.status,0);
    assert.equal(r.stdout,cli(args,'ENOSPC\n',guard).stdout);
  }
  assert.equal(cli(['--version']).stdout.trim(),packageMetadata.version);
  assert.ok(cli(['--help']).stdout.startsWith(`CIFuse ${packageMetadata.version} `));
  assert.equal(cli(['--help'],'','process.stdout.write=()=>process.stdout.emit("error",{code:"EPIPE"})').status,0);
  assert.doesNotMatch(cli(['--demo','--validate','private-sentinel']).stderr,/private-sentinel|\n +at /);
  assert.equal(cli(['-'],'Error: '+'TOKEN'.repeat(3100)).status,0);
});

test('rejects binary logs, excess lines and malformed baseline properties',()=>{
  for(const value of ['PK\x03\x04','x\0','a'.repeat(16385),'\n'.repeat(100000),Buffer.of(255)])
    assert.equal(cli(['-'],value).status,2);
  for(const key of ['constructor','prototype','__proto__'])assert.throws(()=>parseBaseline('{"'+key+'":{}}'));
  assert.throws(()=>parseBaseline('['.repeat(50)+']'.repeat(50)));
});

test('v1 exports retain comparable signatures and remove log and source text',async()=>{
  const sources=[{name:'<script>|[x](javascript:bad)'+'`'.repeat(3),text:'Authorization: Basic private-sentinel\nsrc/a.ts:1: error TS2322: private-sentinel\n    at foo(sensitive:1)'}];
  const raw=enrich(analyze(sources),{'src/a.ts':'const hiddenSource=1;'});
  const report=await exportReport(raw);
  for(const baseline of [raw,report]){
    const next=await exportReport(enrich(analyze(sources,{baseline})),baseline);
    assert.equal(next.summary.new,0);
    assert.equal(next.summary.resolved,0);
    assert.equal(next.findings[0].status,'existing');
  }
  assert.doesNotMatch(JSON.stringify(report)+markdown(report)+htmlReport(report),/private-sentinel|hiddenSource|sensitive:1/);
  assert.doesNotMatch(markdown(report),/<script>|\[x\]|```/);
  assert.doesNotMatch(htmlReport(report),/<script|<a\b|href=|https?:\/\//i);
  assert.match(report.findings[0].signature,/^sha256:[a-f0-9]{64}$/);
});

test('rejects path escapes, links and output replacement, protects Action summary',async t=>{
  const root=await mkdtemp(join(tmpdir(),'cifuse-check-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const path of ['../escape','C:\\..\\file','\\\\server\\file'])assert.throws(()=>inputPath(path,[root]));
  const log=join(root,'a.log'),summary=join(root,'summary'),output=join(root,'report.json');
  await writeFile(log,'Error: private-sentinel\n-----BEGIN PRIVATE KEY-----');
  if(process.platform!=='win32'){
    const link=join(root,'alias');
    await symlink(log,link);
    await assert.rejects(boundedRead(link));
    await assert.rejects(writeNew(link,'bad',[root]));
  }
  const folder=join(root,'linked-folder');
  await symlink(root,folder,process.platform==='win32'?'junction':'dir');
  await assert.rejects(boundedRead(join(folder,'a.log')),/Directory links/);
  await assert.rejects(writeNew(join(folder,'nested','report.json'),'bad',[root]),/Directory links/);
  const result=spawnSync(process.execPath,['src/action.js'],{encoding:'utf8',
    env:{...process.env,RUNNER_TEMP:root,CIFUSE_LOG:log,CIFUSE_OUTPUT:output,GITHUB_STEP_SUMMARY:summary,GITHUB_OUTPUT:join(root,'out')}});
  assert.equal(result.status,0);
  for(const path of [summary,output])assert.doesNotMatch(await readFile(path,'utf8'),/private-sentinel|PRIVATE KEY/);
  await assert.rejects(writeNew(output,'replacement',[root]));
});

test('GitHub log redirects are HTTPS only, bounded and anonymous',async t=>{
  let target,followed=0;
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    if(url.endsWith('/runs/1'))return Response.json({head_sha:'a'.repeat(40)});
    if(url.includes('/jobs?'))return Response.json({jobs:[{id:1,conclusion:'failure'}]});
    if(url.endsWith('/logs'))return new Response(null,{status:302,headers:{location:target}});
    followed++;
    assert.equal(opts.headers,undefined);
    assert.equal(opts.redirect,'error');
    return new Response('ENOSPC');
  });
  for(target of ['http://ci.blob.core.windows.net/a','https://127.0.0.1','https://api.github.com.invalid/'])
    await assert.rejects(runLogs('owner/repo/1'));
  assert.equal(followed,0);
  target='https://ci.blob.core.windows.net/a';
  assert.equal((await runLogs('owner/repo/1')).sources[0].text,'ENOSPC');
  await assert.rejects(runLogs('owner/repo/1',12));
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(MAX_BYTES+1)));
  await assert.rejects(runLogs('owner/repo/1'),/oversized/);
  t.mock.method(AbortSignal,'timeout',()=>AbortSignal.abort());
  t.mock.method(globalThis,'fetch',async(url,opts)=>opts.signal.throwIfAborted());
  await assert.rejects(runLogs('owner/repo/1'),/timed out/);
});

test('explicit validation keeps argv, stdout and stderr out of reports',()=>{
  const result=validateCommand([process.execPath,'-e',"console.error('private-sentinel')"],process.cwd());
  assert.equal(result.passed,true);
  assert.doesNotMatch(JSON.stringify(result),/private-sentinel/);
  assert.equal(cli(['--demo','--open-pr']).status,2);
  assert.equal(cli(['--demo','--fix']).status,2);
});

test('static site disallows connections and keeps state in memory',async()=>{
  assert.match(await readFile('site/index.html','utf8'),/connect-src 'none'/);
  const js=await readFile('site/app.js','utf8');
  assert.doesNotMatch(js,/localStorage|sessionStorage|indexedDB|document.cookie|fetch\(/);
  assert.match(js,/shared=undefined;sources=\[\];baseline=undefined;report=undefined;codeFiles=\{\}/);
});
