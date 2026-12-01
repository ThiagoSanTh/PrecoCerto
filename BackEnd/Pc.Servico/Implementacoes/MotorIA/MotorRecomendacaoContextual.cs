using Pc.Dominio.Enums.MotorIA;
using Pc.Servico.Implementacoes.IA;
using Pc.Servico.Interfaces.MotorIA;
using Pc.Servico.Modelos.MotorIA;

namespace Pc.Servico.Implementacoes.MotorIA
{
    /// <summary>
    /// Recomendação contextual multicritério determinística (PFC Seção 4.5.4: S = P*wp + D*fc*wd). Sem LLM.
    /// Independente do assistente conversacional; apenas compartilha o modelo ContextoIA do pipeline.
    /// </summary>
    public class MotorRecomendacaoContextual : IMotorRecomendacaoContextual
    {
        private readonly IMotorPontuacaoIA _pontuacao;

        public MotorRecomendacaoContextual(IMotorPontuacaoIA pontuacao)
        {
            _pontuacao = pontuacao;
        }

        public DecisaoIA Recomendar(ContextoIA contexto)
        {
            var ehBuscaSoDeLoja = contexto.Intencao is IntencaoIA.BuscarLoja
                or IntencaoIA.BuscarLojaMaisProxima
                or IntencaoIA.RecomendarLoja;

            foreach (var c in contexto.Candidatos)
            {
                c.DistanciaKm = MotorPontuacaoIA.ResolverDistanciaKm(
                    contexto.Latitude,
                    contexto.Longitude,
                    c.LatitudeLoja,
                    c.LongitudeLoja,
                    c.DistanciaKm);
            }

            var filtrados = contexto.Candidatos
                .Where(c => c.Disponivel)
                .Where(c => !c.QuantidadeEstoque.HasValue || c.QuantidadeEstoque.Value > 0)
                .Where(c => ehBuscaSoDeLoja ? (c.Preco is null || c.Preco > 0m) : (c.Preco is > 0m))
                .Where(c => !contexto.OrcamentoMax.HasValue || (c.Preco is not null && c.Preco <= contexto.OrcamentoMax))
                .Where(c => !contexto.DistanciaMaxKm.HasValue || (c.DistanciaKm is not null && c.DistanciaKm <= contexto.DistanciaMaxKm))
                .ToList();

            contexto.Candidatos = FiltrarMesmoProduto(filtrados, contexto);

            _pontuacao.Pontuar(contexto);

            var ranking = contexto.Candidatos.Take(5).ToList();
            var melhor = ranking.FirstOrDefault();

            var decisao = new DecisaoIA
            {
                Melhor = melhor,
                Ranking = ranking,
                RegrasAplicadas = contexto.RegrasAplicadas.ToList(),
                Confianca = CalcularConfianca(contexto, melhor),
                Motivos = melhor?.Motivos.ToList() ?? new List<string> { "Sem resultados suficientes." },
                DadosUtilizadosResumo = $"candidatos={contexto.Candidatos.Count};rag={contexto.UsouRag}"
            };

            contexto.Decisao = decisao;
            contexto.NivelConfianca = decisao.Confianca;
            return decisao;
        }

        private static List<CandidatoIA> FiltrarMesmoProduto(List<CandidatoIA> candidatos, ContextoIA contexto)
        {
            if (candidatos.Count <= 1)
                return candidatos;

            if (contexto.Intencao is IntencaoIA.MontarCesta
                or IntencaoIA.RecomendarPorOcasiao
                or IntencaoIA.AnalisarConcorrenciaLojista
                or IntencaoIA.ProdutosDaLoja
                or IntencaoIA.BuscarLoja
                or IntencaoIA.BuscarLojaMaisProxima
                or IntencaoIA.RecomendarLoja)
            {
                return candidatos;
            }

            static string? ChaveProduto(CandidatoIA c)
            {
                if (!string.IsNullOrWhiteSpace(c.NomeProduto))
                    return TextoNormalizador.Normalizar(c.NomeProduto);
                return null;
            }

            var comNome = candidatos.Where(c => !string.IsNullOrWhiteSpace(c.NomeProduto)).ToList();
            if (comNome.Count > 0)
            {
                var termoAlvo = !string.IsNullOrWhiteSpace(contexto.ProdutoTermo)
                    ? TextoNormalizador.Normalizar(contexto.ProdutoTermo)
                    : null;

                if (!string.IsNullOrWhiteSpace(termoAlvo))
                {
                    var batemTermo = candidatos
                        .Where(c =>
                        {
                            var chave = ChaveProduto(c);
                            if (chave is null)
                                return TextoNormalizador.Normalizar(c.Titulo).Contains(termoAlvo, StringComparison.Ordinal);
                            return chave.Equals(termoAlvo, StringComparison.Ordinal)
                                   || chave.Contains(termoAlvo, StringComparison.Ordinal)
                                   || termoAlvo.Contains(chave, StringComparison.Ordinal);
                        })
                        .ToList();

                    if (batemTermo.Count > 0)
                    {
                        var chavesDistintas = batemTermo
                            .Select(ChaveProduto)
                            .Where(k => k is not null)
                            .Distinct(StringComparer.Ordinal)
                            .ToList();

                        if (chavesDistintas.Count <= 1)
                            return batemTermo;

                        var chavePrincipal = chavesDistintas
                            .OrderByDescending(k => k!.Equals(termoAlvo, StringComparison.Ordinal))
                            .ThenBy(k => k!.Length)
                            .First();

                        return batemTermo.Where(c => ChaveProduto(c) == chavePrincipal).ToList();
                    }
                }

                var primeiraChave = ChaveProduto(comNome[0]);
                return candidatos
                    .Where(c => ChaveProduto(c) is null || ChaveProduto(c) == primeiraChave)
                    .ToList();
            }

            var comId = candidatos.Where(c => c.ProdutoId.HasValue && c.ProdutoId.Value != Guid.Empty).ToList();
            if (comId.Count > 0)
            {
                var idsDistintos = comId.Select(c => c.ProdutoId!.Value).Distinct().ToList();
                if (idsDistintos.Count > 1 && candidatos.All(c => string.IsNullOrWhiteSpace(c.Titulo) || !c.Titulo.Contains('-', StringComparison.Ordinal)))
                {
                    var idAlvo = idsDistintos[0];
                    return candidatos.Where(c => !c.ProdutoId.HasValue || c.ProdutoId.Value == idAlvo).ToList();
                }
            }

            return candidatos;
        }

        private static double CalcularConfianca(ContextoIA ctx, CandidatoIA? melhor)
        {
            double pts = 0;
            const double max = 6;
            if (ctx.Intencao is not IntencaoIA.NaoEntendida and not IntencaoIA.ForaDoDominio)
                pts += 1;
            if (!string.IsNullOrWhiteSpace(ctx.ProdutoTermo) || !string.IsNullOrWhiteSpace(ctx.LojaTermo))
                pts += 1;
            if (melhor is not null) pts += 1;
            if (ctx.Latitude is not null && ctx.Longitude is not null) pts += 1;
            if (ctx.ClimaDisponivel) pts += 1;
            if (ctx.UsouRag && ctx.ResultadosRag > 0) pts += 1;
            return Math.Round(pts / max, 2);
        }
    }
}
