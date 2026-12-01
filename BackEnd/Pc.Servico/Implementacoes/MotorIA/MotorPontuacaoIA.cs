using Pc.Repositorio.Comum;
using Pc.Servico.Implementacoes;
using Pc.Servico.Interfaces.MotorIA;
using Pc.Servico.Modelos.MotorIA;

namespace Pc.Servico.Implementacoes.MotorIA
{
    /// <summary>
    /// Equação Contextual Multicritério (PFC Seção 4.5.4):
    /// S = (P * wp) + (D * fc * wd)
    /// Menor S = melhor posição no ranking.
    /// - Baixa urgência: wp = 0.7, wd = 0.3
    /// - Alta urgência: wp = 0.3, wd = 0.7
    /// - Clima estável: fc = 1.0 | Chuva: fc = 2.0
    /// </summary>
    public class MotorPontuacaoIA : IMotorPontuacaoIA
    {
        public const decimal PesoPrecoBaixaUrgencia = 0.7m;
        public const decimal PesoDistanciaBaixaUrgencia = 0.3m;
        public const decimal PesoPrecoAltaUrgencia = 0.3m;
        public const decimal PesoDistanciaAltaUrgencia = 0.7m;
        public const decimal FatorClimaEstavel = 1.0m;
        public const decimal FatorClimaChuva = 2.0m;

        public static (decimal Wp, decimal Wd) ObterPesosUrgencia(bool urgenciaAlta) =>
            urgenciaAlta
                ? (PesoPrecoAltaUrgencia, PesoDistanciaAltaUrgencia)
                : (PesoPrecoBaixaUrgencia, PesoDistanciaBaixaUrgencia);

        public static decimal ObterFatorClimatico(bool? chuva, int? codigoClimaWmo = null, decimal? precipitacaoMm = null) =>
            (chuva == true || ClimaWmo.DetectarChuva(codigoClimaWmo, precipitacaoMm))
                ? FatorClimaChuva
                : FatorClimaEstavel;

        public static decimal ObterFatorClimatico(ContextoIA? contexto) =>
            contexto is null
                ? FatorClimaEstavel
                : ObterFatorClimatico(contexto.Chuva, contexto.CodigoClimaWmo, contexto.PrecipitacaoMm);

        public static bool CoordenadasValidas(decimal? lat, decimal? lon) =>
            lat.HasValue && lon.HasValue
            && lat.Value is >= -90m and <= 90m
            && lon.Value is >= -180m and <= 180m;

        public static bool CoordenadasValidas(double? lat, double? lon) =>
            lat.HasValue && lon.HasValue
            && !double.IsNaN(lat.Value) && !double.IsInfinity(lat.Value)
            && !double.IsNaN(lon.Value) && !double.IsInfinity(lon.Value)
            && lat.Value is >= -90.0 and <= 90.0
            && lon.Value is >= -180.0 and <= 180.0;

        /// <summary>
        /// Calcula a distância Haversine em km quando coordenadas do consumidor e da loja são válidas;
        /// caso contrário usa a distância real pré-informada (>= 0) ou null sem gerar distância artificial.
        /// </summary>
        public static decimal? ResolverDistanciaKm(
            double? latConsumidor,
            double? lonConsumidor,
            decimal? latLoja,
            decimal? lonLoja,
            decimal? distanciaPreCalculadaKm)
        {
            if (CoordenadasValidas(latConsumidor, lonConsumidor) && CoordenadasValidas(latLoja, lonLoja))
            {
                return GeoHelper.CalcularDistanciaKm(
                    (decimal)latConsumidor!.Value,
                    (decimal)lonConsumidor!.Value,
                    latLoja!.Value,
                    lonLoja!.Value);
            }

            if ((latConsumidor.HasValue || lonConsumidor.HasValue) && !CoordenadasValidas(latConsumidor, lonConsumidor))
                return null;

            if ((latLoja.HasValue || lonLoja.HasValue) && !CoordenadasValidas(latLoja, lonLoja))
                return null;

            if (distanciaPreCalculadaKm.HasValue && distanciaPreCalculadaKm.Value >= 0m)
                return distanciaPreCalculadaKm.Value;

            return null;
        }

        /// <summary>
        /// Calcula S = (P * wp) + (D * fc * wd) com precisão decimal exata (arredondado a 2 casas decimais).
        /// </summary>
        public static decimal CalcularScoreContextual(
            decimal preco,
            decimal? distanciaKm,
            bool urgenciaAlta,
            bool chuva)
        {
            var (wp, wd) = ObterPesosUrgencia(urgenciaAlta);
            var fc = chuva ? FatorClimaChuva : FatorClimaEstavel;
            var p = preco > 0m ? preco : 0m;
            var d = distanciaKm is >= 0m ? distanciaKm.Value : 0m;
            var score = (p * wp) + (d * fc * wd);
            return Math.Round(score, 2, MidpointRounding.AwayFromZero);
        }

