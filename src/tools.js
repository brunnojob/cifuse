// Known tools in display order, matching the workbench tool filter.
export const tools = [
  ['Maven', /\.java$/i, /\bmaven\b|\.java\b|^\[ERROR\] (?:COMPILATION|Failed to)/i],
  ['Cargo', /\.rs$/i, /\berror\[E\d{4}\]|\.rs\b|\bcargo\b|^thread '.*' (?:\(\d+\) )?panicked at/i],
  ['Python', /\.pyi?$/i, /\.py\b|\b(?:mypy|pyright|pytest|pip)\b|ModuleNotFoundError|No module named|ResolutionImpossible/i],
  ['Go', /(?:\.go|(?:^|\/)go\.(?:mod|sum))$/i, /^--- FAIL: |\.go\b|\bgo(?: (?:build|test|vet|mod)|\.(?:mod|sum))\b/],
  ['Node', /\.[cm]?[jt]sx?$/i, /\bTS\d{4,5}\b|\b(?:npm|pnpm|yarn|node)\b|ERESOLVE|ERR_[A-Z]|\bYN0028\b|\.[cm]?[jt]sx?\b|Cannot find (?:module|package)|JavaScript heap/i],
];

export const toolNames = [...tools.map(([name]) => name.toLowerCase()), 'other'];
const knownTools = new Set(toolNames);
const severityRank = {info: 0, warning: 1, error: 2};
export const severityLevels = Object.keys(severityRank);

export function severityOf(finding) {
  if (finding?.severity && Object.hasOwn(severityRank, finding.severity)) return finding.severity;
  // Only explicit diagnostic markers may lower severity. A file or message
  // containing the word "note" must never remove a failure from a CI gate.
  const text = finding?.evidence ?? '';
  if (/^(?:##\[warning\]|\[warn(?:ing)?\]|warn(?:ing)?:)/i.test(text) || / SC\d{4} \(warning\):/.test(text)) return 'warning';
  if (/^(?:\[(?:info|notice)\]|(?:info|note|notice|hint):)/i.test(text) || / SC\d{4} \((?:info|style)\):/.test(text)) return 'info';
  return 'error';
}

export function toolOf(finding, file) {
  if (finding.rule === 'maven-compilation' || finding.rule === 'jvm-build') return 'Maven';
  if (finding.rule.startsWith('go-')) return 'Go';
  if (['bundler-error', 'js-test-failure', 'e2e-failure'].includes(finding.rule)) return 'Node';
  const source = file.kind === 'source' && tools.find(([, path]) => path.test(file.path));
  return source?.[0] ?? tools.find(([, , evidence]) => evidence.test(finding.evidence))?.[0] ?? 'other';
}

export function parseToolList(raw, flag) {
  const names = raw.split(',').map(part => part.trim().toLowerCase());
  if (!names.length || names.some(name => !name)) throw Error(`${flag} requires at least one tool name`);
  for (const name of names) {
    if (!knownTools.has(name)) throw Error(`Unknown tool "${name}". Expected one of: ${toolNames.join(', ')}`);
  }
  return names;
}

export function filterReport(report, {only, exclude, minSeverity} = {}, source = report) {
  const minRank = minSeverity ? severityRank[minSeverity] : undefined;
  if (!only?.size && !exclude?.size && minRank === undefined) return report;
  const keepTool = tool => (!only?.size || only.has(tool)) && !exclude?.has(tool);
  const keepSeverity = finding => minRank === undefined || severityRank[severityOf(finding)] >= minRank;
  const sourceFindings = new Map(source.findings.map(finding => [finding.signature, finding]));
  const keptCount = new Map(), keptIndexes = new Map(), errorGroups = [];
  for (let g = 0; g < report.errorGroups.length; g++) {
    const group = report.errorGroups[g], sourceGroup = source.errorGroups[g], files = [];
    for (let f = 0; f < group.files.length; f++) {
      const file = group.files[f], sourceFile = sourceGroup.files[f];
      const entries = file.findings.filter((_, e) => {
        const finding = sourceFindings.get(sourceFile.findings[e].signature);
        return keepTool(toolOf(finding, sourceFile).toLowerCase()) && keepSeverity(finding);
      });
      if (!entries.length) continue;
      for (const entry of entries) {
        keptCount.set(entry.signature, (keptCount.get(entry.signature) ?? 0) + entry.count);
        const indexes = keptIndexes.get(entry.signature) ?? new Set();
        for (const index of entry.locationIndexes) indexes.add(index);
        keptIndexes.set(entry.signature, indexes);
      }
      files.push({...file, count: entries.reduce((sum, entry) => sum + entry.count, 0), findings: entries});
    }
    if (files.length) errorGroups.push({...group, count: files.reduce((sum, file) => sum + file.count, 0), files});
  }
  const indexMaps = new Map(), findings = report.findings.flatMap(finding => {
    const count = keptCount.get(finding.signature);
    if (!count) return [];
    if (count === finding.count) return [finding];
    const indexes = [...keptIndexes.get(finding.signature)].sort((a, b) => a - b);
    indexMaps.set(finding.signature, new Map(indexes.map((oldIndex, newIndex) => [oldIndex, newIndex])));
    return [{...finding, count, locations: indexes.map(index => finding.locations[index])}];
  });
  const remappedGroups = indexMaps.size ? errorGroups.map(group => ({...group, files: group.files.map(file => ({
    ...file, findings: file.findings.map(entry => {
      const map = indexMaps.get(entry.signature);
      return map ? {...entry, locationIndexes: entry.locationIndexes.map(index => map.get(index))} : entry;
    }),
  }))})) : errorGroups;
  const hasBaseline = report.summary.unchanged != null;
  const added = hasBaseline ? findings.filter(f => f.status === 'new').length : report.summary.new;
  const summary = {
    ...report.summary, signals: findings.reduce((sum, f) => sum + f.count, 0), groups: findings.length,
    // Exported baselines drop raw log evidence, so removed signatures cannot be reliably scoped by tool.
    ...(hasBaseline ? {new: added, resolved: null, unchanged: findings.length - added} : {}),
  };
  const out = {...report, summary, findings, errorGroups: remappedGroups};
  if (out.investigation && !keptCount.has(out.investigation.primarySignature))
    out.investigation = {...out.investigation, primarySignature: null};
  return out;
}
