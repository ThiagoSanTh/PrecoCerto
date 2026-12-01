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

## 6. Critérios de Aceite de PR
- Código implementado e escopo estrito respeitado.
- Testes novos e existentes aprovados com saída/evidência comprovada.
- Bugs corrigidos com ciclo Red-Green e cobertura.
- `rules.md` atualizado com lições aprendidas.
- Grafo atualizado via `graphify update .`.
- Relatório de conclusão emitido com pendências/limitações de ambiente documentadas.
