export function sourceLocations(text, {relativeOnly = true, diagnosticOnly = false} = {}) {
  const found = [];
  for (const match of text.matchAll(/(?:File "([^"\n]+)", line (\d+)|(?<![\w@.\/\\-])((?:[A-Za-z]:[\\/])?[\w@.\/\\-]+\.[A-Za-z][\w]*)(?::(\d+)(?::(\d+))?|\((\d+)(?:,(\d+))?\)))/g)) {
    const path = (match[1] || match[3]).replaceAll('\\', '/').replace(/^\.\//, '');
    if (relativeOnly && (path.startsWith('/') || /(?:^|\/)\.{1,2}(?:\/|$)/.test(path) || /^[A-Za-z]:/.test(path))) continue;
    if (diagnosticOnly && !match[1]) {
      const prefix = text.slice(0, match.index).trimStart();
      if (!/^(?:##\[error\]\s*)?(?:(?:error|fatal):\s*)?$/i.test(prefix) && !/\bimported from\s+$/i.test(prefix)) continue;
    }
    found.push({path, line: Number(match[2] || match[4] || match[6]), column: Number(match[5] || match[7]) || null});
  }
  return found;
}
