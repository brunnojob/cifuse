import {redact,MAX_BYTES} from './engine.js';
import {boundedText} from './io.js';

const repoName=/^[a-z0-9][a-z0-9-]*\/(?!\.{1,2}$)[\w.-]+$/i;
const api='https://api.github.com';
async function download(url,options,limit,log=false){
  const signal=AbortSignal.timeout(30000);
  try{
    let response=await fetch(url,{...options,signal,redirect:'manual'});
    if(log&&response.status===302){
      const location=response.headers.get('location');
      await response.body?.cancel();
      const target=new URL(location);
      if(target.protocol!=='https:'||target.username||target.password||target.port||
        !/^(?:[a-z0-9-]+\.blob\.core\.windows\.net|[a-z0-9-]+\.actions\.githubusercontent\.com|objects\.githubusercontent\.com)$/.test(target.hostname))
        throw Error('Unsupported log host');
      response=await fetch(target.href,{signal,redirect:'error'});
    }
    if(!response.ok){
      await response.body?.cancel();
      throw Object.assign(Error('GitHub HTTP error'),{status:response.status});
    }
    const text=await boundedText(response.body,limit);
    return log?text:JSON.parse(text);
  }catch(e){
    if(Number.isInteger(e.status))throw Object.assign(Error('GitHub HTTP '+e.status),{status:e.status});
    throw Error(signal.aborted?'GitHub request timed out':'Invalid, oversized or unavailable GitHub response');
  }
}
export async function github(path,{token=process.env.GITHUB_TOKEN,method='GET',body}={}){
  if(!path.startsWith('/')||path.includes('../')||new URL(api+path).origin!==api)throw Error('Invalid API path');
  return download(api+path,{method,headers:{Accept:'application/vnd.github+json',...(token?{Authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined},MAX_BYTES);
}
export async function runLogs(spec,remaining=MAX_BYTES,maxFiles=100){
  const m=/^([^/]+\/[^/]+)\/([1-9]\d*)$/.exec(spec);
  if(!m||!repoName.test(m[1]))throw Error('Run must be owner/repo/run-id');
  const [,repository,id]=m,route='/repos/'+repository+'/actions/runs/'+id;
  const run=await github(route),sources=[];
  if(!/^[a-f0-9]{40}$/.test(run?.head_sha))throw Error('Invalid run head');
  for(let page=1;page<=10;page++){
    const {jobs}=await github(route+'/jobs?per_page=100&page='+page);
    if(!Array.isArray(jobs)||jobs.length>100)throw Error('Invalid job list');
    for(const job of jobs.filter(j=>['failure','timed_out'].includes(j.conclusion))){
      if(!Number.isSafeInteger(job.id)||job.id<1||sources.length>=maxFiles)throw Error('Invalid job or too many logs');
      const name='job-'+job.id+'.log';
      remaining-=Buffer.byteLength(name);
      if(remaining<0)throw Error('Run logs exceed input limits');
      const headers=process.env.GITHUB_TOKEN?{Authorization:'Bearer '+process.env.GITHUB_TOKEN}:{};
      const text=await download(api+'/repos/'+repository+'/actions/jobs/'+job.id+'/logs',{headers},remaining,true);
      remaining-=Buffer.byteLength(text);
      sources.push({name,text});
    }
    if(jobs.length<100)break;
    if(page===10)throw Error('Run exceeds job pagination limit');
  }
  return {sources,repository,commit:run.head_sha};
}

export async function upsertComment(repository,pr,body){
  if(!repoName.test(repository)||!/^\d+$/.test(String(pr)))throw Error('Invalid repository or PR');
  const marker='<!-- cifuse-report -->',route='/repos/'+repository+'/issues/';
  let me,existing;
  try{me=await github('/user');}catch(e){if(e.status!==403)throw e;me={login:'github-actions[bot]'};}
  for(let page=1;page<=20;page++){
    const list=await github(route+pr+'/comments?per_page=100&page='+page);
    existing=list.find(c=>(Number.isSafeInteger(me.id)?c.user?.id===me.id:c.user?.type==='Bot'&&c.user.login==='github-actions[bot]')&&c.body?.startsWith(marker));
    if(existing||list.length<100)break;
    if(page===20)throw Error('Comment pagination limit reached');
  }
  if(existing&&!Number.isSafeInteger(existing.id))throw Error('Invalid comment ID');
  const content=redact(body);
  const summary=Buffer.byteLength(content)>60000?'Report exceeds comment limit. Review the job summary.':content;
  return github(route+(existing?'comments/'+existing.id:pr+'/comments'),{method:existing?'PATCH':'POST',body:{body:marker+'\n'+summary}});
}
