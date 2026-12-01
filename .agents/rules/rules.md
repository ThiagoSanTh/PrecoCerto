# Protocolo Obrigatório de Desenvolvimento e Testes

Aplicável a todos os PRs e alterações no Preço Certo.

## 1. Análise Estrutural Pré-Implementação
- Consultar Graphify (`query_graph` / `graphify query`).
- Avaliar grafo de dependências e componentes afetados.
- Identificar suíte de testes existente antes de alterar código.
- Escopo cirúrgico: zero modificações fora do escopo. Proibida auditoria generalizada desnecessária.

## 2. Padrões Operacionais
- Voz e concisão: Caveman Ultra.
- Engenharia: Ponytail Ultra (menor diff funcional, zero over-engineering).
- Orquestração: `/swarm` para distribuição entre implementação, testes independentes e validação.

## 3. Testes Independentes Obrigatórios
- Agente de teste distinto do agente de implementação.
- Validar testes existentes e criar novos cobrindo cenários positivos, negativos e extremos.
- Proteger contra regressões nos componentes adjacentes afetados.
- Evidências concretas de execução obrigatórias (proibido aprovar sem logs/saída de teste).

## 4. Ciclo Red-Green para Tratamento de Bugs
1. Reproduzir falha.
2. Criar teste automatizado que falha reproduzindo o bug exato (RED).
3. Confirmar falha.
4. Aplicar correção pontual.
5. Executar teste e validar sucesso (GREEN).
6. Rodar regressão da suíte afetada.
- Proibida correção sem teste de regressão correspondente.

## 5. Registro e Manutenção de Regras (`rules.md`)
Sempre que um bug ou comportamento incorreto for corrigido, registrar nesta seção:
- **Descrição do Bug:**
- **Cenário de Falha:**
- **Regra Antirrecorrência:**
- **Teste Automatizado:**
- **Módulo/Arquivo Afetado:**

### 5.1. Quebra de compilação em `SecurityHardeningTests.cs` após refatoração de namespaces do MotorIA
- **Descrição do Bug:** `SecurityHardeningTests.cs` referenciava `LlmRouterService` sem a diretiva `using Pc.Servico.Implementacoes.MotorIA;`, quebrando a compilação do projeto `Pc.Servico.Tests` (`CS0246`).
- **Cenário de Falha:** Execução de `dotnet test` falhava no build ao compilar `SecurityHardeningTests.cs` (linhas 234 e 237).
- **Regra Antirrecorrência:** Sempre compilar e executar o projeto `Pc.Servico.Tests` completo após merges ou movimentações/renomeações de classes em `Pc.Servico.Implementacoes.MotorIA`.
- **Teste Automatizado:** `BackEnd/Pc.Servico.Tests/MotorIA/MotorRecomendacaoContextualPr01Tests.cs` + build completo de `Pc.Servico.Tests.csproj`.
- **Módulo/Arquivo Afetado:** `BackEnd/Pc.Servico.Tests/SecurityHardeningTests.cs`.

### 5.2. Assistente IA conversacional exposto como funcionalidade principal e acoplado semanticamente ao motor de recomendação contextual (PR 01)
- **Descrição do Bug:** O motor determinístico multicritério chamava-se `MotorRecomendacaoIA`/`IMotorRecomendacaoIA` e a interface Mobile expunha a tab/atalho "Assistente IA", chamada a `iaService` no painel lojista e textos promocionais ("Assistente com IA que monta sua lista"), conflitando com a arquitetura do PFC de recomendação contextual determinística sem LLM.
- **Cenário de Falha:** Navegação de cliente/lojista exibia aba `IA`, deep link `/ia` abria o assistente em `Home`, `AuthSplitLayout` prometia "IA que monta sua lista" e `MerchantDashboardScreen` importava `iaService`.
- **Regra Antirrecorrência:** O motor de recomendação contextual deve permanecer isolado de LLM/assistente sob `IMotorRecomendacaoContextual`/`MotorRecomendacaoContextual`, e nenhuma tela principal de cliente/lojista pode exibir tab, deep link `/ia`, `navigate('IA'|'AiChat')` (exceto diagnóstico restrito a `admin`) ou textos promocionais de recomendação por IA.
- **Teste Automatizado:** `BackEnd/Pc.Servico.Tests/MotorIA/MotorRecomendacaoContextualPr01Tests.cs`, `Mobile/src/utils/__tests__/pr01SemAssistenteNavegacao.test.mjs`, `Mobile/src/navigation/__tests__/linking.test.mjs` e `Mobile/e2e/pr01-sem-assistente.spec.mjs`.
- **Módulo/Arquivo Afetado:** `BackEnd/Pc.Servico/Implementacoes/MotorIA/MotorRecomendacaoContextual.cs`, `BackEnd/Pc.Servico/Interfaces/MotorIA/IMotorIA.cs`, `Mobile/src/navigation/*`, `Mobile/src/components/CustomTabBar.js`, `Mobile/src/components/ui/AuthSplitLayout.js`, `Mobile/src/screens/store/MerchantDashboardScreen.js`, `Mobile/src/screens/user/ProfileScreen.js`.

