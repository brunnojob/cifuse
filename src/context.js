// Shared, filesystem-free enrichment for CLI, Action and browser.
import {redact} from './engine.js';
import {sourceLocations} from './locations.js';
export {sourceLocations} from './locations.js';
export function inspectImports(files) {
  const paths=new Set(Object.keys(files)),diagnostics=[],byCase=new Map();
  for(const path of paths){
    const key=path.toLowerCase();
    if(!byCase.has(key))byCase.set(key,[]);
    byCase.get(key).push(path);
  }
  for(const [path,text] of Object.entries(files)) {
    if(!/\.[cm]?[jt]sx?$/.test(path))continue;
    let line=1,offset=0;
    for(const m of text.matchAll(/\b(?:from\s*|import\s*\(\s*|require\s*\(\s*|import\s*)(['"])(\.[^'"\n]+)\1/g)) {
      const specifier=m[2],parts=(path.slice(0,path.lastIndexOf('/')+1)+specifier).split('/'),normalized=[];
      for(const part of parts){if(part==='..')normalized.pop();else if(part&&part!=='.')normalized.push(part);}
      const target=normalized.join('/'),extensions=['','.ts','.tsx','.js','.jsx','.mts','.mjs','/index.ts','/index.tsx','/index.js'];
      // TypeScript commonly imports emitted .js paths while the source is .ts.
      const emitted=/\.[cm]?js$/.test(target)?[target.replace(/\.js$/,'.ts').replace(/\.mjs$/,'.mts').replace(/\.cjs$/,'.cts')]:[];
      if(extensions.some(ext=>paths.has(target+ext))||emitted.some(p=>paths.has(p)))continue;
      const matches=[...new Set(extensions.flatMap(ext=>byCase.get((target+ext).toLowerCase())||[]))];
      if(diagnostics.length>=2000)throw Error('Too many import diagnostics');
      line+=text.slice(offset,m.index).split('\n').length-1;offset=m.index;
      diagnostics.push({path,line,specifier,status:matches.length===1?'case-mismatch':matches.length>1?'ambiguous':'unresolved-in-supplied-files',candidates:matches});
    }
  }
  return diagnostics;
}

function likelyCause(finding, t) {
  if (finding.rule === 'lockfile-drift' && /^(?:##\[error\]\s*)?ERR_PNPM_OUTDATED_LOCKFILE(?:\s|:|$)/.test(finding.evidence)) {
    return {
      kind: 'pnpm-lockfile-drift',
      explanation: t('pnpm reported that the frozen lockfile is out of date. Check it against the manifests used by CI.',
        'O pnpm informou que o lockfile congelado está desatualizado. Compare-o com os manifestos usados no CI.')
    };
  }
  if (finding.rule !== 'missing-module') return;

  const specifier = /^(?:##\[error\]\s*)?(?:[^\s:]+(?::\d+){1,2}:\s*)?(?:Error(?:\s+\[[A-Z0-9_]+\])?:\s*)?(?:Cannot find module|Cannot find package|Can't resolve)\s+['"](\.[^'"]+)['"]/.exec(finding.evidence)?.[1];
  if (!specifier) return;
  const reported = sourceLocations(finding.evidence, {diagnosticOnly: true});
  const matches = finding.codeDiagnostics.filter(diagnostic =>
    diagnostic.specifier === specifier && diagnostic.status === 'case-mismatch' &&
    reported.some(location => location.path === diagnostic.path && location.line === diagnostic.line) &&
    finding.codeLocations.some(location => location.verified && location.path === diagnostic.path && location.line === diagnostic.line)
  );
  if (matches.length !== 1) return;
  const [match] = matches;
  return {
    kind: 'relative-import-case',
    explanation: t('The reported import at ' + match.path + ':' + match.line + ' differs in case from ' + match.candidates[0] + '.',
      'O import indicado em ' + match.path + ':' + match.line + ' difere nas maiúsculas e minúsculas de ' + match.candidates[0] + '.')
  };
}

export function enrich(report,files={}, {repository,commit}={}) {
  const pt=report.lang==='pt-BR',t=(en,br)=>pt?br:en;
  let pkg;try{pkg=JSON.parse(files['package.json']||'{}');}catch{}
  report.context={packageManager:pkg?.packageManager?redact(pkg.packageManager):null,node:pkg?.engines?.node?redact(pkg.engines.node):null,workflows:Object.keys(files).filter(p=>/^\.github\/workflows\/.*\.ya?ml$/.test(p)),sourceFiles:Object.keys(files).length,workflowSetup:Object.entries(files).filter(([p])=>/^\.github\/workflows\/.*\.ya?ml$/.test(p)).map(([path,text])=>({path,nodeVersions:[...text.matchAll(/node-version:\s*['"]?([\w.><=^~ -]+)/g)].map(m=>redact(m[1].trim())),runners:[...text.matchAll(/runs-on:\s*['"]?([\w.-]+)/g)].map(m=>m[1])}))};
  const imports=report.findings.some(f=>f.rule==='missing-module')?inspectImports(files):[];
  const cache=new Map();
  let total=0;
  for(const f of report.findings) {
    f.codeLocations=[];
    for(const loc of f.locations)for(const location of sourceLocations(loc.context.join('\n'))) {
      if(f.codeLocations.some(l=>l.path===location.path&&l.line===location.line))continue;
      if(++total>10000)throw Error('Too many source locations');
      if(!cache.has(location.path)&&Object.hasOwn(files,location.path))cache.set(location.path,files[location.path].split(/\r?\n/));
      const lines=cache.get(location.path);
      const verified=!!lines&&location.line>0&&location.line<=lines.length;
      f.codeLocations.push({...location,verified,snippet:verified?lines.slice(Math.max(0,location.line-3),location.line+2).map((text,i)=>({line:Math.max(1,location.line-2)+i,text:redact(text.slice(0,1200))})):[],url:verified&&/^[\w.-]+\/[\w.-]+$/.test(repository||'')&&/^[a-f0-9]{40}$/.test(commit||'')?`https://github.com/${repository}/blob/${commit}/${location.path.split('/').map(encodeURIComponent).join('/')}#L${location.line}`:null});
    }
    const context=f.rule==='missing-module'?f.locations.flatMap(l=>l.context).join('\n'):'';
    f.codeDiagnostics=f.rule!=='missing-module'?[]:imports.filter(d=>(context.includes(d.specifier)||f.codeLocations.some(l=>l.path===d.path&&Math.abs(l.line-d.line)<=2)));
    total+=f.codeDiagnostics.length;
    if(total>10000)throw Error("Too many source diagnostics");
    f.diagnosis={confidence:'pattern',evidence:[f.evidence],checks:[f.hint]};
    if(f.rule==='lockfile-drift'&&pkg)f.diagnosis.checks.push(t(`Project package manager: ${redact(pkg.packageManager||'not declared')}. Regenerate the matching lockfile and review the diff.`,`Gerenciador do projeto: ${redact(pkg.packageManager||'não declarado')}. Regenere o lockfile correspondente e revise o diff.`));
    if(f.rule==='command-missing'&&report.context.workflows.length)f.diagnosis.checks.push(t('Inspect tool setup and PATH in: ','Inspecione a instalação da ferramenta e PATH em: ')+report.context.workflows.join(', '));
    if(f.rule==='missing-module'&&pkg){
      const match=/(?:Cannot find module|Cannot find package|Can't resolve)\s+['"]([^'"]+)['"]/.exec(f.evidence);
      if(match&&!match[1].startsWith('.')){const name=match[1].startsWith('@')?match[1].split('/').slice(0,2).join('/'):match[1].split('/')[0];const version=pkg.dependencies?.[name]||pkg.devDependencies?.[name]||pkg.peerDependencies?.[name]||null;f.dependency={name,declared:!!version,version:version?redact(version):null};f.diagnosis.checks.push(t(`Dependency ${name}: ${version?'declared as '+redact(version):'not declared in the supplied package.json'}. Check workspace and installation steps.`,`Dependência ${name}: ${version?'declarada como '+redact(version):'não declarada no package.json fornecido'}. Verifique workspace e instalação.`));}
    }
    if(f.rule==='missing-module')f.diagnosis.checks.push(t('Check import casing against tracked files; Linux paths are case sensitive.','Compare maiúsculas/minúsculas do import com os arquivos versionados; caminhos no Linux diferenciam caixa.'));
    const cause = likelyCause(f, t);
    if (cause) f.diagnosis.rootCause = {...cause, explanation: redact(cause.explanation)};
  }
  const candidates = report.findings.filter(f => f.diagnosis.rootCause);
  const first = candidates.length === 1 ? candidates[0] : null;
  report.investigation = {
    primarySignature: first?.signature ?? null,
    confidence: first ? 'strong-pattern' : 'none',
    explanation: first
      ? t('One diagnostic has a likely cause backed by direct evidence. Check the other diagnostics independently.',
        'Um diagnóstico tem uma causa provável com evidência direta. Verifique os demais de forma independente.')
      : t('Review each diagnostic with its evidence and suggested checks.',
        'Revise cada diagnóstico junto das evidências e das verificações sugeridas.')
  };
  for (const f of report.findings) f.role = f === first ? 'investigate-first' : 'independent-or-related';
  return report;
}
