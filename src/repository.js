import {execFileSync} from 'node:child_process';
import {lstat,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
import {boundedRead} from './io.js';
export function git(root,args){
  const push=args[0]==='push';
  const filters=[];
  if(args[0]==='status'){
    const keys=git(root,['config','--null','--name-only','--list']).split('\0');
    for(const key of keys)if(/^filter\..*\.(clean|smudge|process|required)$/.test(key))
      filters.push('-c',key+(key.endsWith('.required')?'=false':'='));
  }
  try{
    const result=execFileSync('git',['-C',root,'-c','core.fsmonitor=false','-c','core.hooksPath=',
      '-c','http.followRedirects=false','--no-pager',...filters,...args],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,
      stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:push?'https':'',
        GIT_TERMINAL_PROMPT:'0',GITHUB_TOKEN:'',GH_TOKEN:''}});
    return args.includes('-z')||args.includes('--null')?result:result.trimEnd();
  }catch{throw Error('Git operation failed or timed out');}
}
export async function readRepository(root){
  if(relative(resolve(root),await realpath(root)))throw Error('Repository must not be a symlink');
  root=await realpath(root);const files={};let size=0,count=0;
  const paths=git(root,['ls-files','-z']).split('\0').filter(Boolean);
  for(const path of paths){
    if(!/\.(?:[cm]?[jt]sx?|py|rs|go|c|cpp|h|cs|json|ya?ml)$/.test(path)||/(^|\/)(node_modules|vendor|dist)\//.test(path)||/(?:^|\/)(?:package-lock|pnpm-lock|yarn\.lock)/.test(path))continue;
    const abs=resolve(root,path),rel=relative(root,abs);if(rel.startsWith('..')||isAbsolute(rel))continue;
    const s=await lstat(abs).catch(()=>null);if(!s?.isFile()||s.isSymbolicLink()||s.size>128*1024)continue;
    const real=await realpath(abs);if(relative(abs,real))continue;
    size+=s.size;if(size>4*1024*1024||count>=500)break;
    files[path]=await boundedRead(abs,s.size);count++;
  }
  return files;
}
