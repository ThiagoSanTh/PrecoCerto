using Pc.Dominio.Enums.MotorIA;
using Pc.Repositorio.Comum;
using Pc.Servico.Implementacoes;
using Pc.Servico.Implementacoes.MotorIA;
using Pc.Servico.Modelos.MotorIA;
using Xunit;

namespace Pc.Servico.Tests.MotorIA
{
    /// <summary>
    /// Suíte matemática independente — Seção 4.5.4 do PFC:
    /// Equação contextual multicritério S = (P * wp) + (D * fc * wd), menor S = 1º lugar.
    /// </summary>
    public class MotorRecomendacaoPfc454Tests
    {
        private readonly MotorRecomendacaoContextual _sut = new(new MotorPontuacaoIA());

        [Fact]
        public void Cenario1_PFC454_ClimaEstavel_BaixaUrgencia_OfertaA_36_20_em_1o_e_OfertaB_38_04_em_2o()
        {
            // PFC 4.5.4 Cenário 1:
            // Clima estável (fc = 1.0), Baixa urgência (wp = 0.7, wd = 0.3)
            // Oferta A: P = 50.00, D = 4.0 km -> S = 50*0.7 + 4*1.0*0.3 = 35.00 + 1.20 = 36.20
            // Oferta B: P = 54.00, D = 0.8 km -> S = 54*0.7 + 0.8*1.0*0.3 = 37.80 + 0.24 = 38.04
            var scoreA = MotorPontuacaoIA.CalcularScoreContextual(50.00m, 4.0m, urgenciaAlta: false, chuva: false);
            var scoreB = MotorPontuacaoIA.CalcularScoreContextual(54.00m, 0.8m, urgenciaAlta: false, chuva: false);
            Assert.Equal(36.20m, scoreA);
            Assert.Equal(38.04m, scoreB);

            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz 5kg",
                UrgenciaAlta = false,
                Chuva = false,
                ClimaDisponivel = true,
                Candidatos =
                {
                    new CandidatoIA
                    {
                        OfertaId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
                        NomeProduto = "Arroz 5kg",
                        Titulo = "Oferta B",
                        Preco = 54.00m,
                        DistanciaKm = 0.8m,
                        Disponivel = true,
                        QuantidadeEstoque = 10
                    },
                    new CandidatoIA
                    {
                        OfertaId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
                        NomeProduto = "Arroz 5kg",
                        Titulo = "Oferta A",
                        Preco = 50.00m,
                        DistanciaKm = 4.0m,
                        Disponivel = true,
                        QuantidadeEstoque = 15
                    }
                }
            };

            var decisao = _sut.Recomendar(ctx);

            Assert.Equal(2, decisao.Ranking.Count);
            Assert.Equal("Oferta A", decisao.Melhor?.Titulo);
            Assert.Equal("Oferta A", decisao.Ranking[0].Titulo);
            Assert.Equal(36.20m, decisao.Ranking[0].ScoreContextual);
            Assert.Equal(36.20, decisao.Ranking[0].Score, 2);

            Assert.Equal("Oferta B", decisao.Ranking[1].Titulo);
            Assert.Equal(38.04m, decisao.Ranking[1].ScoreContextual);
            Assert.Equal(38.04, decisao.Ranking[1].Score, 2);
        }

        [Fact]
        public void Cenario2_PFC454_Chuva_AltaUrgencia_OfertaB_17_32_em_1o_e_OfertaA_20_60_em_2o()
        {
            // PFC 4.5.4 Cenário 2:
            // Chuva (fc = 2.0), Alta urgência (wp = 0.3, wd = 0.7)
            // Oferta A: P = 50.00, D = 4.0 km -> S = 50*0.3 + 4*2.0*0.7 = 15.00 + 5.60 = 20.60
            // Oferta B: P = 54.00, D = 0.8 km -> S = 54*0.3 + 0.8*2.0*0.7 = 16.20 + 1.12 = 17.32
            var scoreA = MotorPontuacaoIA.CalcularScoreContextual(50.00m, 4.0m, urgenciaAlta: true, chuva: true);
            var scoreB = MotorPontuacaoIA.CalcularScoreContextual(54.00m, 0.8m, urgenciaAlta: true, chuva: true);
            Assert.Equal(20.60m, scoreA);
            Assert.Equal(17.32m, scoreB);

            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz 5kg",
                UrgenciaAlta = true,
                Chuva = true,
                ClimaDisponivel = true,
                Candidatos =
                {
                    new CandidatoIA
                    {
                        OfertaId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
                        NomeProduto = "Arroz 5kg",
                        Titulo = "Oferta A",
                        Preco = 50.00m,
                        DistanciaKm = 4.0m,
                        Disponivel = true,
                        QuantidadeEstoque = 15
                    },
                    new CandidatoIA
                    {
                        OfertaId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
                        NomeProduto = "Arroz 5kg",
                        Titulo = "Oferta B",
                        Preco = 54.00m,
                        DistanciaKm = 0.8m,
                        Disponivel = true,
                        QuantidadeEstoque = 10
                    }
                }
            };

