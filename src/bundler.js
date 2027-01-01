const annotation = /^##\[error\]\s*/;
// esbuild prints "X" instead of "✘" on Windows.
const esbuildHeading = /^[✘X] \[ERROR\] (\S.*)$/;
const esbuildPlace = /^(\S.*?):(\d+):(\d+):$/;
// The error that esbuild throws lists every message again on one line each.
const esbuildListed = /^(?:(\S.*?):(\d+):(\d+): ERROR|error): (\S.*)$/;
const esbuildPlugin = /^\[plugin: [^\]]+\] | \[plugin [^\]]+\]$/;
// The request can follow the file: "./src/a.css (./node_modules/css-loader/dist/cjs.js!./src/a.css) 5:36-74".
const webpackHeader = /^ERROR(?:\[\w+\])? in (\S.*?)(?: \(\S+\))?(?: (\d+):(\d+)(?:-\d+(?::\d+)?)?)?$/;
const webpackMessage = /^(?:Module not found: |Module parse failed: |export '.+' \(imported as '.+'\) was not found in )/;
const webpackOrigin = /^@ (\S.*?) (\d+):(\d+)/;
const loaderFailure = /^Module build failed(?: \(from [^)]*\))?:\s*/;
const repeatedFailure = /^Module\w+Error: /;
const viteImport = /^(?:Error: )?\[vite\]: Roll(?:up|down) failed to resolve import "[^"]+" from "([^"]+)"/;
const viteFile = /^file: (\S.*?)(?::(\d+):(\d+))?(?: \(.*\))?$/;
const rollupImport = /^(?:RollupError: )?Could not resolve "[^"]+" from "([^"]+)"$/;
// Closing lines of a build. The first two start the report of a new failure.
const failureStart = /^(?:[✗x] Build failed in \d|Error: Build failed with \d+ errors?:$)/;
const failureList = /^(?:Build|\[[\w:-]+\] Transform) failed with \d+ errors?:$/;
// Rolldown, the bundler of Vite 8, draws warnings the same way. Only the errors follow its failure list.
const rolldownError = /^\[[\w:-]+\] (\S.*)$/;
const rolldownPlace = /^╭─\[ (\S.*?):(\d+):(\d+) \]$/;
const rolldownPlugin = /^\[plugin [^\]]+\] (\S.*?\.\w+)(?::(\d+):(\d+))?$/;
const rolldownEnd = /^(?:errors: \[|vite v\d)/;
const unresolved = /(?:Can't resolve|Could not resolve|[Ff]ailed to resolve(?: import)?) (?:"([^"]+)"|'([^']+)'|(\S+)(?= from ))/;

const normalize = path => path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\?.*$/, '');

// webpack names loaders and the module type before the file: "css ./node_modules/a!./src/a.css".
// An entry point such as "main" is not a file.
function webpackFile(name) {
  const path = /(?:^|\s)((?:\.{1,2}|[A-Za-z]:)?[\\/].+)$/.exec(name.slice(name.lastIndexOf('!') + 1))?.[1];
  return path && normalize(path);
}

// Plugins put their name, the file and the position around the message. The finding has the place already.
function withoutPlace(message, path) {
  const name = path?.slice(path.lastIndexOf('/') + 1);
  for (let at; name && (at = message.indexOf(name)) >= 0;) {
    const rest = message.slice(at + name.length);
    const place = /^(?: \(\d+:\d+\):|:\d+:\d+:?|:) /.exec(rest);
    if (!place) break;
    message = rest.slice(place[0].length);
  }
  return message.replace(/^(?:\[[^\]]+\] )+/, '').replace(/ \(\d+:\d+\)$/, '');
}

// Reads the failures of Vite, webpack and esbuild builds from one log. The signature leaves out the
// position, so an error that only moved stays the same finding.
export function bundlerReader(all, {clean, stream, classify, signatureFor, rules}) {
  const results = new Map();
  const moduleRule = rules.find(rule => rule.id === 'missing-module');
  const bundlerRule = rules.find(rule => rule.id === 'bundler-error');
  const lineAt = i => clean(all[i]).replace(annotation, '');
  let currentStream, rolldown, listed, printed, webpackFindings, wrappers;

  // The next lines with text in the same stream.
  const following = (i, limit) => {
    const found = [];
    for (let j = i + 1; j < Math.min(i + 25, all.length) && found.length < limit && stream(all[j]) === currentStream; j++) {
      const text = lineAt(j);
      if (text) found.push({index: j, text});
    }
    return found;
  };

  const repeat = (finding, indexes) => { for (const i of indexes) results.set(i, {duplicateOf: finding}); };

  const ssrRule = rules.find(rule => rule.id === 'ssr-build-error');
  const ssr = (index, evidence) => {
    const finding = {rule: ssrRule, code: null, evidence, signature: signatureFor(ssrRule.id, evidence)};
    results.set(index, finding);
    return finding;
  };

  const record = (index, message, [file, line, column] = []) => {
    const path = file && normalize(file);
    const target = unresolved.exec(message);
    const name = target && (target[1] ?? target[2] ?? target[3]);
    const rule = name || message.startsWith('Module not found: ') ? moduleRule : bundlerRule;
    const detail = name ? `Could not resolve '${name}'` : withoutPlace(message, path);
    const place = [path, line, column].filter(Boolean).join(':');
    // A missing package is one finding for all files. A syntax error and a relative import belong to one file.
    const scope = path && (!name || /^\.{1,2}(?:\/|$)/.test(name)) ? ` in ${path}` : '';
    const finding = {rule, code: null, path, detail, evidence: (place ? place + ' ' : '') + detail,
      signature: signatureFor(rule.id, detail + scope)};
    results.set(index, finding);
    // The closing lines of this build are not another failure.
    repeat(finding, wrappers);
    wrappers = [];
    return finding;
  };

  const readEsbuild = (i, text, place) => {
    const message = text.replace(esbuildPlugin, ''), key = [...place, message].filter(Boolean).join(':');
    if (listed && printed.has(key)) {
      repeat(printed.get(key), [i, ...wrappers]);
      wrappers = [];
      return;
    }
    // Other tools, such as Wrangler, print the same heading for errors without a source.
    if (place[0] || message.startsWith('Could not resolve "')) printed.set(key, record(i, message, place));
  };

  const readWebpack = (i, [, name, ...position]) => {
    const lines = following(i, 5), end = lines.findIndex(({text}) => webpackHeader.test(text));
    const [message, ...rest] = end < 0 ? lines : lines.slice(0, end);
    if (!message) return;
    const path = webpackFile(name);
    if (webpackMessage.test(message.text)) {
      // webpack 4 has the position only on the line below.
      const origin = !position[0] && webpackOrigin.exec(rest[0]?.text ?? '');
      if (origin && webpackFile(origin[1]) === path) position = origin.slice(2);
      const finding = record(message.index, message.text, [path, ...position]);
      webpackFindings.set(path, finding);
      repeat(finding, [i]);
      return;
    }
    if (!loaderFailure.test(message.text)) return;
    const used = [i];
    let text = message.text.replace(loaderFailure, '');
    // The reason can be on the next line, and PostCSS prints only the name of the error on the first one.
    while (!/\s/.test(text) && rest.length && used.length < 3) {
      used.push(rest[0].index);
      text = `${text} ${rest.shift().text}`.trim();
    }
    // mini-css-extract-plugin fails again for a style sheet that failed before.
    if (repeatedFailure.test(text) && webpackFindings.has(path)) {
      repeat(webpackFindings.get(path), [message.index, ...used]);
      return;
    }
    // A loader can fail for a reason that has its own rule, such as a missing package.
    const specific = line => !['generic-error', 'test-failure', undefined].includes(classify(line).rule?.id);
    if (!text || specific(text) || rest.slice(0, 2).some(line => specific(line.text))) return;
    if (!position[0]) position = /\((\d+):(\d+)\)/.exec(text)?.slice(1) ?? [];
    const finding = record(message.index, `Module build failed: ${withoutPlace(text, path)}`, [path, ...position]);
    webpackFindings.set(path, finding);
    repeat(finding, used);
  };

  const readVite = i => {
    const [message, ...lines] = following(i, 25);
    // The report ends at its stack trace or where another build starts.
    const end = lines.findIndex(({text}) => /^(?:at |vite v\d|error during build:$)/.test(text) || failureStart.test(text));
    const rest = end < 0 ? lines : lines.slice(0, end);
    if (!message || failureList.test(message.text) || viteImport.test(message.text)) return;
    const from = rollupImport.exec(message.text)?.[1];
    // The code frame can stand before the file.
    const file = from ? [from] : rest.map(line => viteFile.exec(line.text)).find(Boolean)?.slice(1);
    if (!file) return;
    const finding = record(message.index, message.text, file);
    // Sass prints its error once more.
    repeat(finding, rest.filter(line => line.text === `Error: ${finding.detail}`).map(line => line.index));
  };

  for (let i = 0; i < all.length; i++) {
    const prefix = stream(all[i]);
    if (prefix !== currentStream) {
      currentStream = prefix;
      rolldown = listed = false;
      printed = new Map();
      webpackFindings = new Map();
      wrappers = [];
    }
    if (results.has(i)) continue;
    const line = lineAt(i);

    // Next.js prints the route and exception separately. Routes are not source files.
    const page = /^Error occurred prerendering page "([^"]+)"(?:\. |\.?$)/.exec(line);
    if (page || /^(?:> )?Build error occurred$/.test(line)) {
      const [cause] = following(i, 1);
      if (cause && /^(?:[\w.]*Error|Error \[[\w.]+\]): \S/.test(cause.text)) {
        const finding = ssr(i, page ? page[1] + ' ' + cause.text : cause.text);
        repeat(finding, [cause.index]);
      } else if (page) ssr(i, 'Error occurred prerendering page ' + page[1]);
      continue;
    }
    if (/^(?:> )?Export encountered errors on following paths:$/.test(line)) {
      for (let j = i + 1; j < all.length && stream(all[j]) === currentStream; j++) {
        const route = lineAt(j);
        if (!/^\/\S*(?:: \/\S*)?$/.test(route)) break;
        ssr(j, route);
      }
      continue;
    }
    const nitro = /^(?:\[(?:nitro|nuxt|error|ERROR)\] )+(Error while prerendering \/.+)$/.exec(line);
    if (nitro || /^Error: [45]\d\d \/\S* \(linked from \/.+\)$/.test(line) ||
        /^(?:Error: )?Hydration failed because the (?:server rendered HTML|initial UI)\b/.test(line)) {
      ssr(i, nitro ? nitro[1] : line);
      continue;
    }

    if (failureStart.test(line)) wrappers = [];
    if (failureStart.test(line) || failureList.test(line)) {
      wrappers.push(i);
      listed = true;
      rolldown = line.startsWith('Build');
      continue;
    }
    const entry = listed && esbuildListed.exec(line);
    if (entry) { readEsbuild(i, entry[4], entry.slice(1, 4)); continue; }
    listed = false;

    const heading = esbuildHeading.exec(line), header = webpackHeader.exec(line);
    if (heading || header) {
      // These errors come before the closing lines of their own build.
      wrappers = [];
      if (header) readWebpack(i, header);
      else readEsbuild(i, heading[1], esbuildPlace.exec(following(i, 1)[0]?.text ?? '')?.slice(1) ?? []);
      continue;
    }

    const vite = viteImport.exec(line);
    if (vite) { record(i, line, [vite[1]]); continue; }
    if (line === 'error during build:') { readVite(i); continue; }
    if (rolldownEnd.test(line)) rolldown = false;
    if (!rolldown) continue;
    const next = following(i, 1)[0], message = rolldownError.exec(line);
    const plugin = rolldownPlugin.exec(line), place = rolldownPlace.exec(next?.text ?? '');
    if (plugin && next && /^\w*Error: \S/.test(next.text)) record(next.index, next.text.replace(/^\w*Error: /, ''), plugin.slice(1));
    else if (message && place) record(i, message[1], place.slice(1));
  }
  return results;
}
