using System.Net;
using System.Text;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using Moq.Protected;
using Pc.Dominio.Enums.MotorIA;
using Pc.Servico.Excecoes;
using Pc.Servico.Implementacoes;
using Pc.Servico.Implementacoes.MotorIA;
using Pc.Servico.Interfaces;
using Pc.Servico.Modelos;
using Pc.Servico.Modelos.MotorIA;
using Pc.WebApi.Controllers;
using Xunit;

namespace Pc.Servico.Tests
{
    /// <summary>
    /// Suíte independente PR 04 — Integração Meteorológica e Resiliência (RF16 do PFC).
    /// Cobre todos os 9 cenários obrigatórios: clima estável, chuva (código e precipitação),
    /// timeout, erro HTTP, falha de conexão, limite de cota (429), resposta inválida,
    /// busca concluída com clima indisponível, fator neutro (fc = 1,0) e deduplicação/cache.
    /// </summary>
    public class ClimaIntegracaoPr04Tests
    {
        private static ClimaSettings SettingsPadrao() => new()
        {
            ForecastBaseUrl = "https://api.open-meteo.com/v1/forecast",
            TimeoutSegundos = 2,
            CacheMinutos = 15,
            CacheStaleHoras = 6,
            PrecisaoCoordenadas = 2,
            DiasPrevisao = 3
        };

        private static ClimaServico CriarClimaServico(IClimaProvedor provedor, IMemoryCache? cache = null) =>
            new(
                provedor,
                cache ?? new MemoryCache(new MemoryCacheOptions()),
                Options.Create(SettingsPadrao()),
                NullLogger<ClimaServico>.Instance);

        private static OpenMeteoClimaProvedor CriarProvedorComHandler(HttpMessageHandler handler)
        {
            var http = new HttpClient(handler);
            return new OpenMeteoClimaProvedor(
                http,
                Options.Create(SettingsPadrao()),
                NullLogger<OpenMeteoClimaProvedor>.Instance);
        }

        private static Mock<HttpMessageHandler> CriarHandlerForecast(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responderForecast)
        {
            var handler = new Mock<HttpMessageHandler>();
            handler
                .Protected()
                .Setup<Task<HttpResponseMessage>>(
                    "SendAsync",
                    ItExpr.IsAny<HttpRequestMessage>(),
                    ItExpr.IsAny<CancellationToken>())
                .Returns((HttpRequestMessage req, CancellationToken ct) =>
                {
                    if (req.RequestUri!.Host.Contains("nominatim", StringComparison.OrdinalIgnoreCase))
                    {
                        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                        {
                            Content = new StringContent(
                                """{"address":{"city":"Saquarema","state":"Rio de Janeiro","country":"Brasil"}}""",
                                Encoding.UTF8,
                                "application/json")
                        });
                    }
                    return responderForecast(req, ct);
                });
            return handler;
        }

        [Fact]
        public async Task Cenario1_Resposta_clima_estavel_aplica_fc_1_0()
        {
            var jsonEstavel = """
            {
              "current": {
                "time": "2026-11-30T15:00",
                "temperature_2m": 28.5,
                "relative_humidity_2m": 60,
                "apparent_temperature": 29.0,
                "precipitation": 0.0,
                "weather_code": 0,
                "wind_speed_10m": 8.0
              }
            }
            """;

            var handler = CriarHandlerForecast((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(jsonEstavel, Encoding.UTF8, "application/json")
            }));

