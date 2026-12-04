# Insumos Técnicos para Atualização do TCC — Preço Certo

> Documento gerado a partir do código real do repositório (`ThiagoSanTh/PrecoCerto`, branch `fix/tcc-adequacao`) para apoiar o fechamento das issues documentais `#116`–`#120`, `#123`, `#127`, `#135`–`#137`.

---

## 1. Arquitetura Real (`#116`)
- **Front-end:** Expo / React Native `0.81` + React `19` (Android, iOS e Web publicado na **Vercel**).
- **Back-end:** API REST em **.NET 8** (`Pc.WebApi`, `Pc.Servico`, `Pc.Repositorio`, `Pc.Dominio`, `Pc.Infraestrutura`) com Entity Framework Core, SignalR (chat em tempo real) e Serilog, hospedada no **Railway**.
- **Banco e Storage:** **PostgreSQL** gerenciado no **Supabase** + **Supabase Storage** (bucket `produtos-imagens`, leitura pública e escrita restrita a usuários autenticados no diretório da própria loja — `#125`).
- **Autenticação e Autorização:** JWT + BCrypt (`BcryptPasswordHasher`, work factor 12) implementados na própria API .NET, com fail-fast em produção se `Jwt__Secret` ausente (`#126`). Isolamento entre lojistas validado na API (`Authz.PertenceAsync` + `AutorizacaoPosseTests`), **não** via RLS do PostgreSQL.
- **Módulo Admin:** existe `AdminsController` com login e perfil `Admin` na API.
- **Clima:** integração com **Open-Meteo** (`OpenMeteoClimaProvedor.cs` / `weatherService.js`), não OpenWeatherMap.
- **IA e Busca:** arquitetura híbrida **SQL-first** (`MotorIA` + `MotorPontuacaoIA` de 7 critérios normalizados + `LlmRouterService` Gemini/OpenAI para interpretação/redação; RAG apenas como fallback semântico quando SQL retorna 0 candidatos — `#128`).
- **Testes automatizados:** 22+ arquivos xUnit em `BackEnd/Pc.Servico.Tests/` + suíte `node --test` em `Mobile/src/**/__tests__/*.test.mjs`.

## 2. Algoritmo Multicritério e Geolocalização (`#121`, `#122`)
- **Fórmula real (`MotorPontuacaoIA.cs`):**
  $$\text{Score} = \frac{\sum_{i=1}^{7} c_i \cdot w_i}{\sum w_i}, \quad c_i \in [0, 1]$$
- **7 critérios normalizados:** Preço (invertido com limites robustos IQR), Distância (invertido IQR, neutro `0,5` se ausente), Promoção (`1`/`0`), Disponibilidade (`1`/`0`), Avaliação (`(nota - 1) / 4`, neutro `0,5`), Entrega (distância invertida se necessária, neutro `0,5`), Conveniência (`(Disponibilidade + Distância) / 2`).
- **Regras contextuais:** `RegraEconomizar`, `RegraUrgencia` (urgência extraída de texto livre por `ExtratorEntidadesIA`), `RegraChuva` (isoladamente inverte ranking para loja mais próxima — validado em `MotorIAEvolucaoTests.cs`).
- **Distância e tempo (`Mobile/src/utils/geo.js`):** Haversine (`R = 6371 km`, linha reta — limitação documentada devido à lagoa de Saquarema). Tempo estimado por velocidade média urbana: `<= 1,6 km` a pé (~4,5 km/h); `> 1,6 km` de carro (~25 km/h).

## 3. Segurança e LGPD (`#125`, `#126`, `#127`)
- **`.env` no front-end:** variáveis `EXPO_PUBLIC_*` são embutidas no bundle público (apenas URLs e chave `anon` pública do Supabase; nenhuma chave privada fica no front-end).
- **SQL Injection vs XSS:** parametrização do EF Core previne **SQL Injection** (não XSS).
- **Portabilidade (Art. 18 LGPD):** exportação do catálogo do lojista em CSV (`GET /api/CatalogoCsv/exportar`, `#130`) e importação em lote com deduplicação por EAN (`POST /api/CatalogoCsv/importar`, `#129`).
- **Inventário de dados pessoais (Quadro 8):** conta (nome, e-mail, senha hash BCrypt), localização (em memória/sessão para cálculo de distância), histórico de pesquisas (`HistoricoPesquisa`), mensagens de chat (`Mensagem`, `Conversa`), favoritos (`Favorito`), avaliações (`Avaliacao`).

## 4. Escopo MVP e Custos (`#132`, `#134`, `#135`)
- **Código de barras (`#134`):** campo `CodigoBarras` (EAN) existe no banco e na UI (entrada manual) e é usado como chave de deduplicação na importação CSV; leitura por scanner físico fica como trabalho futuro.
- **Painel BI (`#132`):** painel próprio (`MerchantDashboardScreen`), não Power BI da Microsoft; incluir nos requisitos do TCC.
- **Orçamento (`#135`):** substituir Hostinger/Google Play (ou marcar como previsão futura) por Vercel (web), Railway (API), Supabase (DB/Storage) e APIs de LLM (Gemini/OpenAI).
- **Benchmark RNF05 (`#124`):** executado em `2026-12-04T01:59:55Z` contra produção (`https://precocerto-production-a8da.up.railway.app`), 20 execuções + 3 warmup, Node `v24.14.1` (Windows x64, 12 CPUs) — todas as rotas abaixo de 0,9 s (p95 < 853 ms, atendendo RNF05 < 3 s):

| Cenário | HTTP | n | Min (ms) | Média (ms) | p50 (ms) | p95 (ms) | Max (ms) | Desvio (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Health Check | 200 | 20 | 322,8 | 521,4 | 499,2 | 708,4 | 742,2 | 123,3 |
| Feed de Ofertas (página 1) | 200 | 20 | 610,5 | 736,8 | 711,9 | 852,9 | 878,3 | 68,4 |
| Listagem de Lojas | 200 | 20 | 596,1 | 713,6 | 709,0 | 808,9 | 813,6 | 56,5 |
| Busca de Produtos (arroz) | 200 | 20 | 622,7 | 685,0 | 664,4 | 798,5 | 854,5 | 58,4 |
