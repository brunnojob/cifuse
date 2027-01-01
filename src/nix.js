const annotation = /^##\[error\]\s*/;
const storeHash = /\/nix\/store\/[0-9a-z]{32}-/gi;
const builderFailed = /^(?:error:\s*)?builder for ['"]?([^'";]+)['"]? failed with exit code (\d+);?$/i;
const hashMismatch = /^(?:error:\s*)?hash mismatch in fixed-output derivation ['"]?([^'":]+)['"]?:?$/i;
const attrMissing = /^(?:error:\s*)?attribute ['"]?([^'"]+)['"]? missing$/i;
const atLocation = /^(?:at )?((?:[A-Za-z]:)?[^\s:]+\.nix):(\d+):(\d+):?$/;
const hashDetail = /^(specified|got):\s+(\S+)$/i;
const traceWrapper = /^(?:last \d+ log lines:|For full logs, run ['"]nix log\b|error: \d+ dependenc(?:y|ies) of derivation\b.* failed to build)/i;

const normalize = value => value.replaceAll('\\', '/').replace(/^\.\//, '');
const drvName = drv => {
  const clean = normalize(drv);
  const slash = clean.lastIndexOf('/');
  const base = slash >= 0 ? clean.slice(slash + 1) : clean;
  return base.replace(/^[0-9a-z]{32}-/i, '');
};
const isSourcePath = path => !/^\/?nix\/store\//i.test(path);

// Reads Nix build failures, fixed-output derivation hash mismatches, and flake/attribute errors.
export function nixReader(all, {clean, stream, signatureFor, rules}) {
  const results = new Map(), latest = new Map();
  const nixRule = rules.find(entry => entry.id === 'nix-error');
  const lineAt = i => clean(all[i]).replace(annotation, '');

  for (let i = 0; i < all.length; i++) {
    if (results.has(i)) continue;
    const line = lineAt(i), prefix = stream(all[i]);
    const builder = builderFailed.exec(line);
    const mismatch = builder ? null : hashMismatch.exec(line);
    const missing = builder || mismatch ? null : attrMissing.exec(line);

    if (!builder && !mismatch && !missing) {
      if (traceWrapper.test(line) && latest.has(prefix)) results.set(i, {duplicateOf: latest.get(prefix)});
      continue;
    }

    let path;
    let evidence = line.replace(/^error:\s*/i, '');
    const consumed = [];

    if (builder) {
      const name = drvName(builder[1]);
      evidence = `builder for ${name} failed with exit code ${builder[2]}`;
    } else if (mismatch) {
      const name = drvName(mismatch[1]);
      const parts = [];
      for (let j = i + 1; j < Math.min(i + 5, all.length) && stream(all[j]) === prefix; j++) {
        const next = lineAt(j);
        const detail = hashDetail.exec(next);
        if (!detail) break;
        parts.push(`${detail[1].toLowerCase()}: ${detail[2]}`);
        consumed.push(j);
      }
      evidence = `hash mismatch in fixed-output derivation ${name}${parts.length ? ' (' + parts.join(', ') + ')' : ''}`;
    } else if (missing) {
      const look = [i + 1, i - 1];
      for (const j of look) {
        if (j < 0 || j >= all.length || stream(all[j]) !== prefix) continue;
        const loc = atLocation.exec(lineAt(j));
        if (!loc) continue;
        const candidate = normalize(loc[1]);
        if (isSourcePath(candidate)) path = candidate;
        if (j > i) consumed.push(j);
        evidence = `${candidate}:${loc[2]}:${loc[3]} attribute '${missing[1]}' missing`;
        break;
      }
      if (!consumed.length && !path) continue;
      if (!path) evidence = `attribute '${missing[1]}' missing`;
    }

    const normalizedSig = evidence.replace(storeHash, '/nix/store/<hash>-');
    const item = {
      rule: nixRule,
      code: null,
      path,
      evidence,
      signature: signatureFor(`${nixRule.id}:${path ?? ''}`, normalizedSig),
    };
    results.set(i, item);
    latest.set(prefix, item);
    for (const j of consumed) results.set(j, {duplicateOf: item});
  }
  return results;
}
