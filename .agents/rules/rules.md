# Protocolo ObrigatÃ³rio de Desenvolvimento e Testes

AplicÃ¡vel a todos os PRs e alteraÃ§Ãµes no PreÃ§o Certo.

## 1. AnÃ¡lise Estrutural PrÃ©-ImplementaÃ§Ã£o
- Consultar Graphify (`query_graph` / `graphify query`).
- Avaliar grafo de dependÃªncias e componentes afetados.
- Identificar suÃ­te de testes existente antes de alterar cÃ³digo.
- Escopo cirÃºrgico: zero modificaÃ§Ãµes fora do escopo. Proibida auditoria generalizada desnecessÃ¡ria.

## 2. PadrÃµes Operacionais
- Voz e concisÃ£o: Caveman Ultra.
- Engenharia: Ponytail Ultra (menor diff funcional, zero over-engineering).
- OrquestraÃ§Ã£o: `/swarm` para distribuiÃ§Ã£o entre implementaÃ§Ã£o, testes independentes e validaÃ§Ã£o.

## 3. Testes Independentes ObrigatÃ³rios
- Agente de teste distinto do agente de implementaÃ§Ã£o.
- Validar testes existentes e criar novos cobrindo cenÃ¡rios positivos, negativos e extremos.
- Proteger contra regressÃµes nos componentes adjacentes afetados.
- EvidÃªncias concretas de execuÃ§Ã£o obrigatÃ³rias (proibido aprovar sem logs/saÃ­da de teste).

## 4. Ciclo Red-Green para Tratamento de Bugs
1. Reproduzir falha.
2. Criar teste automatizado que falha reproduzindo o bug exato (RED).
3. Confirmar falha.
4. Aplicar correÃ§Ã£o pontual.
5. Executar teste e validar sucesso (GREEN).
6. Rodar regressÃ£o da suÃ­te afetada.
- Proibida correÃ§Ã£o sem teste de regressÃ£o correspondente.

## 5. Registro e ManutenÃ§Ã£o de Regras (`rules.md`)
Sempre que um bug ou comportamento incorreto for corrigido, registrar nesta seÃ§Ã£o:
- **DescriÃ§Ã£o do Bug:**
- **CenÃ¡rio de Falha:**
- **Regra AntirrecorrÃªncia:**
- **Teste Automatizado:**
- **MÃ³dulo/Arquivo Afetado:**

### 5.1. Quebra de compilaÃ§Ã£o em `SecurityHardeningTests.cs` apÃ³s refatoraÃ§Ã£o de namespaces do MotorIA
- **DescriÃ§Ã£o do Bug:** `SecurityHardeningTests.cs` referenciava `LlmRouterService` sem a diretiva `using Pc.Servico.Implementacoes.MotorIA;`, quebrando a compilaÃ§Ã£o do projeto `Pc.Servico.Tests` (`CS0246`).
- **CenÃ¡rio de Falha:** ExecuÃ§Ã£o de `dotnet test` falhava no build ao compilar `SecurityHardeningTests.cs` (linhas 234 e 237).
- **Regra AntirrecorrÃªncia:** Sempre compilar e executar o projeto `Pc.Servico.Tests` completo apÃ³s merges ou movimentaÃ§Ãµes/renomeaÃ§Ãµes de classes em `Pc.Servico.Implementacoes.MotorIA`.
- **Teste Automatizado:** `BackEnd/Pc.Servico.Tests/MotorIA/MotorRecomendacaoContextualPr01Tests.cs` + build completo de `Pc.Servico.Tests.csproj`.
- **MÃ³dulo/Arquivo Afetado:** `BackEnd/Pc.Servico.Tests/SecurityHardeningTests.cs`.

### 5.2. Assistente IA conversacional exposto como funcionalidade principal e acoplado semanticamente ao motor de recomendaÃ§Ã£o contextual (PR 01)
- **DescriÃ§Ã£o do Bug:** O motor determinÃ­stico multicritÃ©rio chamava-se `MotorRecomendacaoIA`/`IMotorRecomendacaoIA` e a interface Mobile expunha a tab/atalho "Assistente IA", chamada a `iaService` no painel lojista e textos promocionais ("Assistente com IA que monta sua lista"), conflitando com a arquitetura do PFC de recomendaÃ§Ã£o contextual determinÃ­stica sem LLM.
- **CenÃ¡rio de Falha:** NavegaÃ§Ã£o de cliente/lojista exibia aba `IA`, deep link `/ia` abria o assistente em `Home`, `AuthSplitLayout` prometia "IA que monta sua lista" e `MerchantDashboardScreen` importava `iaService`.
- **Regra AntirrecorrÃªncia:** O motor de recomendaÃ§Ã£o contextual deve permanecer isolado de LLM/assistente sob `IMotorRecomendacaoContextual`/`MotorRecomendacaoContextual`, e nenhuma tela principal de cliente/lojista pode exibir tab, deep link `/ia`, `navigate('IA'|'AiChat')` (exceto diagnÃ³stico restrito a `admin`) ou textos promocionais de recomendaÃ§Ã£o por IA.
- **Teste Automatizado:** `BackEnd/Pc.Servico.Tests/MotorIA/MotorRecomendacaoContextualPr01Tests.cs`, `Mobile/src/utils/__tests__/pr01SemAssistenteNavegacao.test.mjs`, `Mobile/src/navigation/__tests__/linking.test.mjs` e `Mobile/e2e/pr01-sem-assistente.spec.mjs`.
- **MÃ³dulo/Arquivo Afetado:** `BackEnd/Pc.Servico/Implementacoes/MotorIA/MotorRecomendacaoContextual.cs`, `BackEnd/Pc.Servico/Interfaces/MotorIA/IMotorIA.cs`, `Mobile/src/navigation/*`, `Mobile/src/components/CustomTabBar.js`, `Mobile/src/components/ui/AuthSplitLayout.js`, `Mobile/src/screens/store/MerchantDashboardScreen.js`, `Mobile/src/screens/user/ProfileScreen.js`.


## 6. CritÃ©rios de Aceite de PR
- CÃ³digo implementado e escopo estrito respeitado.
- Testes novos e existentes aprovados com saÃ­da/evidÃªncia comprovada.
- Bugs corrigidos com ciclo Red-Green e cobertura.
- `rules.md` atualizado com liÃ§Ãµes aprendidas.
- Grafo atualizado via `graphify update .`.
- RelatÃ³rio de conclusÃ£o emitido com pendÃªncias/limitaÃ§Ãµes de ambiente documentadas.
