const annotation = /^##\[error\]\s*/;
const extension = String.raw`\.(?:c|cc|cpp|cxx|cu|m|mm|h|hh|hpp|hxx|inl|ipp|tpp)`;
const source = String.raw`(?:[A-Za-z]:)?[^\s:]+${extension}`;
// Only allow spaces after an explicit path prefix, not arbitrary prose before a file name.
const rootedSource = String.raw`(?:[A-Za-z]:|\.)?[\\/][^\s:\\/][^:\r\n]*${extension}`;
const compilerError = new RegExp(String.raw`^(${source}|${rootedSource}):(\d+)(?::(\d+))?: (?:fatal )?error: (\S.*)$`, 'i');
// The program name can have a folder and a target prefix, such as /usr/bin/x86_64-linux-gnu-ld.
const linker = /^(?:(?:[A-Za-z]:)?[^\s:]*[\\/])?(?:[\w.]+-)*(?:ld|ld64|lld|lld-link|gold)(?:\.\w+)*: /;
// The place is an object, a source file, or both: "cart.o:cart.cpp:(.text+0x5): ".
const place = /^((?:[A-Za-z]:[\\/])?[^\s:]+(?::[^\s:]+){0,2}): ?(?:in function .+: ?|error: )?(?=undefined reference to |multiple definition of )/;
const symbol = /^(?:undefined reference to |multiple definition of )[`'‘"]?[^\s;]/;
const linkFailure = /^(?:cannot find |library not found for |library '[^']+' not found|error: \S)/;
const symbolHeader = /^Undefined symbols for architecture \S+:$/;
const missingSymbol = /^"(.+)", referenced from:$/;
const sourceName = new RegExp(`^${source}$`, 'i');

const normalize = path => path.replaceAll('\\', '/').replace(/^\.\//, '');

// Call the returned function for every cleaned line of one log, in order. The detail leaves out the
// position, so one missing header or symbol is one finding across all files that need it.
export function cppReader() {
  let appleSymbols = false;
  return cleanLine => {
    const line = cleanLine.replace(annotation, '');
    const compiler = compilerError.exec(line);
    if (compiler) {
      const path = normalize(compiler[1]);
      const position = [path, compiler[2], compiler[3]].filter(Boolean).join(':');
      return {path, detail: compiler[4], evidence: `${position} ${compiler[4]}`};
    }

    if (symbolHeader.test(line)) {
      appleSymbols = true;
      return;
    }
    const missing = appleSymbols && missingSymbol.exec(line);
    if (missing) return {detail: `undefined symbol: ${missing[1]}`, evidence: line};

    const program = linker.exec(line)?.[0];
    if (program) appleSymbols = false;
    const message = line.slice(program?.length ?? 0);
    const at = place.exec(message);
    const text = message.slice(at?.[0].length ?? 0);
    if ((program || at) && symbol.test(text)) {
      // GNU ld names the first definition after the symbol, which differs for every object.
      const detail = text.replace(/;.*$/, '');
      const path = at?.[1].split(/:(?![\\/])/).find(part => sourceName.test(part));
      return {path: path && normalize(path), detail, evidence: line};
    }
    if (program && linkFailure.test(message)) return {detail: message.replace(/^error: /, ''), evidence: line};
  };
}
