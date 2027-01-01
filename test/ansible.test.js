import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze, markdown} from '../src/engine.js';

const scan = (text, options) => analyze([{name: 'log.txt', text}], options);
const fixture = name => readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8');

test('groups multi-host Ansible task failures, skips ignored tasks and deduplicates summaries', () => {
  const report = scan(fixture('ansible-failures'));
  assert.equal(report.summary.groups, 4);
  assert.equal(report.summary.signals, 6);
  assert.deepEqual(
    report.errorGroups.map(group => [group.rule, group.count, group.files.map(file => file.path)]),
    [['ansible-failure', 6, ['log.txt', 'roles/web/tasks/main.yml']]]
  );

  const byText = text => report.findings.find(finding => finding.evidence.includes(text));
  const unreachable = byText('UNREACHABLE');
  assert.equal(unreachable.count, 1);
  assert.match(unreachable.evidence, /TASK \[Gathering Facts\] \[web3\.example\.test\] UNREACHABLE: Failed to connect to the host via ssh/);

  const loop = byText('Install packages');
  assert.equal(loop.count, 2, 'counts both failed items and skips the All items completed summary');
  assert.match(loop.evidence, /Failed to download metadata for repo 'appstream'/);

  const nginx = byText('Validate nginx config');
  assert.equal(nginx.count, 2, 'groups web1 and web2 under one signature');
  assert.match(nginx.evidence, /^roles\/web\/tasks\/main\.yml:24 TASK \[Validate nginx config\] \[web1\.example\.test\] FAILED: nginx: \[emerg\] unknown directive/);
  assert.ok(!nginx.evidence.includes('non-zero return code'), 'prefers stderr over generic msg');

  const handler = byText('Reload nginx');
  assert.equal(handler.count, 1);
  assert.match(handler.evidence, /^RUNNING HANDLER \[Reload nginx\] \[web1\.example\.test\] FAILED: reload hook returned status 1$/);
  assert.ok(!report.findings.some(finding => finding.evidence.includes('service exporter not found')));
  assert.ok(!report.findings.some(finding => finding.evidence.includes('PLAY RECAP')));

  const pt = markdown(scan(fixture('ansible-failures'), {lang: 'pt-BR'}));
  assert.match(pt, /Falha de tarefa ou playbook Ansible/);
});

test('groups unreachable hosts when the host name appears inside the ssh message', () => {
  const log = [
    'TASK [Gathering Facts] ***',
    'fatal: [web-1.prod.test]: UNREACHABLE! => {"msg": "ssh: connect to host web-1.prod.test port 22: Connection refused"}',
    'fatal: [web-2.prod.test]: UNREACHABLE! => {"msg": "ssh: connect to host web-2.prod.test port 22: Connection refused"}'
  ].join('\n');
  const report = scan(log);
  assert.equal(report.summary.groups, 1);
  assert.equal(report.summary.signals, 2);
});

test('keeps task path line changes stable in baselines and separates different tasks', () => {
  const build = line => [
    'TASK [Restart app] ***',
    `task path: roles/app/tasks/main.yml:${line}`,
    'fatal: [app1]: FAILED! => {"msg": "restart failed"}',
    'TASK [Reload proxy] ***',
    'fatal: [app1]: FAILED! => {"msg": "restart failed"}'
  ].join('\n');
  const before = scan(build(10));
  const after = scan(build(42), {baseline: before});
  assert.equal(before.summary.groups, 2);
  assert.equal(after.summary.new, 0);
  assert.equal(after.summary.resolved, 0);
});

test('reports Ansible ERROR! YAML syntax and missing collection with file locations', () => {
  const log = [
    'ERROR! Syntax Error while loading YAML.',
    '  mapping values are not allowed in this context',
    '',
    "The error appears to be in '/runner/work/app/site.yml': line 12, column 7, but may",
    'be elsewhere in the file depending on the exact syntax problem.',
    '',
    "ERROR! couldn't resolve module/action 'community.general.ufw'. This often indicates a misspelling."
  ].join('\n');
  const report = scan(log);
  assert.equal(report.summary.groups, 2);
  assert.equal(report.findings[0].evidence, '/runner/work/app/site.yml:12:7 Syntax Error while loading YAML.: mapping values are not allowed in this context');
  assert.equal(report.errorGroups[0].files[0].path, '/runner/work/app/site.yml');
  assert.equal(report.findings[1].evidence, "couldn't resolve module/action 'community.general.ufw'. This often indicates a misspelling.");

  const moved = log.replace('line 12, column 7', 'line 20, column 3');
  assert.equal(scan(moved, {baseline: report}).summary.new, 0);
});

