const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'none'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

const ESCAPE_MAP = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;'};
const INLINE_UNSAFE = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ufeff]/g;
const MULTILINE_UNSAFE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ufeff]/g;
const SHA256_SIGNATURE = /^sha256:[a-f0-9]{64}$/;

const STYLES = `:root{color-scheme:light dark;--bg:#f6f8fa;--surface:#ffffff;--subtle:#f0f4f8;--border:#d0d7de;--text:#17222d;--muted:#52606d;--accent:#17693a;--accent-soft:#e6f4ea;--warn:#9a3412;--warn-bg:#fff4ed;--danger:#b42318;--danger-bg:#fef3f2;--code-bg:#0f1720;--code-text:#e6edf3;--evidence:#f4ce9c}
@media(prefers-color-scheme:dark){:root{--bg:#101a24;--surface:#15222f;--subtle:#111d29;--border:#2b3c4a;--text:#e8edf1;--muted:#a6b5c2;--accent:#bcf29b;--accent-soft:#1a2e22;--warn:#f4ce9c;--warn-bg:#2a2216;--danger:#ffc3b9;--danger-bg:#2f1919;--code-bg:#0b131c;--code-text:#e8edf1;--evidence:#f4ce9c}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:980px;margin:0 auto;padding:28px 20px 44px}
header{padding-bottom:20px;border-bottom:1px solid var(--border);margin-bottom:24px}
.eyebrow{font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:1.6px;text-transform:uppercase;color:var(--muted);margin:0 0 8px}
h1{font-size:clamp(24px,4vw,32px);line-height:1.2;letter-spacing:-.5px;margin:0 0 16px}
h2{font-size:18px;line-height:1.3;letter-spacing:-.2px;margin:28px 0 12px}
p{margin:8px 0}
.notice{font-size:13px;color:var(--muted)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:0 0 14px}
.stat{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px 12px}
.stat dt{font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;text-transform:uppercase;color:var(--muted)}
.stat dd{margin:2px 0 0;font:700 20px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--accent)}
.card{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:14px 16px;margin:0 0 16px}
.badge{display:inline-block;padding:1px 9px;border:1px solid var(--border);border-radius:99px;font:11px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--muted);vertical-align:middle}
.badge-new,.badge-failed{color:var(--danger);border-color:var(--danger);background:var(--danger-bg)}
.badge-resolved,.badge-passed{color:var(--accent);border-color:var(--accent);background:var(--accent-soft)}
.badge-existing{color:var(--muted);background:var(--subtle)}
table{width:100%;border-collapse:collapse;margin:10px 0;font-size:14px}
th,td{padding:8px 12px;border:1px solid var(--border);text-align:left;overflow-wrap:anywhere}
th{background:var(--subtle);font-weight:600}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
.meta-list{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:0;font-size:13px}
.meta-list dt{color:var(--muted);font-weight:600}
.meta-list dd{margin:0;overflow-wrap:anywhere}
.test-list{list-style:none;padding:0;margin:8px 0}
.test-list li{padding:6px 0;border-bottom:1px solid var(--border);font-size:13px;overflow-wrap:anywhere}
.test-list li:last-child{border-bottom:0}
.error-group,.file-group{border:1px solid var(--border);border-radius:8px;background:var(--surface);margin:0 0 14px}
.error-group>summary,.file-group>summary{cursor:pointer;padding:11px 14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;overflow-wrap:anywhere}
.error-group>summary{font-size:15px;font-weight:650}
.file-group{margin:0 10px 10px;background:var(--subtle)}
.file-group>summary{font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.group-title,.file-title{flex:1 1 auto;min-width:0}
.group-count{margin-left:auto;color:var(--accent);font:600 12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.finding{background:var(--surface);border:1px solid var(--border);border-radius:7px;padding:12px 14px;margin:0 10px 10px}
.finding-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 8px}
.diagnostic-count{color:var(--accent);font:700 12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.signature{margin-left:auto;font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--muted);overflow-wrap:anywhere}
.finding-title{font-weight:600;margin:0 0 6px;overflow-wrap:anywhere}
pre{margin:8px 0;padding:10px 12px;border-radius:6px;background:var(--code-bg);color:var(--code-text);border:1px solid var(--border);overflow-x:auto;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
pre.evidence{color:var(--evidence)}
code{font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.hint,.diagnostic,.check{font-size:13px;color:var(--muted);overflow-wrap:anywhere}
.likely-cause{font-size:13px;border-left:3px solid var(--accent);padding:4px 10px;background:var(--subtle);border-radius:0 6px 6px 0;overflow-wrap:anywhere}
.location,.code-location{font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--accent);margin:6px 0 0;overflow-wrap:anywhere}
.snippet,.context{margin:8px 0 0;border:1px solid var(--border);border-radius:6px;background:var(--subtle)}
.snippet>summary,.context>summary{cursor:pointer;padding:6px 10px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--muted);overflow-wrap:anywhere}
.snippet>pre,.context>pre{margin:0;border:0;border-top:1px solid var(--border);border-radius:0 0 6px 6px}
footer{margin-top:32px;padding-top:14px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)}
@media print{:root{--bg:#fff;--surface:#fff;--subtle:#f8fafc;--border:#cbd5e1;--text:#0f172a;--muted:#475569;--accent:#14532d;--accent-soft:#f0fdf4;--danger:#991b1b;--danger-bg:#fef2f2;--code-bg:#f8fafc;--code-text:#0f172a;--evidence:#0f172a}main{max-width:none;padding:0}.finding,tr,.card{break-inside:avoid}}`;

