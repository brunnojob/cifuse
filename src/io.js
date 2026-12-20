import {createReadStream} from 'node:fs';
import {lstat,mkdir,realpath,writeFile} from 'node:fs/promises';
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

export async function boundedRead(path,limit=MAX_BYTES){
  const full=inputPath(path),s=await lstat(full);
  if(!s.isFile()||s.size>limit||relative(full,await realpath(full)))throw Error('Expected a bounded regular file without symlinks');
  return boundedText(createReadStream(full),limit);
}

export async function writeNew(path,text,roots=[]){
  const full=inputPath(path,roots),dir=dirname(full);
  let parent=dir;
  while(!await lstat(parent).catch(e=>{if(e.code!=='ENOENT')throw e;return null;})){
    if(parent===dirname(parent))throw Error('Missing volume');
    parent=dirname(parent);
  }
  if(relative(parent,await realpath(parent)))throw Error('Unsafe output directory');
  if(roots.length)await mkdir(dir,{recursive:true});
  if(relative(dir,await realpath(dir)))throw Error('Unsafe output directory');
  await writeFile(full,text,{flag:'wx',mode:0o600});
}