test('extracts module_stdout traceback when module_stderr only reports closed connection and handles no_log', () => {
  const log = [
    'TASK [Run migration] ***',
    'fatal: [db1]: FAILED! => {"changed": false, "module_stderr": "Shared connection to db1 closed.\\r\\n", "module_stdout": "Traceback (most recent call last):\\r\\n  File \\"x.py\\"\\r\\nModuleNotFoundError: No module named \'psycopg2\'\\r\\n", "msg": "MODULE FAILURE"}',
    'TASK [Deploy secret] ***',
    'fatal: [db1]: FAILED! => {"censored": "the output has been hidden due to the fact that \'no_log: true\' was specified for this result", "changed": false}'
  ].join('\n');
  const report = scan(log);
  assert.equal(report.summary.groups, 2);
  assert.match(report.findings[0].evidence, /ModuleNotFoundError: No module named 'psycopg2'/);
  assert.match(report.findings[1].evidence, /no_log: true/);
});

test('redacts secrets in JSON even when redaction breaks closing quotes and keeps stderr fallback', () => {
  const token = 'ghp_' + 'a'.repeat(36);
  const log = [
    'TASK [Call API] ***',
    `fatal: [web1]: FAILED! => {"changed": false, "stderr": "Authorization: Bearer ${token}"}`,
    'TASK [Call API multiline] ***',
    'fatal: [web1]: FAILED! => {',
    '    "changed": false,',
    `    "stderr": "Authorization: Bearer ${token}"`,
    '}',
    'TASK [Follow-up task] ***',
    'fatal: [web1]: FAILED! => {"msg": "still parsed"}'
  ].join('\n');
  const report = scan(log);
  assert.equal(report.summary.groups, 3);
  assert.equal(report.findings[0].rule, 'ansible-failure');
  assert.match(report.findings[0].evidence, /Authorization: \[REDACTED\]/);
  assert.match(report.findings[1].evidence, /TASK \[Call API multiline\] \[web1\] FAILED: Authorization: \[REDACTED\]/);
  assert.equal(report.findings[2].evidence, 'TASK [Follow-up task] [web1] FAILED: still parsed');
  assert.ok(!JSON.stringify(report).includes(token));
});

test('keeps task state separate across interleaved GitHub CLI job streams', () => {
  const prefixA = 'job-a\tDeploy\t2027-01-01T00:00:01.0000000Z ';
  const prefixB = 'job-b\tBuild\t2027-01-01T00:00:02.0000000Z ';
  const report = analyze([{
    name: 'combined.log',
    text: [
      `${prefixA}TASK [Deploy web] ***`,
      `${prefixB}ERROR! unrelated tool message`,
      `${prefixA}fatal: [web1]: FAILED! => {"msg": "boom"}`
    ].join('\n')
  }]);
  assert.equal(report.summary.groups, 1);
  assert.equal(report.findings[0].evidence, 'TASK [Deploy web] [web1] FAILED: boom');
});

test('ignores non-Ansible lines, passing tasks and generic PLAY RECAP output', () => {
  const benign = [
    'fatal: not a git repository (or any of the parent directories): .git',
    'failed: connection refused',
    'ERROR! custom script complaint with no Ansible context',
    'TASK [Not a banner]',
    'PLAY [Test] ***',
    'TASK [Echo] ***',
    'ok: [web1]',
    'changed: [web1]',
    'skipping: [web1]',
    'fatal: [web1]: FAILED! => {"msg": "allowed failure"}',
    '...ignoring',
    'PLAY RECAP ***',
    'web1 : ok=1 changed=1 unreachable=0 failed=0 skipped=1 rescued=0 ignored=1'
  ].join('\n');
  const report = scan(benign);
  assert.ok(!report.findings.some(finding => finding.rule === 'ansible-failure'), JSON.stringify(report.findings));
  assert.ok(!report.findings.some(finding => finding.evidence.includes('allowed failure')));
});

test('falls back safely on non-JSON payloads and surfaces specific rules like ENOSPC', () => {
  const log = [
    'TASK [Run script] ***',
    'fatal: [web1]: FAILED! => plain failure text',
    'fatal: [web2]: FAILED! => {"msg": "ENOSPC: no space left on device"}'
  ].join('\n');
  const report = scan(log);
  assert.deepEqual(report.findings.map(finding => finding.rule), ['ansible-failure', 'disk-full']);
  assert.equal(report.findings[0].evidence, 'TASK [Run script] [web1] FAILED: plain failure text');
});

test('preserves generic-error alias when Ansible replaces a previous broad match', () => {
  const line = 'fatal: [web1]: FAILED! => {"msg": "boom"}';
  const before = {schemaVersion: 1, findings: [{signature: 'generic-error:' + line.toLowerCase()}]};
  const after = scan(line, {baseline: before});
  assert.equal(after.summary.groups, 1);
  assert.equal(after.findings[0].rule, 'ansible-failure');
  assert.equal(after.summary.new, 0);
  assert.equal(after.summary.resolved, 0);
});

test('keeps independent errors after a redaction-clipped payload', () => {
  const report = scan([
    'fatal: [web1]: FAILED! => {"stderr":"Authorization: Bearer dummy"}',
    'Error: independent downstream failure'
  ].join('\n'));
  assert.deepEqual(report.findings.map(f => f.rule), ['ansible-failure', 'generic-error']);
});
