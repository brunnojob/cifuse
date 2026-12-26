import {constants,createReadStream} from 'node:fs';
import {lstat,mkdir,open,realpath,writeFile} from 'node:fs/promises';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {MAX_BYTES} from './engine.js';

export async function boundedText(stream,limit=MAX_BYTES){
  const chunks=[];let size=0;
  for await(const chunk of stream){
    size+=chunk.byteLength;
    if(size>limit)throw Error('Input exceeds byte limit');
    chunks.push(chunk);
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));
}

export function inputPath(path,roots=[]){
  if(!path||/^(?:[a-z]:[^\\/]|[\\/]{2})|(?:^|[\\/])\.\.(?:[\\/]|$)|[\r\n\0]/i.test(path))
    throw Error('Unsafe path');
  const full=resolve(path);
  if(roots.length&&!roots.some(root=>{
    const part=relative(root,full);
    return !isAbsolute(part)&&part!=='..'&&!part.startsWith('..'+sep);
  }))throw Error('Path outside allowed directories');
  return full;
}

// macOS maps its system temporary directories into /private. Windows expands 8.3 names.
export async function checkDirectory(path){
  const full=resolve(path);
  if(process.platform==='win32'){
    for(let dir=full;dir!==dirname(dir);dir=dirname(dir)){
      if(!(await lstat(dir)).isDirectory())throw Error('Directory links are not supported');
    }
    return;
  }
  const expected=process.platform==='darwin'?full.replace(/^\/(var|tmp|etc)(?=\/|$)/,'/private/$1'):full;
  if(await realpath(full)!==expected)throw Error('Directory links are not supported');
}

export async function boundedRead(path,limit=MAX_BYTES){
  const full=inputPath(path),s=await lstat(full);
  await checkDirectory(dirname(full));
  if(!s.isFile()||s.size>limit)throw Error('Expected a bounded regular file without symlinks');
  return boundedText(createReadStream(full),limit);
}

export async function appendSummary(body, lang='en'){
  const dest=process.env.GITHUB_STEP_SUMMARY;
  if(!dest)return;
  const path=inputPath(dest);
  await checkDirectory(dirname(path));
  const previous=await lstat(path).catch(error=>{if(error.code!=='ENOENT')throw error;});
  if(previous&&!previous.isFile())throw Error('Expected a regular job summary file without symlinks');
  const flags=constants.O_WRONLY|constants.O_APPEND|constants.O_CREAT|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0);
  const file=await open(path,flags,0o600);
  try{
    const current=await file.stat(), entry=await lstat(path);
    if(!current.isFile()||!entry.isFile()||current.dev!==entry.dev||current.ino!==entry.ino)
      throw Error('Expected a regular job summary file without symlinks');
    const remaining=900*1024-current.size;
    const notice=lang==='pt-BR'
      ? '\n\nResumo truncado. O relatório JSON omite trechos de logs e de código.\n'
      : '\n\nSummary truncated. The JSON report omits log and source excerpts.\n';
    if(Buffer.byteLength(body)<=remaining)await file.appendFile(body);
    else if(Buffer.byteLength(notice)<=remaining)await file.appendFile(notice);
  }finally{await file.close();}
}

export async function writeNew(path,text,roots=[]){
  const full=inputPath(path,roots),dir=dirname(full);
  let parent=dir;
  while(!await lstat(parent).catch(e=>{if(e.code!=='ENOENT')throw e;return null;})){
    if(parent===dirname(parent))throw Error('Missing volume');
    parent=dirname(parent);
  }
  await checkDirectory(parent);
  if(roots.length&&parent!==dir){
    await mkdir(dir,{recursive:true});
    await checkDirectory(dir);
  }
  await writeFile(full,text,{flag:'wx',mode:0o600});
}