            var decisao = _sut.Recomendar(ctx);

            Assert.Equal(2, decisao.Ranking.Count);
            Assert.Equal("Oferta B", decisao.Melhor?.Titulo);
            Assert.Equal("Oferta B", decisao.Ranking[0].Titulo);
            Assert.Equal(17.32m, decisao.Ranking[0].ScoreContextual);
            Assert.Equal(17.32, decisao.Ranking[0].Score, 2);

            Assert.Equal("Oferta A", decisao.Ranking[1].Titulo);
            Assert.Equal(20.60m, decisao.Ranking[1].ScoreContextual);
            Assert.Equal(20.60, decisao.Ranking[1].Score, 2);
        }

        [Fact]
        public void Distancias_calculadas_por_Haversine_com_coordenadas_reais_em_km()
        {
            // Consumidor em (-22.9200, -42.5100).
            // 1 grau de latitude com mesma longitude = R * pi / 180 = 6371 * pi / 180 ≈ 111.1949266 km.
            // Delta lat de 0.03597286 graus -> ~4.000 km (Oferta A)
            // Delta lat de 0.00719457 graus -> ~0.800 km (Oferta B)
            const double latCliente = -22.920000;
            const double lonCliente = -42.510000;
            const decimal latLojaA = -22.884027m; // ~4.0 km ao norte
            const decimal lonLojaA = -42.510000m;
            const decimal latLojaB = -22.912805m; // ~0.8 km ao norte
            const decimal lonLojaB = -42.510000m;

            var dA = GeoHelper.CalcularDistanciaKm((decimal)latCliente, (decimal)lonCliente, latLojaA, lonLojaA);
            var dB = GeoHelper.CalcularDistanciaKm((decimal)latCliente, (decimal)lonCliente, latLojaB, lonLojaB);

            Assert.InRange(dA, 3.99m, 4.01m);
            Assert.InRange(dB, 0.79m, 0.81m);

            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz 5kg",
                Latitude = latCliente,
                Longitude = lonCliente,
                UrgenciaAlta = true,
                Chuva = true,
                Candidatos =
                {
                    new CandidatoIA
                    {
                        NomeProduto = "Arroz 5kg",
                        Titulo = "Oferta A (Haversine ~4km)",
                        Preco = 50.00m,
                        LatitudeLoja = latLojaA,
                        LongitudeLoja = lonLojaA,
                        Disponivel = true
                    },
                    new CandidatoIA
                    {
                        NomeProduto = "Arroz 5kg",
                        Titulo = "Oferta B (Haversine ~0.8km)",
                        Preco = 54.00m,
                        LatitudeLoja = latLojaB,
                        LongitudeLoja = lonLojaB,
                        Disponivel = true
                    }
                }
            };

            var decisao = _sut.Recomendar(ctx);
            Assert.Equal("Oferta B (Haversine ~0.8km)", decisao.Melhor?.Titulo);
            Assert.Equal(17.32m, decisao.Ranking[0].ScoreContextual);
            Assert.Equal(20.60m, decisao.Ranking[1].ScoreContextual);
        }

        [Fact]
        public void Ofertas_com_precos_iguais_priorizam_menor_distancia_e_distancias_iguais_priorizam_menor_preco()
        {
            // Preços iguais (P = 30.00), distâncias 1.0 km vs 3.0 km (Clima estável, Baixa urgência)
            // Perto: 30*0.7 + 1*1*0.3 = 21.30 | Longe: 30*0.7 + 3*1*0.3 = 21.90
            var ctxPrecosIguais = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "feijao",
                UrgenciaAlta = false,
                Chuva = false,
                Candidatos =
                {
                    new CandidatoIA { NomeProduto = "Feijão 1kg", Titulo = "Mais Longe", Preco = 30.00m, DistanciaKm = 3.0m, Disponivel = true },
                    new CandidatoIA { NomeProduto = "Feijão 1kg", Titulo = "Mais Perto", Preco = 30.00m, DistanciaKm = 1.0m, Disponivel = true }
                }
            };

            var decPrecoIgual = _sut.Recomendar(ctxPrecosIguais);
            Assert.Equal("Mais Perto", decPrecoIgual.Ranking[0].Titulo);
            Assert.Equal(21.30m, decPrecoIgual.Ranking[0].ScoreContextual);
            Assert.Equal(21.90m, decPrecoIgual.Ranking[1].ScoreContextual);

            // Distâncias iguais (D = 2.0 km), preços 20.00 vs 25.00
            // Barato: 20*0.7 + 2*1*0.3 = 14.60 | Caro: 25*0.7 + 2*1*0.3 = 18.10
            var ctxDistanciasIguais = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "feijao",
                UrgenciaAlta = false,
                Chuva = false,
                Candidatos =
                {
                    new CandidatoIA { NomeProduto = "Feijão 1kg", Titulo = "Mais Caro", Preco = 25.00m, DistanciaKm = 2.0m, Disponivel = true },
                    new CandidatoIA { NomeProduto = "Feijão 1kg", Titulo = "Mais Barato", Preco = 20.00m, DistanciaKm = 2.0m, Disponivel = true }
                }
            };

            var decDistIgual = _sut.Recomendar(ctxDistanciasIguais);
            Assert.Equal("Mais Barato", decDistIgual.Ranking[0].Titulo);
            Assert.Equal(14.60m, decDistIgual.Ranking[0].ScoreContextual);
            Assert.Equal(18.10m, decDistIgual.Ranking[1].ScoreContextual);
        }

        [Fact]
        public void Coordenadas_invalidas_ou_ausentes_nao_geram_distancia_artificial()
        {
            // Latitude fora de [-90, 90] ou Longitude fora de [-180, 180] ou ausente -> DistanciaKm = null e componente D = 0
            Assert.Null(MotorPontuacaoIA.ResolverDistanciaKm(95.0, -42.5, -22.9m, -42.5m, null));
            Assert.Null(MotorPontuacaoIA.ResolverDistanciaKm(-22.9, -195.0, -22.9m, -42.5m, null));
            Assert.Null(MotorPontuacaoIA.ResolverDistanciaKm(-22.9, -42.5, -99.0m, -42.5m, null));
            Assert.Null(MotorPontuacaoIA.ResolverDistanciaKm(null, null, null, null, null));
            Assert.Null(MotorPontuacaoIA.ResolverDistanciaKm(double.NaN, -42.5, -22.9m, -42.5m, 10m));

            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "leite",
                Latitude = null,
                Longitude = null,
                UrgenciaAlta = false,
                Chuva = false,
                Candidatos =
                {
                    new CandidatoIA
                    {
                        NomeProduto = "Leite 1L",
                        Titulo = "Loja Sem Coords",
                        Preco = 10.00m,
                        LatitudeLoja = 999m, // coordenada inválida
                        LongitudeLoja = 999m,
                        Disponivel = true
                    }
                }
            };

            var decisao = _sut.Recomendar(ctx);
            Assert.Single(decisao.Ranking);
            Assert.Null(decisao.Ranking[0].DistanciaKm);
            // Com D = 0 (sem distância artificial): S = 10.00 * 0.7 + 0 = 7.00
            Assert.Equal(7.00m, decisao.Ranking[0].ScoreContextual);
        }

        [Fact]
        public void Oferta_indisponivel_ou_sem_estoque_positivo_ou_preco_invalido_e_excluida_do_ranking()
        {
            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "cafe",
                Candidatos =
                {
                    new CandidatoIA { NomeProduto = "Café 500g", Titulo = "Indisponivel", Preco = 10.00m, DistanciaKm = 1.0m, Disponivel = false, QuantidadeEstoque = 5 },
                    new CandidatoIA { NomeProduto = "Café 500g", Titulo = "Estoque Zero", Preco = 10.00m, DistanciaKm = 1.0m, Disponivel = true, QuantidadeEstoque = 0 },
                    new CandidatoIA { NomeProduto = "Café 500g", Titulo = "Estoque Negativo", Preco = 10.00m, DistanciaKm = 1.0m, Disponivel = true, QuantidadeEstoque = -3 },
                    new CandidatoIA { NomeProduto = "Café 500g", Titulo = "Preco Zero", Preco = 0m, DistanciaKm = 1.0m, Disponivel = true, QuantidadeEstoque = 10 },
                    new CandidatoIA { NomeProduto = "Café 500g", Titulo = "Ativa Com Estoque", Preco = 20.00m, DistanciaKm = 1.0m, Disponivel = true, QuantidadeEstoque = 4 }
                }
            };

            var decisao = _sut.Recomendar(ctx);
            Assert.Single(decisao.Ranking);
            Assert.Equal("Ativa Com Estoque", decisao.Melhor?.Titulo);
        }

        [Fact]
        public void Produtos_diferentes_nao_sao_misturados_no_mesmo_ranking_comparativo()
        {
            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz 5kg",
                UrgenciaAlta = false,
                Chuva = false,
                Candidatos =
                {
                    new CandidatoIA { NomeProduto = "Sal 1kg", Titulo = "Sal Barato (outro produto)", Preco = 2.00m, DistanciaKm = 0.5m, Disponivel = true },
                    new CandidatoIA { NomeProduto = "Feijão 1kg", Titulo = "Feijão (outro produto)", Preco = 8.00m, DistanciaKm = 0.5m, Disponivel = true },
                    new CandidatoIA { NomeProduto = "Arroz 5kg", Titulo = "Arroz Loja A", Preco = 50.00m, DistanciaKm = 4.0m, Disponivel = true },
                    new CandidatoIA { NomeProduto = "Arroz 5kg", Titulo = "Arroz Loja B", Preco = 54.00m, DistanciaKm = 0.8m, Disponivel = true }
                }
            };

            var decisao = _sut.Recomendar(ctx);
            Assert.Equal(2, decisao.Ranking.Count);
            Assert.All(decisao.Ranking, c => Assert.Equal("Arroz 5kg", c.NomeProduto));
            Assert.Equal("Arroz Loja A", decisao.Ranking[0].Titulo);
            Assert.Equal("Arroz Loja B", decisao.Ranking[1].Titulo);
        }

        [Fact]
        public void Mudanca_de_urgencia_e_mudanca_de_clima_via_flag_ou_WMO_alteram_pesos_e_fator_climatico()
        {
            // Mesma oferta (P=50, D=4):
            // 1) Estável + Baixa: 50*0.7 + 4*1.0*0.3 = 36.20
            // 2) Chuva + Baixa:   50*0.7 + 4*2.0*0.3 = 35.00 + 2.40 = 37.40
            // 3) Estável + Alta:  50*0.3 + 4*1.0*0.7 = 15.00 + 2.80 = 17.80
            // 4) Chuva + Alta:    50*0.3 + 4*2.0*0.7 = 15.00 + 5.60 = 20.60
            Assert.Equal(36.20m, MotorPontuacaoIA.CalcularScoreContextual(50m, 4m, urgenciaAlta: false, chuva: false));
            Assert.Equal(37.40m, MotorPontuacaoIA.CalcularScoreContextual(50m, 4m, urgenciaAlta: false, chuva: true));
            Assert.Equal(17.80m, MotorPontuacaoIA.CalcularScoreContextual(50m, 4m, urgenciaAlta: true, chuva: false));
            Assert.Equal(20.60m, MotorPontuacaoIA.CalcularScoreContextual(50m, 4m, urgenciaAlta: true, chuva: true));

            // Código WMO 61 (chuva leve) deve ativar fc = 2.0 mesmo se Chuva for null
            Assert.Equal(2.0m, MotorPontuacaoIA.ObterFatorClimatico(null, 61));
            Assert.Equal(2.0m, MotorPontuacaoIA.ObterFatorClimatico(null, 95));
            Assert.Equal(1.0m, MotorPontuacaoIA.ObterFatorClimatico(null, 0));
            Assert.Equal(1.0m, MotorPontuacaoIA.ObterFatorClimatico(false, 2));

            var ctxWmoChuva = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz",
                UrgenciaAlta = true,
                Chuva = null,
                CodigoClimaWmo = 63, // Chuva moderada -> fc = 2.0
                Candidatos =
                {
                    new CandidatoIA { NomeProduto = "Arroz", Titulo = "A", Preco = 50m, DistanciaKm = 4.0m, Disponivel = true },
                    new CandidatoIA { NomeProduto = "Arroz", Titulo = "B", Preco = 54m, DistanciaKm = 0.8m, Disponivel = true }
                }
            };

            var decisao = _sut.Recomendar(ctxWmoChuva);
            Assert.Equal("B", decisao.Melhor?.Titulo);
            Assert.Equal(17.32m, decisao.Ranking[0].ScoreContextual);
            Assert.Equal(20.60m, decisao.Ranking[1].ScoreContextual);
        }
    }
}
