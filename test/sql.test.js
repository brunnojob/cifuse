import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {analyze, exportReport, markdown, signature} from '../src/engine.js';

const scan = (text, options) => analyze([{name: 'migrate.log', text}], options);
const fixture = name => readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8');

test('groups Postgres, MySQL, Prisma and Flyway migration failures from the fixture without double-counting', () => {
  const report = scan(fixture('sql-migrations'));

  assert.ok(report.findings.every(finding => finding.rule === 'database-migration'),
    JSON.stringify(report.findings.map(f => [f.rule, f.evidence])));

  // Repeated psql errors in the same migration file collapse into one finding with count 2.
  const psqlFinding = report.findings.find(f => f.evidence.includes('db/migrations/001_orders.sql'));
  assert.ok(psqlFinding);
  assert.equal(psqlFinding.count, 2);

  // Prisma P3018 and Flyway Migration failed fold nested `ERROR: relation ...` lines without double-counting.
  assert.equal(report.findings.length, 10);
  assert.equal(report.summary.signals, 11);

  const codes = report.errorGroups.map(group => [group.code, group.count, group.files.map(file => [file.kind, file.path])]);
  assert.deepEqual(codes, [
    [null, 5, [['source', 'db/migrations/001_orders.sql'], ['log', 'migrate.log']]],
    ['MySQL 1064', 1, [['log', 'migrate.log']]],
    ['MySQL 1146', 1, [['source', 'migrations/002_billing.sql']]],
    ['P3009', 1, [['log', 'migrate.log']]],
    ['P1001', 1, [['log', 'migrate.log']]],
    ['P3018', 1, [['log', 'migrate.log']]],
    ['42P01', 1, [['source', 'db/migration/V20260115__add_orders_table.sql']]],
  ]);

  const p3009 = report.findings.find(f => f.evidence.includes('Prisma P3009'));
  assert.match(p3009.evidence, /20260115120000_add_billing_index/);
  assert.match(p3009.hint, /prisma migrate resolve/i);

  const p1001 = report.findings.find(f => f.evidence.includes('Prisma P1001'));
  assert.match(p1001.hint, /database server could not be reached/i);

  const p3018 = report.findings.find(f => f.evidence.includes('Prisma P3018'));
  assert.match(p3018.evidence, /20260120093000_add_orders_fk/);
  assert.match(p3018.evidence, /relation "customers" does not exist/);

  const flywayMig = report.findings.find(f => f.evidence.includes('Flyway Migration V20260115__add_orders_table.sql'));
  assert.match(flywayMig.evidence, /line 14.*relation "customers" does not exist/);

  const flywayVal = report.findings.find(f => f.evidence.includes('Flyway Validate failed'));
  assert.match(flywayVal.hint, /checksum mismatch/i);
});

test('recognizes Postgres drivers, verbose SQLSTATE, pg_restore, MySQL driver codes and PrismaClient errors', () => {
  const log = [
    'ERROR:  42P01: relation "audit_log" does not exist',
    'pg_restore: error: could not execute query: ERROR:  role "deploy" does not exist',
    'psycopg2.errors.UniqueViolation: duplicate key value violates unique constraint "orders_code_key"',
    'psycopg2.ProgrammingError: column "archived_at" of relation "orders" does not exist',
    'FATAL:  database "app_ci" does not exist',
    'SqlError: ER_NO_SUCH_TABLE: Table \'app.sessions\' doesn\'t exist',
    'Error: ER_DUP_ENTRY: Duplicate entry \'k1\' for key \'PRIMARY\'',
    'PrismaClientKnownRequestError:',
    'Invalid `prisma.user.create()` invocation:',
    'Unique constraint failed on the fields: (`email`)',
    "code: 'P2002',",
    'Caused by: org.flywaydb.core.internal.command.DbMigrate$FlywayMigrateException: Migration V3__create_invoices.sql failed',
    'SQL State  : 42601',
    'Error Code : 1064',
    'Message    : You have an error in your SQL syntax',
    '  Position: 42',
    'Location   : classpath:db/migration/V3__create_invoices.sql (/runner/db/migration/V3__create_invoices.sql)',
    'Line       : 8',
  ].join('\n');

  const report = scan(log);
  assert.equal(report.findings.length, 9);
  assert.ok(report.findings.every(f => f.rule === 'database-migration'));
  assert.deepEqual(report.errorGroups.map(g => g.code), [
    '42P01', null, 'ER_NO_SUCH_TABLE', 'ER_DUP_ENTRY', 'P2002', '42601',
  ]);
  const flyway = report.errorGroups.find(g => g.code === '42601');
  assert.deepEqual(flyway.files.map(f => [f.kind, f.path]), [['source', 'db/migration/V3__create_invoices.sql']]);
});

