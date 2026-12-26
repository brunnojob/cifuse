# CIFuse

**Transforme logs extensos de CI em falhas agrupadas, evidências exatas e um plano de investigação.**

[Experimentar no navegador](https://brunnojob.github.io/cifuse/) · [English](README.md) · [Como contribuir](CONTRIBUTING.md)

[![GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-CIFuse-2ea44f?logo=github)](https://github.com/marketplace/actions/cifuse-ci-log-triage)

![Apresentação do CIFuse](site/demo.gif)

Seu build falhou e você precisa ler erros repetidos, copiar evidências e verificar se a falha já existia. O CIFuse automatiza essa triagem no terminal, no navegador e no resumo do GitHub Actions.

```sh
npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 --demo --lang pt-BR
```

Requer Node.js 22+ e Git para a instalação via GitHub. A instalação baixa o código; a análise não faz requisições de rede.

Nesta cópia do repositório, execute `node bin/cifuse.js --demo pytest --lang pt-BR` para agrupar duas falhas de teste de um log fictício. Escolha `node`, `pytest`, `go` ou `cargo` após `--demo`, ou omita o nome para usar o exemplo original. Os exemplos funcionam offline, sem instalar as ferramentas simuladas.

```sh
npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 build.log --format json > anterior.json
npx --yes github:brunnojob/cifuse#362f5270d5082f8776ff51dc5aa6316f34d2df89 novo.log --baseline anterior.json --fail-on new
```

Nesta cópia do repositório, `--baseline anterior.json` mostra quantas assinaturas de falha são novas, foram resolvidas ou permanecem inalteradas. Use `--fail-on-new` (equivalente a `--fail-on new`) para que a comparação falhe apenas quando houver assinaturas novas, e não quando uma falha se repetir.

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

Use `node bin/cifuse.js build.log --format junit > report.xml` para painéis de CI. O relatório gera um caso de teste com falha por grupo exibido, com contagens de ocorrências e a primeira localização no log de cada arquivo, sem trechos brutos. A ausência de sinais gera zero casos de teste e não comprova sucesso da compilação.

Com `--repo`, o CIFuse inclui o arquivo e a linha quando consegue verificar o local no código. Os diagnósticos sem verificação ainda aparecem como anotações do job.

Experimente os exemplos de [GitLab CI](examples/.gitlab-ci.yml) e [CircleCI](examples/.circleci/config.yml) em uma cópia local do CIFuse. Ambos usam `npx --offline --package=.` para executar a CLI local com `examples/build.log` e imprimir JSON sem baixar pacotes do registro nem usar uma chave de API. Substitua o caminho de exemplo pelo log do seu job. Em outro repositório, indique em `--package` o caminho para uma cópia local do CIFuse.

Envie os logs de jobs com falha direto do GitHub CLI, sem arquivo temporário:

```sh
gh run view <run-id> --log-failed | node bin/cifuse.js scan - --lang pt-BR
```

O CIFuse mantém as correspondências com assinaturas anteriores para as mesmas linhas de log com prefixo. Se um job ou uma etapa mudou de nome, gere uma nova referência usando o log da execução anterior para fazer uma comparação precisa.

- Agrupa diagnósticos por código ou categoria e depois por arquivo. A contagem inclui todas as ocorrências.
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

Os exemplos fixados são anteriores a estas mudanças. Revise os SHAs antes de adotar. Neste checkout, use `node bin/cifuse.js build.log --local-details --lang pt-BR` em um terminal privado para ver a linha marcada com `>` e seu contexto. Acrescente `--repo .` para ver trechos de código verificados. O modo recusa saída redirecionada, CI e `--format`. A filtragem de credenciais é parcial.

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

## Instalação pelo Marketplace

```yaml
- uses: brunnojob/cifuse@6a38b949f2607b472327631c15b685dff4a6b7e3 # v0.2.1
  with:
    log: build.log
    lang: pt-BR
```

Capture `build.log` no passo de testes antes de executar a Action. Consulte o [guia da Action](docs/ACTION.md) para workflow completo, permissões e outputs. O JSON é salvo em `cifuse-report.json` por padrão. A integração não executa testes nem correções automaticamente.

[Contribua com qualquer valor via Stripe](https://donate.stripe.com/6oU8wQg9k9Hb8809CrfQI01). O apoio é opcional; todas as funcionalidades continuam gratuitas e open source.
