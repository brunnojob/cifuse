# CIFuse

**Transforme logs extensos de CI em falhas agrupadas, evidências exatas e um plano de investigação.**

[Experimentar no navegador](https://brunnojob.github.io/cifuse/) · [English](README.md) · [Como contribuir](CONTRIBUTING.md)

[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-CIFuse-2ea44f?logo=github)](https://github.com/marketplace/actions/cifuse-ci-log-triage)

![Apresentação do CIFuse](site/demo.gif)

Seu build falhou e você precisa ler erros repetidos, copiar evidências e verificar se a falha já existia. O CIFuse automatiza essa triagem no terminal, no navegador e no resumo do GitHub Actions.

```sh
npx --yes github:brunnojob/cifuse#v0.4.0 --demo --lang pt-BR
```

Requer Node.js 22+ e Git para a instalação via GitHub. A instalação baixa o código; a análise não faz requisições de rede. O [guia de publicação](docs/PUBLISHING.md) descreve a primeira versão no npm.

Nesta cópia do repositório, execute `node bin/cifuse.js --demo pytest --lang pt-BR` para agrupar duas falhas de teste de um log fictício. Escolha `node`, `pytest`, `go` ou `cargo` após `--demo`, ou omita o nome para usar o exemplo original. Os exemplos funcionam offline, sem instalar as ferramentas simuladas.

Use `node bin/cifuse.js --list-parsers --lang pt-BR` para consultar os IDs das regras de diagnóstico registradas e os IDs dos exemplos disponíveis em `--demo`. Acrescente `--format json` para obter o mesmo catálogo em JSON. O comando é independente: não analisa logs e rejeita opções de análise e de relatório.

```sh
npx --yes github:brunnojob/cifuse#v0.4.0 build.log --format json > anterior.json
npx --yes github:brunnojob/cifuse#v0.4.0 novo.log --baseline anterior.json --fail-on new
```

Nesta cópia do repositório, `--baseline anterior.json` mostra quantas assinaturas de falha são novas, foram resolvidas ou permanecem inalteradas. Use `--fail-on-new` (equivalente a `--fail-on new`) para que a comparação falhe apenas quando houver assinaturas novas, e não quando uma falha se repetir.

Para logs de plan, apply ou validate do Terraform, experimente `node bin/cifuse.js test/fixtures/terraform-failures.txt --local-details --lang pt-BR`. O exemplo agrupa dois erros do provedor na mesma instância e mantém outra instância separada. A saída local mostra o endereço do recurso, o arquivo `.tf` e a linha. O analisador exige um cabeçalho Error seguido de uma localização do Terraform. Ele lê os logs offline e não executa o Terraform.

Para linhas `PASSED`/`FAILED` de testes nomeados do pytest (saída detalhada ou resumo curto), os relatórios mantêm também o identificador do teste e a primeira localização no log de cada resultado. Uma referência pode mostrar uma observação alterada quando o mesmo teste tem um resultado explícito diferente entre execuções. Isso é separado da contagem de assinaturas e não afeta `--fail-on-new`. Um teste ausente não significa que passou; resultados mistos em qualquer relatório não são classificados como alteração entre execuções. Novas execuções e investigação são necessárias para estabelecer instabilidade. Compare jobs equivalentes e revise os identificadores de testes antes de compartilhar.

Experimente os exemplos sem dados sensíveis nesta cópia:

```sh
node bin/cifuse.js test/fixtures/pytest-observations/run-a.txt --format json > anterior.json
node bin/cifuse.js test/fixtures/pytest-observations/run-b.txt --baseline anterior.json --lang pt-BR

```

Os valores dos parâmetros do pytest ficam fora dos relatórios. A marca `[param]` e uma assinatura opaca mantêm os casos distintos.

Em uma etapa do GitHub Actions, gere anotações e o resumo do job sem o wrapper da Action:

```sh
node bin/cifuse.js build.log --repo . --format github --summary
```

`--format github` imprime um comando `::error` por grupo de erro e arquivo. `--summary` acrescenta o relatório Markdown a `GITHUB_STEP_SUMMARY` e não faz nada quando a variável não está definida. O resumo tem limite de 900 KiB. Ambos omitem trechos de logs e de código.

Use `--min-severity error`, `warning` ou `info` para filtrar relatórios e códigos de saída. Falhas sem nível explícito contam como erros. Cada grupo mantém o maior nível observado.

Use `--only <ferramenta>` e `--exclude <ferramenta>` (separados por vírgula ou repetidos) para isolar ou ocultar ecossistemas (`maven`, `cargo`, `python`, `go`, `node`, `other`) em logs mistos antes de `--top` e dos formatadores. Com `--baseline`, `resolved` fica como `null` (e a coluna Resolvidas é omitida em Markdown) porque referências exportadas omitem a evidência bruta necessária para atribuir assinaturas removidas a uma ferramenta.

Use `node bin/cifuse.js build.log --format junit > report.xml` para painéis de CI. O relatório gera um caso de teste com falha por grupo exibido, com contagens de ocorrências e a primeira localização no log de cada arquivo, sem trechos brutos. A ausência de sinais gera zero casos de teste e não comprova sucesso da compilação.

Use `node bin/cifuse.js build.log --format sarif > report.sarif` para editores e o code scanning do GitHub. O relatório segue o SARIF 2.1.0, com um resultado por grupo de erro exibido e arquivo. Cada resultado aponta para a primeira linha que o log indica no arquivo de código e lista as demais como localizações relacionadas. Quando o log não indica um arquivo de código, aponta para a linha do log. Os trechos brutos são omitidos.

Use `node bin/cifuse.js build.log --format csv > report.csv` para planilhas e ferramentas de BI. O relatório segue a RFC 4180, com as colunas `signature,tool,severity,count,location,sample` e uma linha por grupo de erro exibido, arquivo e assinatura. `tool` é o ID da regra listado por `--list-parsers`, `severity` é sempre `error` e `sample` é o código e o título do grupo, não uma linha bruta do log. `location` é o arquivo de código indicado pelo log ou, na falta dele, o arquivo de log e a linha em que a assinatura aparece pela primeira vez. O arquivo é UTF-8 sem marca de ordem de bytes. Uma célula que começa com `=`, `+`, `-`, `@`, tabulação ou quebra de linha, ou contém espaço em branco antes de um marcador de fórmula, recebe um apóstrofo inicial, para que a planilha não a execute como fórmula. Um log sem sinais gera somente a linha de cabeçalho.

Use `node bin/cifuse.js build.log --format ndjson` para enviar grupos de erro ao `jq` ou a um coletor de logs. Cada linha é um objeto JSON compacto com os mesmos campos de um item de `errorGroups` do relatório JSON: `code`, `rule`, `title`, `count` e `files`, nessa ordem. `locationIndexes` aponta para `findings` do relatório JSON, que o NDJSON não inclui. `--top`, `--only`, `--exclude` e `--redact` são aplicados. Um log sem sinais não produz saída. O log inteiro ainda é lido antes da primeira linha ser impressa.

Use `node bin/cifuse.js build.log --format markdown` para um comentário em pull request ou issue. Cada grupo de erro mantém o título e a contagem visíveis e coloca arquivos, dicas e localizações em um bloco `<details>` recolhível. Os resultados de testes observados também são recolhidos. `--summary` e `--copy` usam o mesmo layout quando combinados com ele. O relatório padrão, sem `--format`, não tem blocos recolhíveis. Os trechos brutos de logs e de código são omitidos.

Use `node bin/cifuse.js build.log --copy` para copiar o relatório Markdown compartilhável para a área de transferência local. Usa `pbcopy` (macOS), `clip.exe` (Windows) ou `wl-copy`, `xclip`, `xsel` (Linux) quando disponíveis. Nunca copia trechos locais de logs ou código, mesmo com `--local-details`. O formato da saída padrão e o código de saída não mudam; a indisponibilidade da área de transferência é informada na saída de erro. Revise os caminhos e demais metadados antes de compartilhar.

Use `--output reports/cifuse.json` para salvar o relatório, em qualquer `--format`, em um arquivo em vez da saída padrão. O arquivo é UTF-8 em qualquer shell, inclusive no Windows PowerShell, onde `>` pode mudar a codificação. Os diretórios ausentes são criados, um arquivo existente nunca é substituído e uma confirmação curta vai para a saída de erro. Não pode ser combinado com `--local-details`.

```sh
node bin/cifuse.js build.log --format json --output reports/cifuse.json
```

Use `--fail-on-count N` para que a etapa falhe apenas quando o relatório tiver N ou mais grupos de falhas, por exemplo `node bin/cifuse.js build.log --fail-on-count 3`. O comando termina com código 1 e imprime uma linha na saída de erro quando o limite é atingido. A contagem é o número de grupos no cabeçalho do relatório, depois de `--only` e `--exclude`; `--top` não a altera. O relatório na saída padrão não muda. Em conjunto com `--fail-on`, qualquer um dos limites pode fazer a etapa falhar.

Acrescente `--quiet` em scripts que só precisam do código de saída, por exemplo `node bin/cifuse.js build.log --quiet --fail-on findings`. Quando não há nada a relatar, o comando não imprime o relatório Markdown nem a confirmação de `--output`. Um relatório com sinais, observações de testes, validação ou correção continua sendo impresso. As saídas JSON, NDJSON, JUnit, SARIF e CSV, os arquivos de relatório, `--summary` e os códigos de saída não mudam. Uma saída vazia não comprova sucesso da compilação.

Use `--watch` enquanto repete localmente um build ou teste que grava em um log, por exemplo `node bin/cifuse.js build.log --watch`. O relatório do terminal é mostrado de novo a cada mudança do arquivo, inclusive quando ele recebe novas linhas, é truncado, substituído ou removido e criado outra vez, com ou sem a pasta. Em um terminal, cada relatório substitui o anterior; em um pipe, todos são mantidos. Ctrl+C encerra com código 0. Aceita um único arquivo, e filtros como `--only`, `--top`, `--baseline`, `--redact` e `--local-details` continuam valendo. Não pode ser combinado com a entrada padrão, `--github-run`, `--format`, `--output`, `--summary`, `--copy`, `--fail-on`, `--fail-on-count`, `--validate` ou `--fix`. Depende dos avisos de mudança de arquivo do sistema. Unidades de rede e alguns volumes de contêiner não os enviam, e o Windows pode atrasá-los até o build fechar o log.


Com `--repo`, o CIFuse inclui o arquivo e a linha quando consegue verificar o local no código. Os diagnósticos sem verificação ainda aparecem como anotações do job.

Experimente os exemplos de [GitLab CI](examples/.gitlab-ci.yml), [CircleCI](examples/.circleci/config.yml), [Azure Pipelines](examples/azure-pipelines.yml), [Bitbucket Pipelines](examples/bitbucket-pipelines.yml), [Buildkite](examples/buildkite.yml), [Jenkins](examples/Jenkinsfile) e [Drone CI](examples/.drone.yml) em uma cópia local do CIFuse. Todos usam `npx --offline --package=.` para executar a CLI local com `examples/build.log` e imprimir JSON sem baixar pacotes do registro nem usar uma chave de API. Substitua o caminho de exemplo pelo log do seu job. Em outro repositório, indique em `--package` o caminho para uma cópia local do CIFuse.

Envie os logs de jobs com falha direto do GitHub CLI, sem arquivo temporário:

```sh
gh run view <run-id> --log-failed | node bin/cifuse.js scan - --lang pt-BR
```

O CIFuse mantém as correspondências com assinaturas anteriores para as mesmas linhas de log com prefixo. Se um job ou uma etapa mudou de nome, gere uma nova referência usando o log da execução anterior para fazer uma comparação precisa.

- Agrupa diagnósticos por código ou categoria e depois por arquivo. A contagem inclui todas as ocorrências.
- Reconhece falhas RUN/COPY/ADD de Docker BuildKit e do construtor legado; códigos de saída explícitos são agrupados. A instrução e o comando ficam na evidência local (use `--local-details`). O progresso das camadas não indica falha.
- Reconhece 12 famílias de padrões de compilação, dependências, testes e infraestrutura.
- Compara assinaturas novas, existentes e resolvidas entre relatórios.
- Exporta JSON, Markdown e XML JUnit, com interface e relatórios em inglês ou PT-BR.
- Funciona offline após carregar, sem backend, conta ou chave de IA.

O relatório indica **causa provável** quando o pnpm informa diretamente que o lockfile está desatualizado ou quando o código fornecido confirma uma diferença única de maiúsculas e minúsculas no import da linha indicada. Os demais diagnósticos incluem evidências e sugestões de investigação. A correção automática de imports exige teste falhando antes e passando depois. A ocultação de credenciais comuns é parcial. Revise os relatórios antes de compartilhar.

## Análise de código e correção validada

```sh
node bin/cifuse.js build.log --repo /caminho/do/projeto --lang pt-BR
node bin/cifuse.js build.log --repo /caminho/do/projeto-confiavel \
  --fix --validate '["node","--test"]' --patch /tmp/cifuse.patch --format json
```

O relatório separa a linha do log da linha no código, mostra trechos verificados apenas na interface local e prioriza um ponto de investigação. A relação entre falhas continua sendo uma hipótese, não uma causa comprovada.

A correção usa um worktree temporário do Git e preserva o checkout original. Gera patch e resultados dos testes antes/depois. `--open-pr --repository dono/repositorio` permite publicar uma branch e abrir PR após a validação, usando Git e `gh` autenticados. Testes executam código do projeto e devem ser usados apenas em projetos confiáveis. A bancada web permite selecionar uma pasta para inspeção estática local; testes e correções são executados pela CLI.

`--github-run dono/repositorio/ID` importa logs de jobs que falharam. A Action aceita contexto de código, saída JSON e atualização opcional de um comentário no PR. Confira [o fluxo completo e suas limitações](docs/REPAIR.md) e os exemplos no README em inglês.

`npm run benchmark` mede um pequeno conjunto de saídas reais de comandos Node executados intencionalmente com falhas, mais controles de sucesso. Não representa precisão geral nem economia comprovada de tempo.

Neste checkout, use `node bin/cifuse.js build.log --local-details --lang pt-BR` em um terminal privado para ver a linha marcada com `>` e seu contexto. Acrescente `--repo .` para ver trechos de código verificados. O modo recusa saída redirecionada, CI e `--format`. A filtragem de credenciais é parcial. Com `--redact`, endereços de e-mail e IDs de chaves temporárias da AWS também são ocultados no relatório, mas não nos patches de reparo.

O Markdown padrão, JSON, downloads, resumo da Action e comentários omitem trechos, argumentos e saída da validação. No JSON v1, `diagnosis.evidence` contém apenas o título da regra em uma lista. Assinaturas exportadas usam SHA-256 e a comparação aceita baselines antigas. Nomes, caminhos, identificadores de testes, metadados e patches podem ser sensíveis. As 12 regras não substituem SAST, auditoria ou o status dos testes.

Até 100 arquivos e 5 MiB incluindo nomes, 100.000 linhas, 16.384 unidades UTF-16 por linha, 4.096 por nome e 5.000 assinaturas, com contexto de até 10 localizações por assinatura. Códigos de saída: 0 para conclusão, 1 para o limite selecionado e 2 para erro de entrada. Sem opções de validação/correção ou `--fail-on`, apenas gera o relatório. Validação com falha ou correção não validada retorna 1.

A integração reutilizável com GitHub Actions está no [README em inglês](README.md#github-action). Use `lang: pt-BR` para o resumo traduzido. A demonstração incluída é ilustrativa, não um benchmark nem resultado medido em um projeto de terceiros.

```sh
git clone https://github.com/brunnojob/cifuse.git
cd cifuse
npm test
npm run build
```

A interface começa em inglês e permite alternar para PT-BR. Idioma e dados ficam na memória. Use localhost ou HTTPS para Web Crypto. Criado por [Brunno](https://github.com/brunnojob), sob licença MIT. Contribuições com logs reais sem dados sensíveis são bem-vindas.

Na bancada, abra **Comparar com uma execução anterior** para colar ou soltar um log de referência, ou escolha um relatório JSON anterior. O relatório lista cada assinatura de falha com as ocorrências nas duas execuções e a marca como nova, corrigida ou inalterada. Os números são os mesmos de `--baseline` na CLI, e os dois logs ficam no navegador.

Na bancada, **Exportar HTML** salva um único arquivo `cifuse-report.html` autocontido com estilos embutidos, Content-Security-Policy estrita (`script-src 'none'`), saída escapada e zero recursos externos, pronto para anexar offline a tickets ou postmortems.

Na bancada, **Copiar link** coloca o relatório sanitizado no fragmento da URL sem enviá-lo. Revise os caminhos de arquivos e outros metadados antes de compartilhar o link. Relatórios acima de 256 KiB antes da compressão ou links com fragmentos de mais de 8.192 caracteres podem ser baixados em JSON ou Markdown.

## Instalação pelo Marketplace

```yaml
- uses: brunnojob/cifuse@236504a8d57bf3779bd80f864c7d9a11507796f9 # reviewed Action commit for v0.3.0
  with:
    log: build.log
    lang: pt-BR
```

Capture `build.log` no passo de testes antes de executar a Action. Consulte o [guia da Action](docs/ACTION.md) para workflow completo, permissões e outputs. O JSON é salvo em `cifuse-report.json` por padrão. A integração não executa testes nem correções automaticamente.

[Contribua com qualquer valor via Stripe](https://donate.stripe.com/6oU8wQg9k9Hb8809CrfQI01). O apoio é opcional; todas as funcionalidades continuam gratuitas e open source.
