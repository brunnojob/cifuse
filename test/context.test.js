import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyze,markdown} from '../src/engine.js';
import {enrich,sourceLocations} from '../src/context.js';
const scan=text=>analyze([{name:'build.log',text}]);
test('extracts TS, compiler and Python paths but rejects traversal and absolute paths',()=>{
 assert.deepEqual(sourceLocations('src/a.ts(12,7): error TS2322\nsrc/b.c:4:2: error\nFile "app/main.py", line 8').map(x=>[x.path,x.line,x.column]),[['src/a.ts',12,7],['src/b.c',4,2],['app/main.py',8,null]]);
 assert.deepEqual(sourceLocations('../secret.js:4:2\n/etc/secret.js:4\nC:\\secret.js:4'),[]);
});
test('verifies source snippets, commit links and separate log evidence',()=>{
 const report=enrich(scan('src/a.ts(2,1): error TS2322: bad'),{'src/a.ts':'const a=1;\nconst b: number="bad";\n','package.json':'{"packageManager":"pnpm@10","engines":{"node":">=22"}}'},{repository:'owner/repo',commit:'a'.repeat(40)});
 const f=report.findings[0];assert.equal(f.locations[0].file,'build.log');assert.equal(f.locations[0].line,1);assert.equal(f.codeLocations[0].path,'src/a.ts');assert.equal(f.codeLocations[0].line,2);assert.equal(f.codeLocations[0].verified,true);assert.match(f.codeLocations[0].url,/#L2$/);assert.equal(report.context.packageManager,'pnpm@10');assert.doesNotMatch(markdown(report),/const b/);
});
test('missing source or invalid line never becomes a verified link',()=>{
 const r=enrich(scan('src/a.ts:99: error TS2322: bad'),{'src/a.ts':'a'},{repository:'a/b',commit:'a'.repeat(40)});assert.equal(r.findings[0].codeLocations[0].verified,false);assert.equal(r.findings[0].codeLocations[0].url,null);
});
test('keeps order and exit wrappers from predicting a cause', () => {
  for (const text of [
    'ENOTFOUND service\nFAIL test/auth\nProcess completed with exit code 1',
    'Error: previous output mentioned ERR_PNPM_OUTDATED_LOCKFILE\nProcess completed with exit code 1',
    'Process completed with exit code 1'
  ]) {
    const report = enrich(scan(text));
    assert.equal(report.investigation.primarySignature, null);
    assert.equal(report.investigation.confidence, 'none');
    assert.ok(report.findings.every(finding => !finding.diagnosis.rootCause));
    assert.doesNotMatch(markdown(report), /Likely cause/);
  }
});

test('shows a likely cause on the explicit pnpm diagnostic and leaves exit wrappers independent', () => {
  const report = enrich(analyze([{name: 'build.log', text: 'Process completed with exit code 1\n ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with frozen-lockfile'}], {lang: 'pt-BR'}));
  const [wrapper, lockfile] = report.findings;
  assert.equal(wrapper.role, 'independent-or-related');
  assert.equal(wrapper.diagnosis.rootCause, undefined);
  assert.equal(lockfile.diagnosis.rootCause.kind, 'pnpm-lockfile-drift');
  assert.equal(report.investigation.primarySignature, lockfile.signature);
  assert.match(markdown(report), /Causa provável/);
});

test('requires a unique casing mismatch on the verified line named by the diagnostic', () => {
  const files = {'src/main.js': "import {n} from './utils.js';", 'src/Utils.js': 'export const n=1;'};
  const withoutLocation = "Error: Cannot find module './utils.js'";
  const precise = withoutLocation + ' imported from src/main.js:1:1';
  assert.equal(enrich(scan(precise), files).findings[0].diagnosis.rootCause.kind, 'relative-import-case');
  for (const [log, source] of [
    [withoutLocation, files],
    [precise.replace(':1:1', ':2:1'), files],
    [precise, {...files, 'src/UTILS.js': 'export const n=2;'}],
    [precise, {}]
  ]) {
    assert.equal(enrich(scan(log), source).findings[0].diagnosis.rootCause, undefined);
  }
});
test('source snippets and config values are redacted',()=>{
 const r=enrich(scan('src/a.ts:1: error TS2322: bad'),{'src/a.ts':'const TOKEN="veryprivate";','package.json':'{"packageManager":"TOKEN=veryprivate"}'});assert.ok(!JSON.stringify(r).includes('veryprivate'));
});
test('inspects source imports and declared dependencies using supplied code',()=>{
 const r=enrich(scan("Error: Cannot find module './utils.js' imported from src/main.js:1:1"),{'src/main.js':"import {n} from './utils.js';",'src/Utils.js':'export const n=1;'});
 assert.equal(r.findings[0].codeDiagnostics[0].status,'case-mismatch');assert.deepEqual(r.findings[0].codeDiagnostics[0].candidates,['src/Utils.js']);
 const dependency=enrich(scan("Cannot find module 'react/jsx-runtime'"),{'package.json':'{"dependencies":{"react":"^19.0.0"}}'}).findings[0].dependency;
 assert.deepEqual(dependency,{name:'react',declared:true,version:'^19.0.0'});
});

test('recognizes relative-import-case with Node error-code and location prefixes', () => {
  const files = {
    'src/index.ts': "import { value } from './Helper';\nexport { value };",
    'src/helper.ts': 'export const value = 1;'
  };
  for (const log of [
    "Error: Cannot find module './Helper' imported from src/index.ts:1:23",
    "Error [ERR_MODULE_NOT_FOUND]: Cannot find module './Helper' imported from src/index.ts:1:23",
    "src/index.ts:1:23: Error: Cannot find module './Helper'"
  ]) {
    const report = enrich(scan(log), files);
    const finding = report.findings[0];
    assert.equal(finding.codeLocations[0].verified, true);
    assert.equal(finding.codeDiagnostics[0].status, 'case-mismatch');
    assert.equal(finding.diagnosis.rootCause.kind, 'relative-import-case');
    assert.equal(report.investigation.confidence, 'strong-pattern');
  }
  const wrapped = enrich(scan("Wrapper: Cannot find module './Helper' imported from src/index.ts:1:23"), files);
  assert.equal(wrapped.findings[0].diagnosis.rootCause, undefined);
});