### 5.3. Desalinhamento da fórmula de pontuação com a equação multicritério da Seção 4.5.4 do PFC (PR 02)
- **Descrição do Bug:** `MotorPontuacaoIA` no BackEnd usava normalização min-max invertida (0..1, maior = melhor) e `insights.js` no Mobile ordenava apenas por preço bruto ou distância bruta, divergindo da equação oficial do PFC 4.5.4 `S = (P * wp) + (D * fc * wd)` (menor `S` = melhor posição).
- **Cenário de Falha:** Para Oferta A (`P=50.00, D=4.0 km`) e Oferta B (`P=54.00, D=0.8 km`), o sistema não produzia os scores exatos do PFC (Cenário 1 Estável/Baixa: `A=36.20` 1º, `B=38.04` 2º; Cenário 2 Chuva/Alta: `B=17.32` 1º, `A=20.60` 2º) nem isolava estritamente ofertas ativas, com estoque positivo e do mesmo produto.
- **Regra Antirrecorrência:** Todo cálculo de recomendação contextual (BackEnd e Mobile) deve aplicar `S = (P * wp) + (D * fc * wd)` com aritmética decimal exata (2 casas), `wp/wd` por urgência (`baixa: 0.7/0.3`, `alta: 0.3/0.7`), `fc` por clima (`estável: 1.0`, `chuva: 2.0`), distância Haversine (`R=6371 km`, sem distância artificial quando coordenadas ausentes/inválidas), elegibilidade estrita (`Disponivel`, `Preco > 0`, `QuantidadeEstoque > 0`), isolamento de ofertas do mesmo produto e ordenação crescente pelo menor `S`.
- **Teste Automatizado:** `BackEnd/Pc.Servico.Tests/MotorIA/MotorRecomendacaoPfc454Tests.cs` e `Mobile/src/utils/__tests__/motorRecomendacaoPfc454.test.mjs`.
- **Módulo/Arquivo Afetado:** `BackEnd/Pc.Servico/Implementacoes/MotorIA/MotorPontuacaoIA.cs`, `BackEnd/Pc.Servico/Implementacoes/MotorIA/MotorRecomendacaoContextual.cs`, `BackEnd/Pc.Servico/Implementacoes/ClimaWmo.cs`, `Mobile/src/utils/insights.js`, `Mobile/src/utils/geo.js`, `Mobile/src/screens/catalog/SearchScreen.js`.

