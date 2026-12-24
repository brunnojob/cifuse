export const rules = [
  {id:'dependency-conflict', match:/ERESOLVE|unable to resolve dependency tree|ResolutionImpossible/i, title:['Dependency resolution conflict','Conflito de dependências'], hint:['Compare the requested and peer dependency ranges. Update compatible versions together and regenerate the lockfile with the project package manager.','Compare as versões exigidas pelas dependências e peers. Atualize versões compatíveis em conjunto e regenere o lockfile com o gerenciador do projeto.']},
  {id:'lockfile-drift', match:/ERR_PNPM_OUTDATED_LOCKFILE|npm ci.*(?:in sync|package-lock)|package\.json and.{0,512}lock.{0,512}not in sync|frozen.lockfile.*(?:outdated|not up.to.date)/i, title:['Manifest and lockfile disagree','Manifesto e lockfile divergentes'], hint:['Regenerate the lockfile locally using the same package manager version as CI, review the diff, and commit it with the manifest.','Regenere o lockfile localmente com a mesma versão do gerenciador usada no CI, revise o diff e faça o commit com o manifesto.']},
  {id:'missing-module', match:/Cannot find module|Cannot find package|Module not found:|ERR_MODULE_NOT_FOUND|^(?:[a-z_]\w*\.)*ModuleNotFoundError:|^(?:(?:[a-z_]\w*\.)*\w*Error:\s*)?No module named\b/i, title:['Module could not be resolved','Módulo não encontrado'], hint:['Check the module name, declared dependencies, workspace install step and case-sensitive paths. Confirm the import exists on a clean checkout.','Verifique o nome, dependências declaradas, instalação do workspace e maiúsculas nos caminhos. Confirme o import em um checkout limpo.']},
  {id:'type-error', match:/(?:error )?TS\d{4,5}:|\b(?:mypy|pyright)\b.*error:|error\[E\d{4}\]/i, title:['Static type or compiler diagnostic','Erro de tipos ou compilação'], hint:['Inspect the diagnostic at the reported source location. Reproduce with the same compiler version and configuration before changing types.','Inspecione o diagnóstico na localização indicada. Reproduza com a mesma versão e configuração do compilador antes de alterar tipos.']},
  {
    id:'maven-compilation',
    match:/^\[ERROR\]\s+(?:(?:Failed to compile sources\.\s+)?Compilation (?:error|failure)(?:\s*:|$)|Failed to execute goal org\.apache\.maven\.plugins:maven-compiler-plugin:[^:\s]+:(?:compile|testCompile)(?=\s|:)[^:]*:\s*Compilation failure\b)/i,
    title:['Maven compilation failure','Falha de compilação Maven'],
    hint:[
      'Inspect the compiler messages for the failing file, missing dependencies, or incompatible Java or plugin settings. Reproduce with the same Maven and JDK versions using the compile or test-compile phase that failed.',
      'Examine as mensagens do compilador para identificar o arquivo afetado, dependências ausentes ou configurações incompatíveis do Java ou do plugin. Reproduza com as mesmas versões do Maven e do JDK usando a fase compile ou test-compile que falhou.'
    ]
  },
  {id:'test-failure', match:/AssertionError\b|\bFAIL(?:ED)?\s+\S|Expected:.*Received:|\bassert .*==/i, title:['Test assertion failed','Asserção de teste falhou'], hint:['Run the named test in isolation, then with the full suite. Compare expected and actual values; a failed assertion alone does not prove flakiness.','Execute o teste isoladamente e depois com a suíte completa. Compare valores esperados e reais; uma falha isolada não comprova instabilidade.']},
  {id:'permission-denied', match:/EACCES|Permission denied|Resource not accessible by integration/i, title:['Access was denied','Acesso negado'], hint:['Check the file ownership or the token permission required by this operation. Grant only the scope the operation needs.','Verifique o proprietário do arquivo ou a permissão necessária para a operação. Conceda apenas o escopo necessário.']},
  {id:'network-failure', match:/ECONNREFUSED|ECONNRESET|\bENOTFOUND\b|EAI_AGAIN|ETIMEDOUT|Could not resolve host/i, title:['Network or name resolution failure','Falha de rede ou DNS'], hint:['Check service readiness, hostnames and runner connectivity. Retry only after checking whether the operation is safe to repeat.','Verifique disponibilidade do serviço, nomes de host e conectividade do runner. Repita somente se a operação puder ser repetida com segurança.']},
  {id:'disk-full', match:/ENOSPC|No space left on device/i, title:['Runner storage exhausted','Armazenamento do runner esgotado'], hint:['Inspect disk usage and retained artifacts or caches. Remove only disposable data or increase runner storage.','Inspecione o uso do disco, artefatos e caches. Remova apenas dados descartáveis ou amplie o armazenamento.']},
  {id:'memory-limit', match:/JavaScript heap out of memory|OutOfMemoryError|oom-kill|Killed process .*out of memory/i, title:['Memory limit reached','Limite de memória atingido'], hint:['Inspect peak memory, worker concurrency and runner limits. Reduce parallelism or profile allocations before increasing the memory ceiling.','Inspecione pico de memória, concorrência e limites do runner. Reduza paralelismo ou investigue alocações antes de ampliar o limite.']},
  {id:'command-missing', match:/command not found|is not recognized as an internal or external command/i, title:['Required command is unavailable','Comando necessário indisponível'], hint:['Install or set up the required tool explicitly and verify its version and PATH in this job.','Instale ou configure a ferramenta explicitamente e verifique sua versão e o PATH neste job.']},
  {id:'timeout', match:/TimeoutError|timed out after|exceeded.*timeout|operation timed out/i, title:['Operation timed out','Tempo limite excedido'], hint:['Inspect the operation and its readiness dependencies. Measure duration before raising the timeout; this may be a slow or unavailable service.','Inspecione a operação e seus serviços dependentes. Meça a duração antes de aumentar o timeout; o serviço pode estar lento ou indisponível.']},
  {id:'generic-error', match:/(?:^|\s)(?:error|fatal):|##\[error\]|Process completed with exit code [1-9]/i, title:['Unclassified failure signal','Sinal de falha não classificado'], hint:['Inspect the surrounding log. This fallback preserves evidence but cannot identify the underlying cause.','Inspecione o contexto do log. Esta regra preserva a evidência, mas não identifica a causa.']}
];

const codes = {
  'dependency-conflict': /\b(ERESOLVE)\b/i,
  'lockfile-drift': /\b(ERR_PNPM_OUTDATED_LOCKFILE)\b/i,
  'missing-module': /\b((?:ERR_)?MODULE_NOT_FOUND)\b/i,
  'type-error': /\b(TS\d{4,5}):/i,
  'permission-denied': /\b(EACCES)\b/i,
  'network-failure': /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT)\b/i,
  'disk-full': /\b(ENOSPC)\b/i
};

export function errorCode(rule, line) {
  const compiler = /\berror\s+(TS\d{4,5}):|\berror\[(E\d{4})\]/i.exec(line);
  const npm = /^(?:##\[error\]\s*)?npm\s+(?:ERR!|error)\s+code\s+([A-Z][A-Z0-9_]+)$/i.exec(line);
  const code = compiler?.[1] ?? compiler?.[2] ?? npm?.[1] ?? codes[rule]?.exec(line)?.[1];
  if (code) return code.toUpperCase();
  return rule === 'type-error' ? /\b(?:mypy|pyright)\b.*error:.*\[([a-z][\w-]*)\]\s*$/i.exec(line)?.[1] ?? null : null;
}