test('supports PT-BR localized titles and specific database hints', () => {
  const pt = scan(fixture('sql-migrations'), {lang: 'pt-BR'});
  assert.ok(pt.findings.every(f => f.title === 'Falha de SQL ou migração de banco de dados'));
  assert.match(pt.findings.find(f => f.evidence.includes('P3009')).hint, /prisma migrate resolve/);
  assert.match(pt.findings.find(f => f.evidence.includes('P1001')).hint, /servidor de banco de dados/);
  assert.match(pt.findings.find(f => f.evidence.includes('Validate failed')).hint, /checksum/);
  assert.match(pt.findings.find(f => f.evidence.includes('syntax error')).hint, /sintaxe SQL/);
  assert.match(pt.findings.find(f => f.evidence.includes('duplicate key')).hint, /restrição do banco/);
  assert.match(markdown(pt), /Falha de SQL ou migração de banco de dados/);
});

test('keeps baseline signatures stable across timestamps, line shifts and legacy generic-error baselines', async () => {
  const before = await exportReport(scan([
    'Error: P3009',
    '',
    'migrate found failed migrations in the target database, new migrations will not be applied.',
    'The `20260115_init` migration started at 2026-01-15 10:00:00.000 UTC failed',
    'psql:db/001.sql:10: ERROR:  relation "users" does not exist',
    'ERROR 1064 (42000) at line 10: You have an error in your SQL syntax near \'X\' at line 10',
  ].join('\n')));

  const after = await exportReport(scan([
    'Error: P3009',
    '',
    'migrate found failed migrations in the target database, new migrations will not be applied.',
    'The `20260115_init` migration started at 2026-01-16 14:22:11.999 UTC failed',
    'psql:db/001.sql:42: ERROR:  relation "users" does not exist',
    'ERROR 1064 (42000) at line 99: You have an error in your SQL syntax near \'X\' at line 99',
  ].join('\n')), before);

  assert.equal(after.summary.new, 0);
  assert.equal(after.summary.resolved, 0);
  assert.equal(after.summary.unchanged, 3);

  // Legacy baseline that recorded Postgres or Prisma lines as generic-error still matches.
  const line = 'ERROR:  relation "users" does not exist';
  const legacyBaseline = {schemaVersion: 1, findings: [{signature: signature('generic-error', line)}]};
  const reconciled = scan(line, {baseline: legacyBaseline});
  assert.equal(reconciled.summary.new, 0);
  assert.equal(reconciled.summary.resolved, 0);
});

test('isolates interleaved GitHub CLI job streams when reading multi-line Prisma and Flyway blocks', () => {
  const gh = (job, text) => `${job}\tMigrate\t2026-01-15T10:00:00.0000000Z ${text}`;
  const log = [
    gh('job-a', 'Error: P3018'),
    gh('job-b', 'ERROR: Migration V1__init.sql failed'),
    gh('job-a', 'Migration name: 20260120_a'),
    gh('job-b', 'SQL State  : 42P01'),
    gh('job-b', 'Message    : ERROR: relation "accounts" does not exist'),
    gh('job-b', 'Location   : db/migration/V1__init.sql'),
    gh('job-a', 'Database error:'),
    gh('job-a', 'ERROR: relation "orders" does not exist'),
  ].join('\n');

  const report = scan(log);
  assert.equal(report.findings.length, 2);
  const prisma = report.findings.find(f => f.evidence.includes('Prisma P3018'));
  const flyway = report.findings.find(f => f.evidence.includes('Flyway Migration V1__init.sql'));
  assert.match(prisma.evidence, /20260120_a.*relation "orders" does not exist/);
  assert.doesNotMatch(prisma.evidence, /accounts/);
  assert.match(flyway.evidence, /relation "accounts" does not exist/);
  assert.doesNotMatch(flyway.evidence, /orders/);
});

test('ignores normal migration logs, unrelated prose and lets higher-priority rules and redaction apply', () => {
  const cleanLog = [
    'Successfully applied 3 migrations to schema "public".',
    'Schema is up to date. No migration necessary.',
    'Applying migration `20260115120000_init`',
    'INFO: See Prisma P3009 documentation for recovery steps',
    'WARN: duplicate key ignored during dry run',
    'INFO: Validate failed: custom form check only',
    'Migration completed successfully',
  ].join('\n');
  assert.equal(scan(cleanLog).summary.groups, 0);

  // Unrelated prose with ERROR: relation ... or non-MySQL ERROR 404 must not become database-migration.
  const unrelated = scan([
    'ERROR: relation between frontend and backend is undocumented',
    'ERROR 404 (NotFound): endpoint missing',
  ].join('\n'));
  assert.ok(!unrelated.findings.some(f => f.rule === 'database-migration'));

  // Higher-priority rules keep precedence, and secrets are redacted.
  const token = 'ghp_' + 'a'.repeat(36);
  const mixed = scan([
    `ERROR:  relation "${token}" does not exist`,
    'Error: connect ECONNREFUSED 127.0.0.1:5432',
    'ENOSPC: no space left on device',
  ].join('\n'));
  assert.deepEqual(mixed.findings.map(f => f.rule), ['database-migration', 'network-failure', 'disk-full']);
  assert.ok(!JSON.stringify(mixed).includes(token));
  assert.match(mixed.findings[0].evidence, /\[REDACTED\]/);
});