### 5.4. Import estático de `expo-location` em `locationService.js` e payload bruto em `buildLojasMapHtml` (PR 03 — Ciclo RED -> GREEN)
- **Descrição do Bug:** 1) `import * as Location from 'expo-location'` no topo de `locationService.js` falhava no Node test runner (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` em `expo-modules-core/src/index.ts`); 2) `buildLojasMapHtml` e `buildLeafletMapHtml` esperavam apenas dados pré-calculados por `prepararDadosMapa*`, ignorando `view.center = [-22.9329, -42.5114]` quando chamados diretamente com `{ lojas, localizacaoCliente }`; 3) ausência de fallback manual por bairros de Saquarema e sanitização de GPS antes de `AsyncStorage.setItem` em `AuthContext.js`.
- **Cenário de Falha:** Importar `locationService.js` em `geolocalizacaoFallbackPr03.test.mjs` quebrava o runner Node v24; negar GPS não oferecia catálogo manual de bairros de Saquarema; `AuthContext` podia persistir `latitudeAtual`/`longitudeAtual` no `AsyncStorage`.
- **Regra Antirrecorrência:** Módulos de serviço testados em Node (`locationService.js`) devem carregar pacotes nativos Expo com TypeScript interno (`expo-location`) sob demanda via `await import('expo-location')` ou injeção `locationProvider`; falhas de GPS (`permission_denied`, `unavailable`, `timeout`, `invalid_coords`) nunca devem bloquear a busca e devem oferecer fallback manual de bairros de Saquarema (`-22.9329, -42.5114, zoom 13`); coordenadas pessoais do consumidor nunca devem ser gravadas em disco (`sanitizarSessaoParaDisco`).
- **Teste Automatizado:** `Mobile/src/utils/__tests__/geolocalizacaoFallbackPr03.test.mjs`.
- **Módulo/Arquivo Afetado:** `Mobile/src/services/locationService.js`, `Mobile/src/utils/mapaUtils.js`, `Mobile/src/utils/leafletMapHtml.js`, `Mobile/src/context/AuthContext.js`, `Mobile/src/screens/catalog/SearchScreen.js`, `Mobile/src/components/LojasMapView.js`, `Mobile/src/components/LojasMapView.web.js`.

### 5.5. Resiliência meteorológica, detecção de precipitação e deduplicação de chamadas (PR 04 — RF16)
- **Descrição do Bug:** A integração meteorológica anterior não detectava chuva por volume de precipitação (`Precipitacao > 0`) ou códigos OpenWeatherMap (`200..232, 300..321, 500..531`), não deduplicava chamadas concorrentes em voo para a mesma coordenada, não classificava explicitamente `timeout`, `cota-excedida` (429), `erro-http` e `resposta-invalida` no Mobile e não possuía método resiliente sem exceção para o motor contextual no BackEnd.
- **Cenário de Falha:** Timeout, erro HTTP 5xx, limite de cota 429, falha de rede ou payload malformado na consulta climática podiam gerar chamadas repetidas ou propagar exceção sem aplicar explicitamente o fator neutro `fc = 1,0` no ranking contextual.
- **Regra Antirrecorrência:** A integração meteorológica (BackEnd `ClimaServico`/`ClimaWmo`/`OpenMeteoClimaProvedor` e Mobile `weatherService.js`/`insights.js`) deve ser única (sem duplicar provedores), detectar chuva por código (WMO + OWM) ou `precipitacao > 0` (`fc = 2,0`), aplicar fallback neutro `fc = 1,0` sem bloquear a busca em qualquer indisponibilidade (`timeout`, `429`, `erro-http`, `offline`, `resposta-invalida`), deduplicar requisições concorrentes com cache + cooldown e nunca expor chaves privadas de API no Mobile ou na resposta de `WeatherController`.
- **Teste Automatizado:** `BackEnd/Pc.Servico.Tests/ClimaIntegracaoPr04Tests.cs` e `Mobile/src/utils/__tests__/climaIntegracaoPr04.test.mjs`.
- **Módulo/Arquivo Afetado:** `BackEnd/Pc.Servico/Implementacoes/ClimaWmo.cs`, `BackEnd/Pc.Servico/Implementacoes/ClimaServico.cs`, `BackEnd/Pc.Servico/Implementacoes/OpenMeteoClimaProvedor.cs`, `BackEnd/Pc.Servico/Modelos/ClimaResposta.cs`, `BackEnd/Pc.Servico/Implementacoes/MotorIA/MotorPontuacaoIA.cs`, `Mobile/src/services/weatherService.js`, `Mobile/src/utils/insights.js`, `Mobile/src/screens/catalog/SearchScreen.js`, `Mobile/src/components/feed/WeatherCard.js`.

## 6. Critérios de Aceite de PR
- Código implementado e escopo estrito respeitado.
- Testes novos e existentes aprovados com saída/evidência comprovada.
- Bugs corrigidos com ciclo Red-Green e cobertura.
- `rules.md` atualizado com lições aprendidas.
- Grafo atualizado via `graphify update .`.
- Relatório de conclusão emitido com pendências/limitações de ambiente documentadas.
- **Pull Request no GitHub obrigatório ao concluir cada prompt:** criar branch dedicada, fazer push para `origin` e abrir Pull Request no GitHub descrevendo detalhadamente o objetivo, o que foi implementado, os arquivos alterados e os testes executados.
