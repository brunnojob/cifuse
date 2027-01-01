const annotation = /^##\[(?:error|warning)\]\s*/;

// PostgreSQL / libpq / psql / pg_restore / Python & Node Postgres driver errors.
const psqlPrefix = /^(?:psql:((?:[A-Za-z]:)?[^\r\n:]+?):(\d+):\s*|pg_restore:\s+error:\s+could not execute query:\s+)?(?:(ERROR|FATAL):\s*(?:([0-9A-Z]{5}):\s*)?|(?:(?:psycopg2|psycopg|asyncpg)\.(?:(?:errors|exceptions)\.)?[A-Za-z0-9_]+|PostgresError|error):\s*)(.+)$/;
const postgresPhrase = /^(?:relation "[^"\r\n]+" (?:does not exist|already exists)|column "[^"\r\n]+"(?: of relation "[^"\r\n]+")? (?:does not exist|already exists)|(?:database|role|schema|type|function|sequence|index|table|constraint) "[^"\r\n]+" (?:does not exist|already exists)|syntax error at (?:or near [^\r\n]+|end of input)|duplicate key value violates unique constraint "[^"\r\n]+"|null value in column "[^"\r\n]+"(?: of relation "[^"\r\n]+")? violates not-null constraint|(?:insert or update|update or delete) on table "[^"\r\n]+" violates foreign key constraint "[^"\r\n]+"|new row for relation "[^"\r\n]+" violates check constraint "[^"\r\n]+"|cannot drop (?:table|column|view|schema|type|function) [^\r\n]+ because other objects depend on it|deadlock detected|could not serialize access due to concurrent update|current transaction is aborted, commands ignored until end of transaction block|password authentication failed for user "[^"\r\n]+")/i;

// MySQL / MariaDB CLI and driver errors.
const mysqlCliError = /^ERROR\s+(\d{4})\s+\(([0-9A-Z]{5})\)(?:\s+at line (\d+)(?:\s+in file:\s*'([^'\r\n]+)')?)?:\s*(.+)$/;
const mysqlDriverError = /^(?:(?:Error|SqlError):\s*)?(ER_[A-Z0-9_]+)(?::\s*(.+))?$/;
const mysqlKnownDriverCodes = new Set([
  'ER_PARSE_ERROR',
  'ER_NO_SUCH_TABLE',
  'ER_DUP_ENTRY',
  'ER_BAD_FIELD_ERROR',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_TABLE_EXISTS_ERROR',
  'ER_NO_REFERENCED_ROW',
  'ER_NO_REFERENCED_ROW_2',
  'ER_ROW_IS_REFERENCED',
  'ER_ROW_IS_REFERENCED_2',
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_DATA_TOO_LONG',
  'ER_TRUNCATED_WRONG_VALUE',
  'ER_NO_DEFAULT_FOR_FIELD',
  'ER_CANT_DROP_FIELD_OR_KEY',
  'ER_DUP_FIELDNAME',
  'ER_DUP_KEYNAME',
]);

// Prisma CLI and PrismaClient errors.
const prismaErrorHeader = /^Error:\s*(P[1-6]\d{3})(?::\s*(.*))?$/;
const prismaClientHeader = /^(?:Error:\s*)?(PrismaClient(?:KnownRequest|Initialization|RustPanic|Validation)Error)(?::\s*(.*))?$/;
const prismaCodeProp = /\bcode:\s*['"]?(P[1-6]\d{3})['"]?/;
const prismaInlineCode = /\b(P[1-6]\d{3})\b/;
const prismaMigrationName = /^Migration name:\s*(\S+)$/i;
const prismaFailedMigrationLine = /^The `([^`\r\n]+)` migration started at .+ failed$/i;
const prismaDbErrorCode = /^Database error code:\s*([0-9A-Z]{4,6})$/i;
const prismaDbErrorHeader = /^Database error:\s*(.*)$/i;
const prismaSqlFile = /\b((?:[A-Za-z]:)?[^\s'"`()]+?\.sql)\b/i;
const prismaHelpSentence = /\s*Read more about how to resolve[^\r\n]*$/i;