function limitGroups(items, top) {
  if (top === undefined) return {groups: items, hidden: 0};
  if (!Number.isSafeInteger(top) || top < 1) throw new RangeError('top must be a positive integer');
  const ranked = [...items].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  return {groups: ranked.slice(0, top), hidden: Math.max(0, ranked.length - top)};
}

const hiddenNotice = (hidden, pt) => pt
  ? `+${hidden} ${hidden === 1 ? 'grupo oculto' : 'grupos ocultos'}`
  : `+${hidden} more ${hidden === 1 ? 'group' : 'groups'} hidden`;

function createEscaper(redact) {
  const clean = value => {
    const raw = value == null ? '' : String(value);
    return (typeof redact === 'function' ? redact(raw) : raw).toWellFormed();
  };
  return {
    text: value => clean(value).replace(INLINE_UNSAFE, ' ').replace(/[&<>"'`]/g, c => ESCAPE_MAP[c]),
    block: value => clean(value).replace(/\r\n?/g, '\n').replace(MULTILINE_UNSAFE, ' ').replace(/[&<>"'`]/g, c => ESCAPE_MAP[c]),
  };
}

/** Render a self-contained, offline HTML5 triage report with strict CSP and escaped output. */
export function renderHtmlReport(report, {redact, top} = {}) {
  const pt = report?.lang === 'pt-BR';
  const t = (en, br) => pt ? br : en;
  const esc = createEscaper(redact);
  const summary = report?.summary ?? {};
  const findingsList = Array.isArray(report?.findings) ? report.findings : [];
  const findingsMap = new Map(findingsList.map(finding => [finding.signature, finding]));
  const errorGroups = Array.isArray(report?.errorGroups) ? report.errorGroups : null;
  const groupCount = errorGroups ? errorGroups.length : (summary.groups ?? findingsList.length);
  const titleText = `CIFuse — ${t('failure report', 'relatório de falhas')}`;
  const statusLabels = {
    new: t('New', 'Novo'),
    existing: t('Existing', 'Existente'),
  };
  const outcomeLabel = outcome => pt ? (outcome === 'passed' ? 'passou' : 'falhou') : String(outcome ?? '');
  const locText = loc => `${esc.text(loc?.file)}:${esc.text(loc?.line)}`;

  const badge = (kind, label) => `<span class="badge badge-${kind}">${esc.text(label)}</span>`;

  const renderFindingCard = (finding, locations, count, sourcePath) => {
    const parts = ['<article class="finding">'];
    const meta = [`<span class="diagnostic-count">×${esc.text(count)}</span>`];
    if (finding.status === 'new' || finding.status === 'existing') {
      meta.push(badge(finding.status, statusLabels[finding.status]));
    }
    if (typeof finding.signature === 'string' && SHA256_SIGNATURE.test(finding.signature)) {
      meta.push(`<code class="signature">${esc.text(finding.signature)}</code>`);
    }
    parts.push(`<div class="finding-meta">${meta.join('')}</div>`);

    const evidenceText = finding.evidence ?? finding.title ?? '';
    if (finding.title && finding.evidence && finding.evidence !== finding.title) {
      parts.push(`<p class="finding-title">${esc.text(finding.title)}</p>`);
    }
    if (evidenceText) {
      parts.push(`<pre class="evidence"><code>${esc.block(evidenceText)}</code></pre>`);
    }
    if (finding.hint) {
      parts.push(`<p class="hint">${esc.text(finding.hint)}</p>`);
    }
    if (finding.diagnosis?.rootCause?.explanation) {
      parts.push(`<p class="likely-cause"><strong>${esc.text(t('Likely cause', 'Causa provável'))}</strong> · ${esc.text(finding.diagnosis.rootCause.explanation)}</p>`);
    }
    for (const diagnostic of finding.codeDiagnostics || []) {
      if (sourcePath && sourcePath !== diagnostic.path) continue;
      const candidates = Array.isArray(diagnostic.candidates) && diagnostic.candidates.length
        ? diagnostic.candidates.join(', ')
        : t('unresolved in supplied files', 'não resolvido nos arquivos fornecidos');
      parts.push(`<p class="diagnostic">${esc.text(`${diagnostic.path}:${diagnostic.line}: ${diagnostic.specifier} → ${candidates}`)}</p>`);
    }
    for (const check of finding.diagnosis?.checks?.slice(1) || []) {
      parts.push(`<p class="check">${esc.text(check)}</p>`);
    }
    for (const location of finding.codeLocations || []) {
      if (sourcePath && sourcePath !== location.path) continue;
      const verified = location.verified
        ? t('verified', 'verificado')
        : t('file not supplied or invalid line', 'arquivo não fornecido ou linha inválida');
      const col = location.column ? `:${location.column}` : '';
      const heading = `${t('Code', 'Código')}: ${location.path}:${location.line}${col} · ${verified}`;
      if (Array.isArray(location.snippet) && location.snippet.length) {
        const snippet = location.snippet.map(line => `${line.line}: ${line.text}`).join('\n');
        parts.push(`<details class="snippet"><summary>${esc.text(heading)}</summary><pre><code>${esc.block(snippet)}</code></pre></details>`);
      } else {
        parts.push(`<p class="code-location">${esc.text(heading)}</p>`);
      }
    }
    for (const location of locations) {
      if (!location) continue;
      const label = locText(location);
      if (Array.isArray(location.context) && location.context.length) {
        parts.push(`<details class="context"><summary>${label} · ${esc.text(t('Show context', 'Mostrar contexto'))}</summary><pre><code>${esc.block(location.context.join('\n'))}</code></pre></details>`);
      } else {
        parts.push(`<p class="location">${label}</p>`);
      }
    }
    parts.push('</article>');
    return parts.join('\n');
  };

  const sections = [];

  // Header and summary counts
  const stats = [
    [t('Groups', 'Grupos'), groupCount],
    [t('Signatures', 'Assinaturas'), summary.groups ?? findingsList.length],
    [t('Signals', 'Sinais'), summary.signals ?? 0],
    [t('Lines', 'Linhas'), summary.lines ?? 0],
    ...(summary.files != null ? [[t('Files', 'Arquivos'), summary.files]] : []),
  ];
  sections.push(
    `<header>`,
    `<p class="eyebrow">${esc.text(t('CIFuse · Offline triage report', 'CIFuse · Relatório offline de investigação'))}</p>`,
    `<h1>${esc.text(titleText)}</h1>`,
    `<dl class="stats">${stats.map(([label, value]) => `<div class="stat"><dt>${esc.text(label)}</dt><dd>${esc.text(value)}</dd></div>`).join('')}</dl>`,
    `<p class="notice">${esc.text(t('No signals does not prove a successful build.', 'A ausência de sinais não comprova sucesso.'))}</p>`,
    `</header>`
  );

  // Baseline signature comparison
  const {new: added, resolved, unchanged} = summary;
  if (unchanged != null) {
    const hasResolved = resolved != null;
    const cols = hasResolved
      ? [[t('New', 'Novas'), added], [t('Resolved', 'Resolvidas'), resolved], [t('Unchanged', 'Inalteradas'), unchanged]]
      : [[t('New', 'Novas'), added], [t('Unchanged', 'Inalteradas'), unchanged]];
    sections.push(
      `<section class="card">`,
      `<h2>${esc.text(t('Signature comparison', 'Comparação de assinaturas'))}</h2>`,
      `<table><thead><tr>${cols.map(([label]) => `<th scope="col" class="num">${esc.text(label)}</th>`).join('')}</tr></thead>`,
      `<tbody><tr>${cols.map(([, val]) => `<td class="num">${esc.text(val)}</td>`).join('')}</tr></tbody></table>`,
      `<p class="notice">${esc.text(t('Counts are distinct failure signatures. Resolved means absent from the current log, not verified.', 'Os números são assinaturas de falha distintas. Resolvidas significa ausentes do log atual, sem verificação.'))}</p>`,
      `</section>`
    );
  }

  // Observed test outcomes
  if (report?.testObservations?.length || report?.testObservationsTruncated) {
    sections.push(`<section class="card">`, `<h2>${esc.text(t('Observed test outcomes', 'Resultados de testes observados'))}</h2>`);
    if (report.testObservations?.length) {
      const total = report.testObservations.length;
      const summaryLabel = `${total} ${pt ? (total === 1 ? 'teste' : 'testes') : (total === 1 ? 'test' : 'tests')}`;
      const items = [];
      for (const obs of report.testObservations) {
        for (const outcome of ['passed', 'failed']) {
          if (obs[outcome]) {
            items.push(`<li>${badge(outcome, outcomeLabel(outcome))} <code>${esc.text(obs.name)}</code> · <span class="notice">${locText(obs[outcome])}</span></li>`);
          }
        }
      }
      sections.push(
        `<details open><summary>${esc.text(summaryLabel)}</summary><ul class="test-list">${items.join('')}</ul></details>`,
        `<p class="notice">${esc.text(t('Reruns and investigation are needed to establish flakiness.', 'Novas execuções e investigação são necessárias para estabelecer instabilidade.'))}</p>`
      );
    }
    if (report.testObservationsTruncated) {
      sections.push(`<p class="notice">${esc.text(t('The observation limit was reached. This report does not compare test outcomes across runs.', 'O limite de observações foi atingido. Este relatório não compara resultados de testes entre execuções.'))}</p>`);
    }
    sections.push(`</section>`);
  }

  // Changed observations across runs
  if (report?.testChanges?.length) {
    const items = report.testChanges.map(change =>
      `<li><code>${esc.text(change.name)}</code> · ${esc.text(outcomeLabel(change.previous))} (${locText(change.previousLocation)}) → ${esc.text(outcomeLabel(change.current))} (${locText(change.currentLocation)})</li>`
    );
    sections.push(
      `<section class="card">`,
      `<h2>${esc.text(t('Changed observations across runs', 'Observações alteradas entre execuções'))}</h2>`,
      `<ul class="test-list">${items.join('')}</ul>`,
      `</section>`
    );
  }

  // Project context and investigation note
  const ctx = report?.context;
  const hasContextDetails = Boolean(ctx && (ctx.sourceFiles > 0 || ctx.packageManager || ctx.node || ctx.workflows?.length));
  if (hasContextDetails || report?.investigation?.confidence === 'strong-pattern') {
    sections.push(`<section class="card">`, `<h2>${esc.text(t('Project context', 'Contexto do projeto'))}</h2>`);
    if (hasContextDetails) {
      const rows = [
        ...(ctx.packageManager ? [[t('Package manager', 'Gerenciador de pacotes'), ctx.packageManager]] : []),
        ...(ctx.node ? [[t('Node.js engine', 'Versão do Node.js'), ctx.node]] : []),
        ...(ctx.sourceFiles > 0 ? [[t('Source files inspected', 'Arquivos de código inspecionados'), ctx.sourceFiles]] : []),
        ...(ctx.workflows?.length ? [[t('Workflows', 'Workflows'), ctx.workflows.join(', ')]] : []),
      ];
      if (rows.length) {
        sections.push(`<dl class="meta-list">${rows.map(([k, v]) => `<dt>${esc.text(k)}</dt><dd>${esc.text(v)}</dd>`).join('')}</dl>`);
      }
    }
    if (report?.investigation?.explanation) {
      sections.push(`<p class="notice">${esc.text(report.investigation.explanation)}</p>`);
    }
    sections.push(`</section>`);
  }

  if (report?.validation) {
    sections.push(
      `<section class="card">`,
      `<h2>${esc.text(t('Validation', 'Validação'))}</h2>`,
      `<pre><code>${esc.block(JSON.stringify(report.validation, null, 2))}</code></pre>`,
      `</section>`
    );
  }

  if (report?.repair) {
    sections.push(
      `<section class="card">`,
      `<h2>${esc.text(t('Repair', 'Correção'))}</h2>`,
      `<pre><code>${esc.block(JSON.stringify(report.repair, null, 2))}</code></pre>`,
      `</section>`
    );
  }

  // Failure groups (or flat findings fallback)
  sections.push(`<section>`, `<h2>${esc.text(t('Failure groups', 'Grupos de falhas'))}</h2>`);
  if (!errorGroups) {
    const {groups, hidden} = limitGroups(findingsList, top);
    if (!groups.length) {
      sections.push(`<p class="notice">${esc.text(t('No known failure patterns found. Inspect the original log for unsupported errors.', 'Nenhum padrão conhecido encontrado. Inspecione o log original para erros não suportados.'))}</p>`);
    } else {
      for (const finding of groups) {
        sections.push(
          `<details class="error-group" open>`,
          `<summary><span class="group-title">${esc.text(finding.title)}</span><span class="group-count">×${esc.text(finding.count)}</span></summary>`,
          renderFindingCard(finding, finding.locations || [], finding.count),
          `</details>`
        );
      }
    }
    if (hidden) sections.push(`<p class="notice">${esc.text(hiddenNotice(hidden, pt))}</p>`);
  } else {
    const {groups, hidden} = limitGroups(errorGroups, top);
    if (!groups.length) {
      sections.push(`<p class="notice">${esc.text(t('No known failure patterns found. Inspect the original log for unsupported errors.', 'Nenhum padrão conhecido encontrado. Inspecione o log original para erros não suportados.'))}</p>`);
    } else {
      for (const group of groups) {
        const groupTitle = group.code ? `${group.code} · ${group.title}` : group.title;
        const groupBadges = [];
        if (unchanged != null) {
          const statuses = new Set((group.files || []).flatMap(file =>
            (file.findings || []).map(entry => findingsMap.get(entry.signature)?.status)
          ));
          for (const status of ['new', 'existing']) {
            if (statuses.has(status)) groupBadges.push(badge(status, statusLabels[status]));
          }
        }
        sections.push(
          `<details class="error-group" open>`,
          `<summary><span class="group-title">${esc.text(groupTitle)}</span>${groupBadges.join('')}<span class="group-count">×${esc.text(group.count)}</span></summary>`
        );
        for (const file of group.files || []) {
          const fileLabel = file.kind === 'source' ? t('Source file', 'Arquivo') : 'Log';
          sections.push(
            `<details class="file-group" open>`,
            `<summary><span class="file-title">${esc.text(`${fileLabel}: ${file.path}`)}</span><span class="group-count">×${esc.text(file.count)}</span></summary>`
          );
          for (const entry of file.findings || []) {
            const finding = findingsMap.get(entry.signature);
            if (!finding) continue;
            const retained = (entry.locationIndexes || []).map(index => finding.locations?.[index]).filter(Boolean);
            const locations = retained.length ? retained : (entry.firstLocation ? [entry.firstLocation] : []);
            sections.push(renderFindingCard(finding, locations, entry.count, file.kind === 'source' ? file.path : undefined));
          }
          sections.push(`</details>`);
        }
        sections.push(`</details>`);
      }
    }
    if (hidden) sections.push(`<p class="notice">${esc.text(hiddenNotice(hidden, pt))}</p>`);
  }
  sections.push(`</section>`);

  sections.push(
    `<footer>${esc.text(t(
      'Generated offline by CIFuse. Common credentials are redacted on a best-effort basis; review before sharing.',
      'Gerado offline pelo CIFuse. Credenciais comuns são ocultadas parcialmente; revise antes de compartilhar.'
    ))}</footer>`
  );

  return [
    '<!doctype html>',
    `<html lang="${pt ? 'pt-BR' : 'en'}">`,
    '<head>',
    '<meta charset="UTF-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${esc.text(titleText)}</title>`,
    `<style>${STYLES}</style>`,
    '</head>',
    '<body>',
    '<main>',
    ...sections,
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
