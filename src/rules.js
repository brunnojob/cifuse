export const rules = [
  {id:'dependency-conflict', match:/ERESOLVE|unable to resolve dependency tree|ResolutionImpossible|^(?:##\[error\]\s*)?ERR_PNPM_PEER_DEP_ISSUES(?:\s|:|$)/i, title:['Dependency resolution conflict','Conflito de dependências'], hint:['Compare the requested and peer dependency ranges. Update compatible versions together and regenerate the lockfile with the project package manager.','Compare as versões exigidas pelas dependências e peers. Atualize versões compatíveis em conjunto e regenere o lockfile com o gerenciador do projeto.']},
  {id:'lockfile-drift', match:/ERR_PNPM_OUTDATED_LOCKFILE|^(?:##\[error\]\s*)?ERR_PNPM_NO_LOCKFILE(?:\s|:|$)|^(?:##\[error\]\s*)?(?:➤\s*)?YN0028:\s*(?:│\s*)?\S|^(?:##\[error\]\s*)?(?:error\s+)?Your lockfile needs to be updated,\s*but yarn was run with\s+[`'"]?--frozen-lockfile[`'"]?|npm ci.*(?:in sync|package-lock)|package\.json and.{0,512}lock.{0,512}not in sync|frozen.lockfile.*(?:outdated|not up.to.date)/i, title:['Manifest and lockfile disagree','Manifesto e lockfile divergentes'], hint:['Regenerate the lockfile locally using the same package manager version as CI, review the diff, and commit it with the manifest.','Regenere o lockfile localmente com a mesma versão do gerenciador usada no CI, revise o diff e faça o commit com o manifesto.']},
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
  {
    id:'jvm-build',
    match:/^(?:>\s*)?Could not resolve (?:all )?(?:dependencies|files|artifacts)\b|\bCould not resolve dependencies for project\b|\bUnsupportedClassVersionError\b|^BUILD FAILED in \d|^FAILURE: Build failed with an exception\.?\s*$/i,
    title:['Maven / Gradle build failure','Falha de build Maven / Gradle'],
    hint:[
      'Inspect the first JVM failure: for dependency resolution check the repository, coordinates and versions; for UnsupportedClassVersionError compare the JDK that compiled the classes with the runtime JDK. Reproduce locally with the same Maven or Gradle and JDK versions.',
      'Inspecione a primeira falha da JVM: em erros de dependência verifique o repositório, as coordenadas e as versões; em UnsupportedClassVersionError compare o JDK que compilou as classes com o JDK de execução. Reproduza localmente com as mesmas versões de Maven ou Gradle e JDK.'
    ]
  },
  {
    id:'kotlin-compilation',
    match:/(?!)/,
    title:['Gradle / Kotlin compilation failure','Falha de compilação Gradle / Kotlin'],
    hint:[
      'Inspect the Kotlin compiler errors (file, line, column) and the failing compileKotlin task. Reproduce locally with the same Gradle task and Kotlin/JDK versions.',
      'Inspecione os erros do compilador Kotlin (arquivo, linha, coluna) e a tarefa compileKotlin que falhou. Reproduza localmente com a mesma tarefa Gradle e versões do Kotlin/JDK.'
    ]
  },
  // Never matches a line by itself: cpp.js reads the compiler and linker formats.
  {
    id:'cpp-compilation',
    match:/(?!)/,
    title:['C / C++ compilation failure','Falha de compilação C / C++'],
    hint:[
      'Fix the first compiler error of each listed file. For a missing header, check the include paths and development packages. For a linker error, check that the library or object that defines the symbol is linked.',
      'Corrija o primeiro erro do compilador em cada arquivo listado. Se faltar um header, verifique os caminhos de include e os pacotes de desenvolvimento. Em um erro do linker, verifique se a biblioteca ou o objeto que define o símbolo está sendo vinculado.'
    ]
  },
  // Never matches a line by itself: dotnet.js reads the compiler format and skips the repeated summary.
  {
    id:'dotnet-compilation',
    match:/(?!)/,
    title:['.NET compilation failure','Falha de compilação .NET'],
    hint:[
      'Fix the first compiler error of each listed file, since later ones can follow from it. For a missing type or namespace, check the using directives, package references and target framework. Reproduce with the same .NET SDK version.',
      'Corrija o primeiro erro do compilador em cada arquivo listado, pois os seguintes podem ser consequência dele. Se faltar um tipo ou namespace, verifique as diretivas using, as referências de pacotes e o framework de destino. Reproduza com a mesma versão do SDK do .NET.'
    ]
  },
  // Never matches a line by itself: bundler.js reads the reports of Vite, webpack and esbuild.
  {
    id:'bundler-error',
    match:/(?!)/,
    title:['Frontend bundle failure','Falha no bundle de frontend'],
    hint:[
      'Open the reported file and fix the syntax or the export at that position. If the code is valid, check that the bundler has the loader or plugin for this file type. Reproduce with the same build command and bundler version.',
      'Abra o arquivo indicado e corrija a sintaxe ou o export nessa posição. Se o código for válido, verifique se o bundler tem o loader ou plugin para esse tipo de arquivo. Reproduza com o mesmo comando de build e a mesma versão do bundler.'
    ]
  },
  {id:'phpunit-failure', match:/(?!)/, title:['PHPUnit test failure','Falha de teste PHPUnit'], hint:['Run the named PHPUnit test in isolation and inspect the reported source line and first assertion or exception.','Execute o teste PHPUnit indicado isoladamente e examine a linha informada e a primeira asserção ou exceção.']},
  // terraform.js requires a matching file and line in the same diagnostic.
  {id:'terraform-error', match:/(?!)/,
    title:['Terraform configuration or provider error','Erro de configuração ou provedor do Terraform'],
    hint:['Check the reported resource and source line. Run terraform validate, then review a new plan before applying.',
      'Confira o recurso e a linha indicados. Execute terraform validate e revise um novo plano antes de aplicar.']},
  {id:'elixir-compile-error', match:/(?!)/, title:['Elixir compilation error','Erro de compilação Elixir'], hint:['Open the reported file and line, fix the compile or syntax error, then rerun mix compile.','Abra o arquivo e a linha informados, corrija o erro de compilação ou de sintaxe e execute mix compile novamente.']},
  // Neither matches a line by itself: zig-nim.js reads both compilers.
  {id:'zig-compilation', match:/(?!)/, title:['Zig compilation failure','Falha de compilação Zig'],
    hint:['Open the reported file and line and fix the first error, then rerun zig build. The language changes between releases, so use the same Zig version as CI.',
      'Abra o arquivo e a linha indicados, corrija o primeiro erro e execute zig build novamente. A linguagem muda entre versões, portanto use a mesma versão do Zig do CI.']},
  {id:'nim-compilation', match:/(?!)/, title:['Nim compilation failure','Falha de compilação Nim'],
    hint:['Open the reported file and line and fix the error, then run nim check on that file. For a type mismatch, compare the argument types with the candidates below the error.',
      'Abra o arquivo e a linha indicados, corrija o erro e execute nim check nesse arquivo. Em um type mismatch, compare os tipos dos argumentos com os candidatos listados abaixo do erro.']},
  // Never matches a line by itself: dart.js reads dart/flutter analyzer and compiler diagnostics.
  {
    id:'dart-compilation',
    match:/(?!)/,
    title:['Dart / Flutter compilation or analysis failure','Falha de compilação ou análise Dart / Flutter'],
    hint:[
      'Inspect the reported Dart file, line and error code, then reproduce locally with dart analyze or flutter build using the same SDK version.',
      'Inspecione o arquivo Dart, a linha e o código de erro informados e reproduza localmente com dart analyze ou flutter build usando a mesma versão do SDK.'
    ]
  },
  // Never matches a line by itself: workflow.js reads the errors of workflow and action files.
  {id:'workflow-error', match:/(?!)/, title:['Invalid GitHub Actions workflow','Workflow do GitHub Actions inválido'],
    hint:["Open the workflow at the reported line. Contexts such as secrets, env and steps exist only in some places, and an unexpected empty value usually comes from an expression that returned nothing.",
      'Abra o workflow na linha indicada. Contextos como secrets, env e steps só existem em alguns lugares, e um valor vazio inesperado geralmente vem de uma expressão que não retornou nada.']},
  // Never matches a line by itself: ansible.js reads task failures and playbook errors.
  {
    id:'ansible-failure',
    match:/(?!)/,
    title:['Ansible task or playbook failure','Falha de tarefa ou playbook Ansible'],
    hint:[
      'Inspect the reported task, host and error reason. Reproduce on one affected host with --limit and -vv to inspect module inputs and stderr.',
      'Inspecione a tarefa, o host e o motivo de erro informados. Reproduza em um host afetado com --limit e -vv para examinar as entradas do módulo e o stderr.'
    ]
  },
  {id:'phpstan-analysis', match:/(?!)/, title:['PHPStan analysis failure','Falha de análise PHPStan'], hint:['Inspect the reported file and line, then rerun PHPStan with the same configuration and analysis level.','Examine o arquivo e a linha informados e execute o PHPStan novamente com a mesma configuração e nível de análise.']},
  // Never matches a line by itself: swift.js reads compiler diagnostics.
  {
    id:'swift-compilation',
    match:/(?!)/,
    title:['Swift compilation failure','Falha de compilação Swift'],
    hint:[
      'Inspect the Swift compiler errors (file, line, column) and fix the reported source location. Reproduce locally with the same Swift or Xcode build command.',
      'Inspecione os erros do compilador Swift (arquivo, linha, coluna) e corrija a localização indicada. Reproduza localmente com o mesmo comando de build do Swift ou Xcode.'
    ]
  },
  {id:'e2e-failure', match:/(?!)/, title:['Browser end-to-end test failed','Teste de ponta a ponta no navegador falhou'], hint:['Inspect the named spec, assertion and retry attempts. Run the test alone with the same browser and check readiness before increasing the timeout.','Inspecione a especificação, a asserção e as tentativas indicadas. Execute o teste isoladamente no mesmo navegador e verifique a prontidão antes de aumentar o tempo limite.']},
  {id:'js-test-failure', match:/(?!)/, title:['Vitest / Jest test failure','Falha de teste Vitest / Jest'], hint:['Run the named test in isolation and compare the expected and received values at the reported line.','Execute o teste indicado isoladamente e compare os valores esperado e recebido na linha informada.']},
  {id:'test-failure', match:/^note: test did not panic as expected\b|AssertionError\b|\bFAIL(?:ED)?\s+\S|^test result: FAILED(?=[.\s]|$)|Expected:.*Received:|\bassert .*==/i, title:['Test assertion failed','Asserção de teste falhou'], hint:['Run the named test in isolation, then with the full suite. Compare expected and actual values; a failed assertion alone does not prove flakiness.','Execute o teste isoladamente e depois com a suíte completa. Compare valores esperados e reais; uma falha isolada não comprova instabilidade.']},
  // Never matches a line by itself either: pytest.js reads the tracebacks and the summary.
  {id:'python-syntax-error', match:/^(?:[a-z_]\w*\.)*SyntaxError:(?!\s+\/)/i, title:['Python syntax error','Erro de sintaxe Python'], hint:['Open the reported file and line and fix the syntax before running the code again. The caret below the source line shows where the parser stopped.','Abra o arquivo e a linha indicados e corrija a sintaxe antes de executar o código novamente. O marcador abaixo da linha mostra onde o interpretador parou.']},
  {id:'test-error', match:/(?!)/, title:['Test stopped with an error','Teste interrompido por um erro'], hint:['Open the reported line and read the exception, then run the named test alone. An error during setup or teardown comes from a fixture, not from the test itself.','Abra a linha indicada e leia a exceção; depois execute o teste isoladamente. Um erro no setup ou no teardown vem de uma fixture, não do próprio teste.']},
  {id:'permission-denied', match:/EACCES|Permission denied|Resource not accessible by integration/i, title:['Access was denied','Acesso negado'], hint:['Check the file ownership or the token permission required by this operation. Grant only the scope the operation needs.','Verifique o proprietário do arquivo ou a permissão necessária para a operação. Conceda apenas o escopo necessário.']},
  {id:'network-failure', match:/ECONNREFUSED|ECONNRESET|\bENOTFOUND\b|EAI_AGAIN|ETIMEDOUT|Could not resolve host/i, title:['Network or name resolution failure','Falha de rede ou DNS'], hint:['Check service readiness, hostnames and runner connectivity. Retry only after checking whether the operation is safe to repeat.','Verifique disponibilidade do serviço, nomes de host e conectividade do runner. Repita somente se a operação puder ser repetida com segurança.']},
  {id:'disk-full', match:/ENOSPC|No space left on device/i, title:['Runner storage exhausted','Armazenamento do runner esgotado'], hint:['Inspect disk usage and retained artifacts or caches. Remove only disposable data or increase runner storage.','Inspecione o uso do disco, artefatos e caches. Remova apenas dados descartáveis ou amplie o armazenamento.']},
  {id:'memory-limit', match:/JavaScript heap out of memory|OutOfMemoryError|oom-kill|Killed process .*out of memory/i, title:['Memory limit reached','Limite de memória atingido'], hint:['Inspect peak memory, worker concurrency and runner limits. Reduce parallelism or profile allocations before increasing the memory ceiling.','Inspecione pico de memória, concorrência e limites do runner. Reduza paralelismo ou investigue alocações antes de ampliar o limite.']},
  {id:'command-missing', match:/command not found|is not recognized as an internal or external command/i, title:['Required command is unavailable','Comando necessário indisponível'], hint:['Install or set up the required tool explicitly and verify its version and PATH in this job.','Instale ou configure a ferramenta explicitamente e verifique sua versão e o PATH neste job.']},
  {
    id:'runner-stopped',
    match:/^(?:##\[error\]\s*)?(?:The (?:self-)?hosted runner(?::.{1,200}?)? (?:lost communication with the server|encountered an error while running your job)|The runner has received a shutdown signal|The operation was canceled\.?$|The job running on runner .{1,200}? has exceeded the maximum execution time of \d+ minutes)/i,
    title:['Job stopped by the CI platform','Job interrompido pela plataforma de CI'],
    hint:[
      'The job was stopped from outside: by a person, a newer run in the same concurrency group, another failed matrix job, a time limit or a runner shutdown. Look for the cause in the run summary before you change code.',
      'O job foi interrompido de fora: por uma pessoa, uma execução mais nova no mesmo grupo de concorrência, a falha de outro job da matriz, um limite de tempo ou o desligamento do runner. Procure a causa no resumo da execução antes de alterar o código.'
    ],
    reclassifies:true
  },
  {
    id:'api-rate-limit',
    match:/\bAPI rate limit (?:already )?exceeded for\b|^(?:Error:\s*)?API rate limit exceeded\.?$|You have exceeded a secondary rate limit/i,
    title:['API rate limit exceeded','Limite de requisições da API excedido'],
    hint:[
      'Too many API requests were made with this token or address. Pass a token to the step that makes anonymous requests, cache downloads or make fewer calls. The limit resets by itself, so a later run can pass.',
      'Foram feitas requisições demais à API com este token ou endereço. Informe um token na etapa que faz requisições anônimas, use cache nos downloads ou reduza as chamadas. O limite é renovado sozinho, então uma execução posterior pode passar.'
    ],
    reclassifies:true
  },
  {id:'timeout', match:/TimeoutError|timed out after|exceeded.*timeout|operation timed out/i, title:['Operation timed out','Tempo limite excedido'], hint:['Inspect the operation and its readiness dependencies. Measure duration before raising the timeout; this may be a slow or unavailable service.','Inspecione a operação e seus serviços dependentes. Meça a duração antes de aumentar o timeout; o serviço pode estar lento ou indisponível.']},
  {id:'runner-failure', match:/^(?:Error:\s*)?(?:The operation was canceled|Lost communication with the server)\.?$/i, title:['Runner or platform infrastructure failure','Falha de infraestrutura do runner ou da plataforma'], hint:['This looks like a runner or platform problem, not a code bug. Check runner status, rate limits, storage and connectivity, then retry the job before changing code.','Isto parece um problema do runner ou da plataforma, não um bug de código. Verifique o status do runner, limites de API, armazenamento e conectividade; tente novamente o job antes de alterar o código.']},
  {id:'rust-panic', match:/^thread '[^']*' (?:\(\d+\) )?panicked at\b/, title:['Rust code panicked','Código Rust gerou um panic'], hint:['Open the reported location and read the panic message below it. For a test, run it alone with cargo test and its full name; set RUST_BACKTRACE=1 when the panic comes from a helper.','Abra a localização indicada e leia a mensagem do panic logo abaixo. Se for um teste, execute-o isoladamente com cargo test e o nome completo; defina RUST_BACKTRACE=1 quando o panic vier de uma função auxiliar.']},
  {
    id:'helm-kubernetes-validation',
    match:/(?!)/,
    title:['Helm / Kubernetes manifest validation failure','Falha de validação de manifesto Helm / Kubernetes'],
    hint:[
      'Inspect the reported chart template or manifest. Reproduce with the same Helm values or kubectl dry-run options; check missing values, YAML syntax and schema field types.',
      'Examine o template do chart ou manifesto indicado. Reproduza com os mesmos valores do Helm ou opções de dry-run do kubectl; verifique valores ausentes, sintaxe YAML e tipos dos campos do schema.'
    ]
  },
  {id:'docker-build', match:/(?!)/, title:['Docker build failure','Falha na construção Docker'], hint:['Inspect the failing Dockerfile instruction and its log context. Verify build-context paths for COPY/ADD or reproduce the RUN command and check its exit code.','Examine a instrução do Dockerfile que falhou e o contexto do log. Verifique os caminhos do contexto de construção para COPY/ADD ou reproduza o comando RUN e verifique seu código de saída.']},
  // The next two never match a line by themselves: go.js reads these reports, which span several lines.
  {
    id:'go-compilation',
    match:/(?!)/,
    title:['Go compilation failure','Falha de compilação Go'],
    hint:[
      'Fix the first error of each listed package, then run go build ./... or go vet ./... locally. A package can also fail because one that it imports does not compile.',
      'Corrija o primeiro erro de cada pacote listado e execute go build ./... ou go vet ./... localmente. Um pacote também pode falhar porque um pacote que ele importa não compila.'
    ]
  },
  {
    id:'go-panic',
    match:/(?!)/,
    title:['Go code panicked','Código Go gerou um panic'],
    hint:[
      'Open the reported location: it is the first frame outside the Go runtime. For a test, run it alone with go test -run and its name.',
      'Abra a localização indicada: é o primeiro frame fora do runtime do Go. Para um teste, execute-o isoladamente com go test -run e o seu nome.'
    ]
  },
  {
    id:'go-data-race',
    match:/(?!)/,
    title:['Go data race reported','Corrida de dados em Go'],
    hint:[
      'Run the failing test with go test -race and read both goroutine stacks. Synchronize the shared value with a mutex, channel or atomic operation, or stop sharing it between goroutines.',
      'Execute o teste que falhou com go test -race e leia as pilhas das duas goroutines. Sincronize o valor compartilhado com mutex, canal ou operação atômica, ou deixe de compartilhá-lo entre goroutines.'
    ]
  },
  {
    id:'go-module-checksum',
    match:/(?!)/,
    title:['Go module checksum mismatch','Soma de verificação de módulo Go divergente'],
    hint:[
      'Run go mod tidy and go mod verify locally and compare go.sum with a clean checkout. If a proxy returned different content, clear the module cache with go clean -modcache and download the module again.',
      'Execute go mod tidy e go mod verify localmente e compare go.sum com um checkout limpo. Se um proxy retornou outro conteúdo, limpe o cache com go clean -modcache e baixe o módulo novamente.'
    ]
  },
  {
    id:'formatting-mismatch',
    match:/Code style issues found in|Forgot to run Prettier/i,
    title:['Code formatting check failed','Falha na verificação de formatação'],
    hint:[
      'Run the formatter (for example, Prettier with --write) locally, review the diff, and commit the formatted files.',
      'Execute o formatador (por exemplo, Prettier com --write) localmente, revise o diff e faça o commit dos arquivos formatados.'
    ]
  },
  {
    id:'lint-config-error',
    match:/ESLint couldn't find|No configuration provided for .+\.(?:css|scss|less|sass|vue|svelte)\b|Could not find a configuration file for Stylelint/i,
    title:['Linter configuration error','Erro de configuração do linter'],
    hint:[
      'Ensure the ESLint or Stylelint configuration file exists at the expected path and that all referenced plugins or shareable configs are installed.',
      'Garanta que o arquivo de configuração do ESLint ou Stylelint exista no caminho esperado e que todos os plugins ou configurações compartilhadas estejam instalados.'
    ]
  },
  // Never matches a line by itself: lint.js reads these reports, which span several lines.
  {id:'lint-error', match:/(?!)/, title:['Lint rule violated','Regra de lint violada'], hint:['Open the listed files and fix the code, or run the linter locally with its fix option and review the diff. Change the rule configuration only if the team agrees that the rule does not apply.','Abra os arquivos listados e corrija o código, ou execute o linter localmente com a opção de correção e revise o diff. Altere a configuração da regra somente se a equipe concordar que ela não se aplica.']},
  // Never matches a line by itself: nix.js reads Nix build and flake evaluation failures.
  {
    id:'nix-error',
    match:/(?!)/,
    title:['Nix build or flake evaluation failure','Falha de build ou avaliação de flake Nix'],
    hint:[
      'Inspect the failing Nix derivation or flake attribute and the referenced .nix file. For a hash mismatch, verify the source URL and update the expected hash; for a builder failure, run nix log on the derivation.',
      'Inspecione a derivação ou o atributo de flake Nix que falhou e o arquivo .nix indicado. Em divergência de hash, verifique a URL de origem e atualize o hash esperado; em falha de builder, execute nix log na derivação.'
    ]
  },
  // Never matches a line by itself: sql.js reads Postgres, MySQL, Prisma and Flyway failures.
  {
    id:'database-migration',
    match:/(?!)/,
    title:['SQL / database migration failure','Falha de SQL ou migração de banco de dados'],
    hint:[
      'Inspect the failing SQL statement, error code and migration script. Verify schema state and database connectivity before rerunning migrations.',
      'Inspecione a instrução SQL, o código de erro e o script de migração que falharam. Verifique o estado do schema e a conectividade com o banco antes de executar as migrações novamente.'
    ]
  },
  // Bazel build definition errors and target summaries need the dedicated reader.
  {
    id:'bazel-failure',
    match:/(?!)/,
    title:['Bazel build or test failure','Falha de build ou teste Bazel'],
    hint:[
      'Inspect the failing Bazel target, BUILD definition, and preceding compiler output. Reproduce the named build or test target locally to isolate the underlying failure.',
      'Inspecione o alvo Bazel que falhou, a definição BUILD e a saída anterior do compilador. Reproduza o build ou teste do alvo indicado localmente para isolar a causa da falha.'
    ]
  },
  {id:'generic-error', match:/(?:^|\s)(?:error|fatal):|##\[error\]|Process completed with exit code [1-9]/i, title:['Unclassified failure signal','Sinal de falha não classificado'], hint:['Inspect the surrounding log. This fallback preserves evidence but cannot identify the underlying cause.','Inspecione o contexto do log. Esta regra preserva a evidência, mas não identifica a causa.']}
];

const codes = {
  'dependency-conflict': /\b(ERESOLVE|ERR_PNPM_PEER_DEP_ISSUES)\b/i,
  'lockfile-drift': /\b(ERR_PNPM_OUTDATED_LOCKFILE|ERR_PNPM_NO_LOCKFILE|YN0028)\b/i,
  'missing-module': /\b((?:ERR_)?MODULE_NOT_FOUND)\b/i,
  'type-error': /\b(TS\d{4,5}):/i,
  'permission-denied': /\b(EACCES)\b/i,
  'network-failure': /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT)\b/i,
  'disk-full': /\b(ENOSPC)\b/i
};

const specificHints = {
  'runner-stopped': [
    [/lost communication|encountered an error/i, [
      'GitHub lost the machine that ran this job. Check the CPU, memory and disk use of the last step, and on a self-hosted runner its service and network. If nothing stands out, run the job again.',
      'O GitHub perdeu a máquina que executava este job. Verifique o uso de CPU, memória e disco da última etapa e, em um runner self-hosted, o serviço e a rede. Se nada se destacar, execute o job novamente.'
    ]],
    [/maximum execution time/i, [
      'The job ran longer than its limit. Find the step that hung or became slow before you raise timeout-minutes or split the job.',
      'O job passou do limite de tempo. Encontre a etapa que travou ou ficou lenta antes de aumentar timeout-minutes ou dividir o job.'
    ]]
  ],
  'lockfile-drift': [
    [/\bERR_PNPM_(?:OUTDATED_LOCKFILE|NO_LOCKFILE)\b|pnpm-lock\.yaml|\bpnpm\b/i, [
      'Run pnpm install locally with the CI pnpm version to generate or update pnpm-lock.yaml, review the diff, and commit it with package.json.',
      'Execute pnpm install localmente com a mesma versão do pnpm do CI para gerar ou atualizar pnpm-lock.yaml, revise o diff e faça o commit com o package.json.'
    ]],
    [/\bYN0028\b|yarn\.lock|\byarn\b/i, [
      'Run yarn install locally with the CI Yarn version to update yarn.lock, review the diff, and commit it with package.json.',
      'Execute yarn install localmente com a mesma versão do Yarn do CI para atualizar yarn.lock, revise o diff e faça o commit com o package.json.'
    ]],
    [/\bnpm\b|package-lock\.json|npm-shrinkwrap\.json/i, [
      'Run npm install locally with the CI npm version to update package-lock.json, review the diff, and commit it with package.json before rerunning npm ci.',
      'Execute npm install localmente com a mesma versão do npm do CI para atualizar package-lock.json, revise o diff e faça o commit com o package.json antes de executar npm ci novamente.'
    ]]
  ],
  'dependency-conflict': [
    [/\bERR_PNPM_PEER_DEP_ISSUES\b|\bpnpm\b/i, [
      'Inspect the unmet peer dependencies reported by pnpm, install or align compatible versions in package.json, and update pnpm-lock.yaml with pnpm install.',
      'Inspecione as peer dependencies não atendidas informadas pelo pnpm, instale ou alinhe versões compatíveis no package.json e atualize pnpm-lock.yaml com pnpm install.'
    ]],
    [/\bERESOLVE\b|\bnpm\b/i, [
      'Compare the conflicting peer dependency ranges reported by npm, align compatible versions in package.json, and regenerate package-lock.json with npm install.',
      'Compare as faixas conflitantes de peer dependencies informadas pelo npm, alinhe versões compatíveis no package.json e regenere package-lock.json com npm install.'
    ]]
  ],
  'database-migration': [
    [/\bP3009\b|failed migrations in the target database/i, [
      'A previous Prisma migration is recorded as failed. Inspect _prisma_migrations, fix the database state, then mark it with prisma migrate resolve (--rolled-back or --applied) before rerunning prisma migrate deploy.',
      'Uma migração anterior do Prisma está marcada como falha. Inspecione _prisma_migrations, corrija o estado do banco e marque-a com prisma migrate resolve (--rolled-back ou --applied) antes de executar prisma migrate deploy novamente.'
    ]],
    [/\bP1001\b|Can't reach database server|Can't connect to .*MySQL server/i, [
      'The database server could not be reached. Check service readiness, host/port, firewall rules and connection settings before rerunning migrations.',
      'Não foi possível alcançar o servidor de banco de dados. Verifique se o serviço está pronto, o host/porta, regras de firewall e a string de conexão antes de tentar novamente.'
    ]],
    [/Validate failed:|checksum mismatch/i, [
      'Flyway detected a migration validation or checksum mismatch. Compare the applied migration history with local migration scripts; avoid editing already-applied migrations without an explicit repair plan.',
      'O Flyway detectou divergência na validação ou checksum de migrações. Compare o histórico aplicado no banco com os scripts locais; evite editar migrações já aplicadas sem um plano explícito de reparo.'
    ]],
    [/does not exist|doesn't exist|Unknown column|Unknown database|\bER_NO_SUCH_TABLE\b|\bER_BAD_FIELD_ERROR\b|\bER_BAD_DB_ERROR\b|\bP2021\b|\bP2022\b/i, [
      'A referenced table, column or database is missing. Check migration ordering, target schema and whether prerequisite migrations ran on this database.',
      'Uma tabela, coluna ou banco referenciado não existe. Verifique a ordem das migrações, o schema alvo e se as migrações anteriores foram aplicadas neste banco.'
    ]],
    [/violates (?:unique|foreign key|not-null|check) constraint|Duplicate entry|foreign key constraint fails|\bER_DUP_ENTRY\b|\bP2002\b|\bP2003\b/i, [
      'The query or migration violated a database constraint. Inspect existing rows, seed data and foreign-key dependencies before reapplying.',
      'A consulta ou migração violou uma restrição do banco de dados. Inspecione os registros existentes, dados de seed e dependências de chave estrangeira antes de reaplicar.'
    ]],
    [/syntax error at or near|syntax error at end of input|error in your SQL syntax|\bER_PARSE_ERROR\b/i, [
      'Check the SQL syntax near the reported token or line and verify compatibility with the target database engine and version.',
      'Verifique a sintaxe SQL perto do token ou linha informados e confirme a compatibilidade com o mecanismo e a versão do banco de dados.'
    ]]
  ]
};

const dockerHints = [
  [/\bexit code:?\s+137\b|\bOOMKilled\b|\bKilled process\b/i, [
    'The container was likely killed for running out of memory (exit code 137). Check the memory limit of the runner or Docker host, the build step memory use, and retry after reducing concurrency or raising the limit.',
    'O contêiner provavelmente foi encerrado por falta de memória (código de saída 137). Verifique o limite de memória do runner ou do host Docker, o uso de memória do passo de build e tente novamente reduzindo a concorrência ou ampliando o limite.'
  ]],
  [/^COPY failed: file not found\b|\b(?:COPY|ADD) failed:\s+file not found/i, [
    'A COPY or ADD instruction could not find a file in the build context. Check the source path, the Dockerfile location and .dockerignore, then rebuild with the corrected context.',
    'Uma instrução COPY ou ADD não encontrou um arquivo no contexto de build. Verifique o caminho de origem, a localização do Dockerfile e o .dockerignore e reconstrua com o contexto corrigido.'
  ]],
  [/no space left on device/i, [
    'The runner or Docker storage ran out of disk space. Free space or prune unused images and build cache, then retry the build.',
    'O runner ou o armazenamento Docker ficou sem espaço em disco. Libere espaço ou remova imagens e cache de build não usados e tente novamente.'
  ]],
  [/failed to solve:/i, [
    'BuildKit could not solve the build. Inspect the failing Dockerfile instruction and the log lines just before this error, then reproduce that step locally.',
    'O BuildKit não conseguiu resolver o build. Inspecione a instrução do Dockerfile que falhou e as linhas anteriores do log e reproduza esse passo localmente.'
  ]]
];
export function hintFor(rule, line, locale) {
  if (rule.id === 'docker-build') {
    const match = dockerHints.find(([pattern]) => pattern.test(line));
    if (match) return match[1][locale];
  }
  const specific = specificHints[rule.id];
  if (specific) {
    const match = specific.find(([pattern]) => pattern.test(line));
    if (match) return match[1][locale];
  }
  return rule.hint[locale];
}

export function errorCode(rule, line) {
  const compiler = /\berror\s+(TS\d{4,5}):|\berror\[(E\d{4})\]/i.exec(line);
  const npm = /^(?:##\[error\]\s*)?npm\s+(?:ERR!|error)\s+code\s+([A-Z][A-Z0-9_]+)$/i.exec(line);
  const code = compiler?.[1] ?? compiler?.[2] ?? npm?.[1] ?? codes[rule]?.exec(line)?.[1];
  if (code) return code.toUpperCase();
  return rule === 'type-error' ? /\b(?:mypy|pyright)\b.*error:.*\[([a-z][\w-]*)\]\s*$/i.exec(line)?.[1] ?? null : null;
}