            var sut = CriarClimaServico(CriarProvedorComHandler(handler.Object));
            var (fc, chuva, clima) = await sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);
            Assert.NotNull(clima);
            Assert.False(clima!.Atual.ChuvaDetectada);
            Assert.Equal(1.0m, clima.Atual.FatorClimatico);
            Assert.Equal(1.0m, ClimaWmo.CalcularFatorClimatico(clima));
        }

        [Fact]
        public async Task Cenario2_Resposta_chuva_por_codigo_WMO_OWM_ou_precipitacao_positiva_aplica_fc_2_0()
        {
            // 2a) Chuva por código WMO 61 (mesmo se precipitation = 0)
            var jsonPorCodigo = """
            {
              "current": {
                "temperature_2m": 22.0,
                "precipitation": 0.0,
                "weather_code": 61
              }
            }
            """;
            var handlerCodigo = CriarHandlerForecast((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(jsonPorCodigo, Encoding.UTF8, "application/json")
            }));
            var sutCodigo = CriarClimaServico(CriarProvedorComHandler(handlerCodigo.Object));
            var resCodigo = await sutCodigo.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);
            Assert.Equal(2.0m, resCodigo.FatorClimatico);
            Assert.True(resCodigo.Chuva);

            // 2b) Chuva detectada apenas por volume de precipitação > 0 (código neutro 3 = nublado)
            var jsonPorPrecipitacao = """
            {
              "current": {
                "temperature_2m": 23.0,
                "precipitation": 2.4,
                "weather_code": 3
              }
            }
            """;
            var handlerPrecip = CriarHandlerForecast((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(jsonPorPrecipitacao, Encoding.UTF8, "application/json")
            }));
            var sutPrecip = CriarClimaServico(CriarProvedorComHandler(handlerPrecip.Object));
            var resPrecip = await sutPrecip.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);
            Assert.Equal(2.0m, resPrecip.FatorClimatico);
            Assert.True(resPrecip.Chuva);
            Assert.True(resPrecip.Clima!.Atual.ChuvaDetectada);

            // 2c) Códigos OpenWeatherMap (200..232, 300..321, 500..531) também reconhecidos como chuva (fc = 2.0)
            Assert.True(ClimaWmo.EhChuva(500));
            Assert.True(ClimaWmo.EhChuva(301));
            Assert.True(ClimaWmo.EhChuva(202));
            Assert.False(ClimaWmo.EhChuva(800));
            Assert.Equal(2.0m, MotorPontuacaoIA.ObterFatorClimatico(new ContextoIA { PrecipitacaoMm = 1.5m, CodigoClimaWmo = 3 }));
            Assert.Equal(2.0m, MotorPontuacaoIA.ObterFatorClimatico(new ContextoIA { CodigoClimaWmo = 501 }));
        }

        [Fact]
        public async Task Cenario3_Timeout_nao_trava_e_retorna_fallback_neutro_fc_1_0()
        {
            var handlerTimeout = CriarHandlerForecast((_, _) =>
                throw new TaskCanceledException("The request was canceled due to the configured HttpClient.Timeout."));

            var sut = CriarClimaServico(CriarProvedorComHandler(handlerTimeout.Object));
            var (fc, chuva, clima) = await sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);
            Assert.Null(clima);
        }

        [Theory]
        [InlineData(HttpStatusCode.InternalServerError)]
        [InlineData(HttpStatusCode.BadGateway)]
        [InlineData(HttpStatusCode.ServiceUnavailable)]
        public async Task Cenario4_Erro_HTTP_5xx_retorna_fallback_neutro_fc_1_0(HttpStatusCode status)
        {
            var handlerErro = CriarHandlerForecast((_, _) =>
                Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent("error") }));

            var sut = CriarClimaServico(CriarProvedorComHandler(handlerErro.Object));
            var (fc, chuva, clima) = await sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);
            Assert.Null(clima);
        }

        [Fact]
        public async Task Cenario5_Falha_de_conexao_HttpRequestException_retorna_fallback_neutro_fc_1_0()
        {
            var handlerRede = CriarHandlerForecast((_, _) =>
                throw new HttpRequestException("No such host is known."));

            var sut = CriarClimaServico(CriarProvedorComHandler(handlerRede.Object));
            var (fc, chuva, clima) = await sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);
            Assert.Null(clima);
        }

        [Fact]
        public async Task Cenario6_Limite_de_cota_HTTP_429_retorna_fallback_neutro_fc_1_0()
        {
            var handler429 = CriarHandlerForecast((_, _) =>
                Task.FromResult(new HttpResponseMessage(HttpStatusCode.TooManyRequests)
                {
                    Content = new StringContent("""{"error":true,"reason":"Hourly API request limit exceeded"}""")
                }));

            var provedor = CriarProvedorComHandler(handler429.Object);
            await Assert.ThrowsAsync<ClimaIndisponivelException>(() =>
                provedor.ConsultarAsync(-22.93m, -42.51m));

            var sut = CriarClimaServico(provedor);
            var (fc, chuva, clima) = await sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);
            Assert.Null(clima);
        }

        [Theory]
        [InlineData("{json malformado")]
        [InlineData("{}")]
        [InlineData("""{"current":{}}""")]
        [InlineData("null")]
        public async Task Cenario7_Resposta_invalida_ou_malformada_rejeitada_e_aplica_fc_1_0(string corpoInvalido)
        {
            var handlerInvalido = CriarHandlerForecast((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(corpoInvalido, Encoding.UTF8, "application/json")
            }));

            var provedor = CriarProvedorComHandler(handlerInvalido.Object);
            await Assert.ThrowsAsync<ClimaIndisponivelException>(() =>
                provedor.ConsultarAsync(-22.93m, -42.51m));

            var sut = CriarClimaServico(provedor);
            var (fc, chuva, clima) = await sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);
            Assert.Null(clima);
        }

        [Fact]
        public async Task Cenario8_Busca_contextual_concluida_normalmente_com_clima_indisponivel_usando_fc_1_0()
        {
            var provedorQuebrado = new Mock<IClimaProvedor>();
            provedorQuebrado.SetupGet(p => p.Nome).Returns("broken");
            provedorQuebrado
                .Setup(p => p.ConsultarAsync(It.IsAny<decimal>(), It.IsAny<decimal>(), It.IsAny<CancellationToken>()))
                .ThrowsAsync(new ClimaIndisponivelException("timeout"));

            var climaServico = CriarClimaServico(provedorQuebrado.Object);
            var (fc, chuva, _) = await climaServico.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m);

            Assert.Equal(1.0m, fc);
            Assert.False(chuva);

            // Aplica no MotorRecomendacaoContextual (Oferta A: P=50, D=4; Oferta B: P=54, D=0.8; baixa urgência + fc=1.0)
            var ctx = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz 5kg",
                UrgenciaAlta = false,
                Chuva = chuva,
                ClimaDisponivel = false,
                Candidatos =
                {
                    new CandidatoIA { NomeProduto = "Arroz 5kg", Titulo = "Oferta A", Preco = 50.00m, DistanciaKm = 4.0m, Disponivel = true, QuantidadeEstoque = 5 },
                    new CandidatoIA { NomeProduto = "Arroz 5kg", Titulo = "Oferta B", Preco = 54.00m, DistanciaKm = 0.8m, Disponivel = true, QuantidadeEstoque = 5 }
                }
            };

            var motor = new MotorRecomendacaoContextual(new MotorPontuacaoIA());
            var decisao = motor.Recomendar(ctx);

            Assert.Equal(2, decisao.Ranking.Count);
            Assert.Equal("Oferta A", decisao.Melhor?.Titulo);
            Assert.Equal(36.20m, decisao.Ranking[0].ScoreContextual);
            Assert.Equal(38.04m, decisao.Ranking[1].ScoreContextual);
        }

        [Fact]
        public async Task Cenario9_Deduplicacao_concorrente_cache_e_nao_exposicao_de_ApiKey()
        {
            var chamadas = 0;
            var gate = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);

            var provedor = new Mock<IClimaProvedor>();
            provedor.SetupGet(p => p.Nome).Returns("slow-ok");
            provedor
                .Setup(p => p.ConsultarAsync(It.IsAny<decimal>(), It.IsAny<decimal>(), It.IsAny<CancellationToken>()))
                .Returns(async (decimal lat, decimal lng, CancellationToken _) =>
                {
                    Interlocked.Increment(ref chamadas);
                    await gate.Task;
                    return new ClimaResposta
                    {
                        Localidade = new ClimaLocalidade { Latitude = lat, Longitude = lng, Cidade = "Saquarema" },
                        Atual = new ClimaAtual { Temperatura = 26m, CodigoClima = 0, Precipitacao = 0m, Icone = "clear" },
                        Provedor = "slow-ok"
                    };
                });

            var sut = CriarClimaServico(provedor.Object);

            // 5 chamadas concorrentes para a mesma região normalizada (-22.93, -42.51)
            var tasks = Enumerable.Range(0, 5)
                .Select(_ => sut.ObterFatorClimaticoSeguroAsync(-22.9329m, -42.5114m))
                .ToArray();

            gate.SetResult(true);
            var resultados = await Task.WhenAll(tasks);

            Assert.Equal(1, chamadas);
            Assert.All(resultados, r => Assert.Equal(1.0m, r.FatorClimatico));

            // Próxima chamada dentro do TTL serve do cache sem chamar o provedor
            var aposCache = await sut.ObterFatorClimaticoSeguroAsync(-22.931m, -42.512m);
            Assert.Equal(1, chamadas);
            Assert.True(aposCache.Clima!.DeCache);

            // Coordenadas ausentes/inválidas retornam fallback neutro sem chamar o provedor
            var semCoords = await sut.ObterFatorClimaticoSeguroAsync(null, null);
            Assert.Equal(1.0m, semCoords.FatorClimatico);
            var coordsZero = await sut.ObterFatorClimaticoSeguroAsync(0m, 0m);
            Assert.Equal(1.0m, coordsZero.FatorClimatico);
            Assert.Equal(1, chamadas);

            // Segurança: ClimaResposta (contrato retornado por WeatherController) não possui propriedade ApiKey
            var propsResposta = typeof(ClimaResposta).GetProperties().Select(p => p.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
            Assert.DoesNotContain("ApiKey", propsResposta);
            Assert.NotNull(typeof(WeatherController));
        }
    }
}
