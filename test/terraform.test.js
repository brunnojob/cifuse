import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {enrich} from '../src/context.js';
import {analyze, exportReport, terminalReport} from '../src/engine.js';

const fixture = readFileSync(new URL('./fixtures/terraform-failures.txt', import.meta.url), 'utf8');
const scan = (text, options) => analyze([{name: 'ci.txt', text}], options);
const terraform = report => report.findings.filter(f => f.rule === 'terraform-error');

test('groups repeated provider diagnostics without merging distinct resource instances', () => {
  const report = scan(fixture);
  assert.equal(report.summary.groups, 3);
  const findings = terraform(report);
  const repeated = findings.find(f => f.count === 2);
  assert.match(repeated.evidence, /modules\/store\/main\.tf:7/);
  assert.match(repeated.evidence, /module\.store\.example_bucket\.logs\[0\]/);
  assert.match(repeated.evidence, /provider returned 409/);
  assert.deepEqual(repeated.locations.map(loc => loc.line), [12, 19]);
  assert.ok(findings.some(f => f.evidence.includes('example_bucket.logs[1]')));
  assert.ok(findings.some(f => f.evidence.includes('infra/main.tf:12') && f.evidence.includes('module "edge"')));
  assert.deepEqual(report.errorGroups[0].files.map(f => [f.path, f.count]), [
    ['infra/main.tf', 1], ['modules/store/main.tf', 3]
  ]);
});

test('handles plain validate output, moving line numbers and localized hints', () => {
  const plain = 'Error: Missing required argument\n\n  on ./main.tf line 8, in resource "example_vm" "api":\n';
  const baseline = scan(plain);
  const report = scan(plain.replace('line 8', 'line 29'), {lang:'pt-BR', baseline});
  const [finding] = terraform(report);
  assert.match(finding.evidence, /main\.tf:29.*example_vm.*api/);
  assert.equal(finding.status, 'existing');
  assert.match(finding.title, /Terraform/);
  assert.match(finding.hint, /recurso/);
  assert.notEqual(finding.hint, baseline.findings[0].hint);
});

test('cleans ANSI, redacts credentials and keeps diagnostics in their GitHub step', () => {
  const step = 'Build\tPlan\t2026-01-02T03:04:05.1234567Z ';
  const rows = ['╷', '│ \x1b[31mError:\x1b[0m invalid token=synthetic-value', '│', '│   on variables.tf line 4:', '╵'];
  const report = scan(rows.map(line => step + line).join('\n'));
  assert.match(terraform(report)[0].evidence, /variables\.tf:4/);
  assert.doesNotMatch(JSON.stringify(report), /synthetic-value/);
  assert.equal(terraform(scan(rows.map((line,i) => (i<3 ? step : step.replace('Plan','Apply')) + line).join('\n'))).length, 0);
});

test('ignores warnings, prose and unrelated or truncated errors without swallowing other tools', () => {
  const text = [
    '╷', '│ Warning: deprecated', '│   on main.tf line 1:', '╵',
    'Help: Error: check these settings', '  on example.tf line 2:',
    '╷', '│ Error: interrupted', '╵', '│ on unrelated.tf line 7:',
    'Error: unrelated', 'running another command', 'on main.tf line 3:',
    'src/demo.ts(1,1): error TS2322: Type mismatch', 'Apply complete!'
  ].join('\n');
  const report = scan(text);
  assert.equal(terraform(report).length, 0);
  assert.ok(report.findings.some(f => f.rule === 'type-error'));
  assert.ok(report.findings.some(f => f.rule === 'generic-error'));
});

test('keeps verified source references but removes local resource names from shared output', async () => {
  const local = enrich(scan(fixture), {'modules/store/main.tf': '\n'.repeat(6) + 'resource "example_bucket" "logs" {}'});
  const repeated = terraform(local).find(f => f.count === 2);
  assert.deepEqual(repeated.codeLocations.map(l => [l.path, l.line, l.verified]), [['modules/store/main.tf', 7, true]]);
  const shared = await exportReport(local);
  assert.match(terminalReport(local, shared), /module\.store\.example_bucket\.logs\[0\]/);
  assert.doesNotMatch(JSON.stringify(shared), /example_bucket|provider returned/);
  assert.equal(terraform(shared).find(f => f.count === 2).codeLocations[0].line, 7);
});

test('deduplicates changing provider request IDs but not status codes or different addresses', () => {
  const message = (code, id) => [
    '╷', '│ Error: creating example bucket: StatusCode: ' + code + ', RequestID: ' + id + ', AccessDenied',
    '│', '│   with example_bucket.logs["east"],',
    '│   on main.tf line 7, in resource "example_bucket" "logs":', '╵'
  ].join('\n');
  const report = scan([message(403, 'abc-123'), message(403, 'def-456'), message(401, 'xyz-789')].join('\n'));
  assert.deepEqual(terraform(report).map(f => f.count), [2,1]);
});

test('does not turn paths embedded in a provider message into source references', () => {
  const report = enrich(scan('Error: see other.ts:22\n\n  on ../external/main.tf line 32:\n'));
  assert.deepEqual(terraform(report)[0].codeLocations, []);
});

test('matches state locks, plugin load failures, invalid providers and expired credentials without a source location', () => {
  const fixture = readFileSync(new URL('./fixtures/terraform-lock-and-plugin.txt', import.meta.url), 'utf8');
  const report = scan(fixture);
  const findings = terraform(report);
  assert.deepEqual(findings.map(f => f.locations[0].line), [3, 12, 17, 20]);
  assert.ok(findings.every(f => f.rule === 'terraform-error'));
  assert.match(findings[0].evidence, /Error acquiring the state lock/);
  assert.match(findings[1].evidence, /Could not load plugin/);
  assert.match(findings[2].evidence, /InvalidProvider/);
  assert.match(findings[3].evidence, /ExpiredToken/);
  assert.equal(new Set(findings.map(f => f.signature)).size, 4);
});

test('repeated state lock errors group by message and stay distinct from other provider failures', () => {
  const block = code => ['╷', '│ Error: Error acquiring the state lock', '│', '│ Error message: ' + code, '╵'].join('\n');
  const report = scan([block('ConditionalCheckFailedException'), block('ConditionalCheckFailedException'), block('Timeout')].join('\n'));
  assert.deepEqual(terraform(report).map(f => f.count), [2, 1]);
  assert.equal(scan('╷\n│ Error: unrelated failure\n╵').findings.some(f => f.rule === 'terraform-error'), false);
});

test('keeps boxed errors from another GitHub job that interrupt a known failure', () => {
  const row = (job, line) => job + '\tPlan\t2026-01-02T03:04:05.1234567Z ' + line;
  const lock = row('infra', '│ Error: Error acquiring the state lock');
  const disk = '│ ENOSPC: no space left on device';
  const rules = rows => scan(rows.join('\n')).findings.map(f => f.rule).sort();
  assert.deepEqual(rules([lock, row('build', disk), row('infra', '│ Lock Info:')]), ['disk-full', 'terraform-error']);
  const interrupted = scan([lock, row('build', 'compiling'), row('infra', '│ ENOSPC: no space left on device')].join('\n'));
  assert.match(terraform(interrupted)[0].evidence, /ENOSPC/);
  assert.deepEqual(rules([lock, row('infra', disk)]), ['terraform-error']);
});
