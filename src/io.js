import {createReadStream} from 'node:fs';
import {appendFile,lstat,mkdir,realpath,writeFile} from 'node:fs/promises';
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

export async function appendSummary(body){
  if(!process.env.GITHUB_STEP_SUMMARY)return;
  const limit=900*1024;
  await appendFile(process.env.GITHUB_STEP_SUMMARY,Buffer.byteLength(body)>limit?'\n\nSummary truncated. The redacted JSON report omits log and source excerpts. Inspect the original log locally with --local-details.\n':body);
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