// Flyway CLI and Maven/Gradle plugin errors.
const flywayMigrationHeader = /^(?:(?:ERROR:\s*|\[ERROR\]:?\s*)|(?:Caused by:\s*)?(?:org\.flywaydb\.[^\s:]+:\s*))?Migration\s+(\S+\.sql|\S+)\s+failed\b(.*)$/i;
const flywayValidateHeader = /^(?:(?:ERROR:\s*|\[ERROR\]:?\s*)|(?:Caused by:\s*)?(?:org\.flywaydb\.[^\s:]+:\s*))?Validate failed:\s*(.+)$/i;
const flywayMeta = /^(SQL State|Error Code|Message|Location|Line|Statement)\s*:\s*(.*)$/;
const flywayMessageContinuation = /^(?:Position|Detail|Hint|Where|Line\s+\d+)\s*:/i;
const flywayRule = /^-{5,}$/;
const flywayDetectedDetail = /^Detected failed migration\b.+$/i;
const maxInterleavedScan = 200;

const sqlStatePattern = /^[0-9A-Z]{5}$/;
const normalizePath = value => value.replaceAll('\\', '/').replace(/^\.\//, '');

function cleanFlywayLocation(raw) {
  const withoutParens = raw.replace(/\s+\([^()\r\n]*\)\s*$/, '').trim();
  const withoutScheme = withoutParens.replace(/^(?:classpath|filesystem):/i, '');
  return withoutScheme ? normalizePath(withoutScheme) : undefined;
}

function normalizeSqlSignature(text) {
  return text
    .replace(/\bstarted at \d{4}-\d{2}-\d{2}[T ][\d:.]+(?:\s*UTC|Z)?\b/gi, 'started at <time>')
    .replace(/\bat line \d+\b/gi, 'at line #')
    .replace(/\s*\(line \d+\)/gi, '');
}

function readPrismaBlock(i, code, inlineMessage, prefix, all, lineAt, stream) {
  let summary = inlineMessage ? inlineMessage.replace(prismaHelpSentence, '').trim() : '';
  let migration;
  let path;
  let dbError = '';
  let dbCode;
  const consumed = [];
  let expectDbErrorNext = false;
  const scanLimit = Math.min(all.length, i + maxInterleavedScan);
  let seen = 0;

  for (let j = i + 1; j < scanLimit && seen < 25; j++) {
    if (stream(all[j]) !== prefix) continue;
    seen++;
    const next = lineAt(j);
    if (!next) continue;
    if (prismaErrorHeader.test(next) || prismaClientHeader.test(next) ||
        flywayMigrationHeader.test(next) || flywayValidateHeader.test(next)) break;

    if (expectDbErrorNext) {
      expectDbErrorNext = false;
      dbError = next.replace(/^ERROR:\s*/i, '').trim();
      consumed.push(j);
      continue;
    }

    const migMatch = prismaMigrationName.exec(next);
    if (migMatch) {
      migration = migMatch[1];
      const fileMatch = prismaSqlFile.exec(next);
      if (fileMatch) path = normalizePath(fileMatch[1]);
      consumed.push(j);
      continue;
    }

    const failedMig = prismaFailedMigrationLine.exec(next);
    if (failedMig) {
      migration ??= failedMig[1];
      summary = summary ? `${summary} (${next})` : next;
      consumed.push(j);
      continue;
    }

    const codeMatch = prismaDbErrorCode.exec(next);
    if (codeMatch) {
      dbCode = codeMatch[1];
      consumed.push(j);
      continue;
    }

    const dbHeader = prismaDbErrorHeader.exec(next);
    if (dbHeader) {
      consumed.push(j);
      if (dbHeader[1].trim()) dbError = dbHeader[1].trim().replace(/^ERROR:\s*/i, '');
      else expectDbErrorNext = true;
      continue;
    }

    if (/^DbError\s*\{/.test(next)) {
      consumed.push(j);
      continue;
    }

    if (/^Please make sure your database server is running\b/i.test(next)) {
      consumed.push(j);
      continue;
    }

    if (!summary && !/^(?:at\s+\S|→|\d+\s)/.test(next)) {
      const cleaned = next.replace(prismaHelpSentence, '').trim();
      if (cleaned) {
        summary = cleaned;
        const fileMatch = prismaSqlFile.exec(next);
        if (fileMatch && !path) path = normalizePath(fileMatch[1]);
        consumed.push(j);
        continue;
      }
    }

    // Stop once unrelated output appears after we already gathered block details.
    if (summary && !/^Error code\b/i.test(next)) break;
  }

  const parts = [`Prisma ${code}`];
  if (migration) parts.push(`[${migration}]`);
  const detail = dbError
    ? `${dbError}${dbCode ? ` (${dbCode})` : ''}`
    : (summary || 'database error');
  const evidence = `${parts.join(' ')}: ${detail}`;
  return {code, path, evidence, consumed};
}

function readPrismaClientBlock(i, errorType, inlineMessage, prefix, all, lineAt, stream) {
  let code = prismaInlineCode.exec(inlineMessage)?.[1] ?? null;
  let detail = inlineMessage?.trim() ?? '';
  const consumed = [];
  const scanLimit = Math.min(all.length, i + maxInterleavedScan);
  let seen = 0;

  for (let j = i + 1; j < scanLimit && seen < 16; j++) {
    if (stream(all[j]) !== prefix) continue;
    seen++;
    const next = lineAt(j);
    if (!next) continue;
    if (prismaErrorHeader.test(next) || prismaClientHeader.test(next)) break;
    const propCode = prismaCodeProp.exec(next);
    if (propCode) {
      code ??= propCode[1];
      consumed.push(j);
      continue;
    }
    if (/^(?:Invalid `.+` invocation:|Unique constraint failed\b|Foreign key constraint failed\b|The table `.+` does not exist\b|The column `.+` does not exist\b|Can't reach database server\b)/i.test(next)) {
      if (!detail || /^Invalid `/.test(detail)) detail = next;
      else if (!detail.includes(next)) detail = `${detail} — ${next}`;
      consumed.push(j);
      continue;
    }
    if (/^\s*at\s+\S/.test(next)) break;
  }

  if (!code && !detail) return undefined;
  const evidence = `${errorType}${code ? ` (${code})` : ''}${detail ? ': ' + detail : ''}`;
  return {code, path: undefined, evidence, consumed};
}

function readFlywayMigrationBlock(i, script, prefix, all, lineAt, stream) {
  let sqlState = null;
  let errorCode = null;
  let message = '';
  let path;
  let lineNum;
  let lastField = '';
  const consumed = [];
  const scanLimit = Math.min(all.length, i + maxInterleavedScan);
  let seen = 0;

  for (let j = i + 1; j < scanLimit && seen < 20; j++) {
    if (stream(all[j]) !== prefix) continue;
    seen++;
    const next = lineAt(j);
    if (!next) {
      if (message || path) break;
      continue;
    }
    if (flywayRule.test(next)) {
      consumed.push(j);
      continue;
    }
    const meta = flywayMeta.exec(next);
    if (!meta) {
      if (lastField === 'Message' && flywayMessageContinuation.test(next)) {
        consumed.push(j);
        continue;
      }
      break;
    }
    const field = meta[1];
    const value = meta[2].trim();
    lastField = field;
    consumed.push(j);
    if (field === 'SQL State' && sqlStatePattern.test(value) && value !== '00000') sqlState = value;
    else if (field === 'Error Code' && /^\d+$/.test(value) && value !== '0') errorCode = value;
    else if (field === 'Message' && value) message = value.replace(/^ERROR:\s*/i, '');
    else if (field === 'Location' && value) path = cleanFlywayLocation(value);
    else if (field === 'Line' && /^\d+$/.test(value)) lineNum = value;
  }

  const code = sqlState ?? (errorCode ? `SQL ${errorCode}` : null);
  const linePart = lineNum ? ` (line ${lineNum})` : '';
  const evidence = `Flyway Migration ${script} failed${linePart}${message ? ': ' + message : ''}`;
  return {code, path, evidence, consumed};
}

function readFlywayValidateBlock(i, reason, prefix, all, lineAt, stream) {
  let detail = '';
  const consumed = [];
  const scanLimit = Math.min(all.length, i + maxInterleavedScan);
  let seen = 0;
  for (let j = i + 1; j < scanLimit && seen < 8; j++) {
    if (stream(all[j]) !== prefix) continue;
    seen++;
    const next = lineAt(j);
    if (!next) break;
    if (flywayDetectedDetail.test(next)) {
      if (!detail) detail = next;
      consumed.push(j);
      continue;
    }
    if (/^->\s+(?:Applied to database|Resolved locally)\s*:/.test(next)) {
      consumed.push(j);
      continue;
    }
    break;
  }
  const evidence = `Flyway Validate failed: ${reason}${detail ? ' — ' + detail : ''}`;
  return {code: null, path: undefined, evidence, consumed};
}

// Reads PostgreSQL, MySQL/MariaDB, Prisma and Flyway SQL/migration failures.
export function sqlReader(all, {clean, stream, signatureFor, rules}) {
  const results = new Map();
  const sqlRule = rules.find(entry => entry.id === 'database-migration');
  const lineAt = i => clean(all[i]).replace(annotation, '');
  const peekSameStream = (start, prefix) => {
    const limit = Math.min(all.length, start + maxInterleavedScan);
    for (let j = start; j < limit; j++) {
      if (stream(all[j]) === prefix) return lineAt(j);
    }
    return '';
  };

  const record = (i, {code, path, evidence, consumed = []}) => {
    const sigText = normalizeSqlSignature(evidence);
    const item = {
      rule: sqlRule,
      code: code ?? null,
      path,
      evidence,
      signature: signatureFor(`${sqlRule.id}:${code ?? ''}:${path ?? ''}`, sigText),
    };
    results.set(i, item);
    for (const j of consumed) results.set(j, {duplicateOf: item});
  };

  for (let i = 0; i < all.length; i++) {
    if (results.has(i)) continue;
    const line = lineAt(i), prefix = stream(all[i]);
    if (!line) continue;

    // 1. Flyway migration or validation failure block.
    const flywayMig = flywayMigrationHeader.exec(line);
    if (flywayMig) {
      const nextLine = peekSameStream(i + 1, prefix);
      const hasFlywayContext = /(?:^|[\s:])(?:flyway|ERROR:|\[ERROR\]|Caused by:)/i.test(line) ||
        flywayRule.test(nextLine) || flywayMeta.test(nextLine);
      if (hasFlywayContext) {
        record(i, readFlywayMigrationBlock(i, flywayMig[1], prefix, all, lineAt, stream));
        continue;
      }
    }

    const flywayVal = flywayValidateHeader.exec(line);
    if (flywayVal) {
      const nextLine = peekSameStream(i + 1, prefix);
      const isFlyway = /migration/i.test(flywayVal[1]) ||
        flywayDetectedDetail.test(nextLine) ||
        /flyway/i.test(line);
      if (isFlyway) {
        record(i, readFlywayValidateBlock(i, flywayVal[1].trim(), prefix, all, lineAt, stream));
        continue;
      }
    }

    // 2. Prisma CLI error (`Error: P3009`, `Error: P1001: ...`, `Error: P3018`, etc.).
    const prismaErr = prismaErrorHeader.exec(line);
    if (prismaErr) {
      record(i, readPrismaBlock(i, prismaErr[1], prismaErr[2], prefix, all, lineAt, stream));
      continue;
    }

    // 3. PrismaClient runtime/init error.
    const prismaClient = prismaClientHeader.exec(line);
    if (prismaClient) {
      const parsed = readPrismaClientBlock(i, prismaClient[1], prismaClient[2], prefix, all, lineAt, stream);
      if (parsed) {
        record(i, parsed);
        continue;
      }
    }

    // 4. MySQL / MariaDB CLI error (`ERROR 1064 (42000): ...`).
    const mysqlCli = mysqlCliError.exec(line);
    if (mysqlCli) {
      const [, errNum, sqlState, lineNum, file, message] = mysqlCli;
      const path = file ? normalizePath(file) : undefined;
      const linePart = lineNum ? ` at line ${lineNum}` : '';
      const evidence = `MySQL ERROR ${errNum} (${sqlState})${linePart}: ${message.trim()}`;
      record(i, {code: `MySQL ${errNum}`, path, evidence});
      continue;
    }

    // 5. MySQL driver symbolic error (`ER_NO_SUCH_TABLE: ...`).
    const mysqlDriver = mysqlDriverError.exec(line);
    if (mysqlDriver && mysqlKnownDriverCodes.has(mysqlDriver[1])) {
      const [, driverCode, message] = mysqlDriver;
      const evidence = message ? `${driverCode}: ${message.trim()}` : driverCode;
      record(i, {code: driverCode, path: undefined, evidence});
      continue;
    }

    // 6. PostgreSQL (`psql`, server, libpq, pg, psycopg, asyncpg).
    const pg = psqlPrefix.exec(line);
    if (pg) {
      const [, file, lineNum, severity, sqlState, message] = pg;
      const trimmed = message.trim();
      if (postgresPhrase.test(trimmed)) {
        const path = file ? normalizePath(file) : undefined;
        const pos = path && lineNum ? `${path}:${lineNum}: ` : '';
        const level = severity ? `${severity}: ` : 'ERROR: ';
        const statePrefix = sqlState ? `${sqlState}: ` : '';
        const evidence = `${pos}${level}${statePrefix}${trimmed}`;
        record(i, {code: sqlState ?? null, path, evidence});
      }
    }
  }

  return results;
}