        public void Pontuar(ContextoIA contexto)
        {
            var candidatos = contexto.Candidatos;
            if (candidatos.Count == 0)
                return;

            var precos = candidatos.Where(c => c.Preco.HasValue).Select(c => c.Preco!.Value).ToList();
            var (precoMin, precoMax) = CalcularLimitesRobusto(precos);

            var chuva = ObterFatorClimatico(contexto) == FatorClimaChuva;

            foreach (var c in candidatos)
            {
                c.DistanciaKm = ResolverDistanciaKm(
                    contexto.Latitude,
                    contexto.Longitude,
                    c.LatitudeLoja,
                    c.LongitudeLoja,
                    c.DistanciaKm);

                var scoreDec = CalcularScoreContextual(
                    c.Preco ?? 0m,
                    c.DistanciaKm,
                    contexto.UrgenciaAlta,
                    chuva);

                c.ScoreContextual = scoreDec;
                c.Score = (double)scoreDec;
            }

            var dists = candidatos.Where(c => c.DistanciaKm.HasValue).Select(c => c.DistanciaKm!.Value).ToList();
            var (distMin, distMax) = CalcularLimitesRobusto(dists);

            foreach (var c in candidatos)
            {
                var crit = new CriteriosNormalizadosIA
                {
                    Preco = NormalizarInvertido(c.Preco, precoMin, precoMax),
                    Distancia = c.DistanciaKm.HasValue
                        ? NormalizarInvertido(c.DistanciaKm, distMin, distMax)
                        : 0.5,
                    Promocao = c.EmPromocao ? 1.0 : 0.0,
                    Disponibilidade = c.Disponivel ? 1.0 : 0.0,
                    Avaliacao = c.MediaAvaliacao.HasValue
                        ? Math.Clamp((c.MediaAvaliacao.Value - 1.0) / 4.0, 0, 1)
                        : 0.5,
                    Entrega = contexto.NecessitaEntrega && c.DistanciaKm.HasValue
                        ? NormalizarInvertido(c.DistanciaKm, distMin, distMax)
                        : 0.5,
                    Conveniencia = 0.5
                };
                crit.Conveniencia = (crit.Disponibilidade + crit.Distancia) / 2.0;
                c.Criterios = crit;
                c.Motivos = MontarMotivos(c, contexto);
            }

            // Menor Score (S) = melhor posição no ranking (PFC 4.5.4).
            // Desempate determinístico: menor preço, depois menor distância.
            contexto.Candidatos = candidatos
                .OrderBy(x => x.ScoreContextual)
                .ThenBy(x => x.Preco ?? decimal.MaxValue)
                .ThenBy(x => x.DistanciaKm ?? decimal.MaxValue)
                .ToList();
        }

        private static (decimal Min, decimal Max) CalcularLimitesRobusto(List<decimal> valores)
        {
            if (valores.Count == 0) return (0m, 0m);
            var ordenados = valores.OrderBy(v => v).ToList();
            var minAbs = ordenados[0];
            var maxAbs = ordenados[^1];
            if (ordenados.Count < 4) return (minAbs, maxAbs);

            var q1 = ordenados[ordenados.Count / 4];
            var q3 = ordenados[(3 * (ordenados.Count - 1)) / 4];
            var iqr = q3 - q1;
            var min = Math.Max(minAbs, q1 - 1.5m * iqr);
            var max = Math.Min(maxAbs, q3 + 1.5m * iqr);
            return (min, max);
        }

        private static double NormalizarInvertido(decimal? valor, decimal min, decimal max)
        {
            if (valor is null) return 0.5;
            if (valor.Value <= min) return 1.0;
            if (valor.Value >= max) return 0.0;
            var amplitude = (double)(max - min);
            if (amplitude <= 0) return 1.0;
            var n = (double)(valor.Value - min) / amplitude;
            return Math.Clamp(1.0 - n, 0.0, 1.0);
        }

        private static List<string> MontarMotivos(CandidatoIA c, ContextoIA ctx)
        {
            var motivos = new List<string>(c.Motivos);
            if (c.Preco.HasValue)
                motivos.Add($"preço R$ {c.Preco.Value:0.00}");
            if (c.DistanciaKm.HasValue)
                motivos.Add($"distância ~{c.DistanciaKm.Value:0.#} km");
            if (c.EmPromocao)
                motivos.Add("promoção ativa");
            if (c.MediaAvaliacao.HasValue && c.QuantidadeAvaliacoes > 0)
                motivos.Add($"avaliação {c.MediaAvaliacao.Value:0.0}/5");
            if (ctx.NecessitaEntrega)
                motivos.Add("preferência por não se deslocar (entrega não cadastrada no catálogo)");
            return motivos;
        }
    }
}
