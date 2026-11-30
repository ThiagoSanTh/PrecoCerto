using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using Pc.Dominio.Enums.MotorIA;
using Pc.Servico.Implementacoes.MotorIA;
using Pc.Servico.Interfaces.MotorIA;
using Pc.Servico.Modelos.MotorIA;
using Pc.WebApi.Controllers;
using Pc.WebApi.DTOs.IA;
using Xunit;

namespace Pc.Servico.Tests.MotorIA
{
    public class MotorRecomendacaoContextualPr01Tests
    {
        [Fact]
        public void Isolamento_e_determinismo_mesma_entrada_produz_mesma_saida_sem_LLM_ou_assistente()
        {
            var ctor = typeof(MotorRecomendacaoContextual).GetConstructors().Single();
            var paramTypes = ctor.GetParameters().Select(p => p.ParameterType).ToArray();
            Assert.Single(paramTypes);
            Assert.Equal(typeof(IMotorPontuacaoIA), paramTypes[0]);

            ContextoIA CriarContexto() => new()
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "cafe",
                Pesos = PesosIA.Padrao(),
                Latitude = -22.925,
                Longitude = -42.51,
                ClimaDisponivel = true,
                UsouRag = false,
                ResultadosRag = 0,
                RegrasAplicadas = { "RegraPreco", "RegraDistancia" },
                Candidatos =
                {
                    new CandidatoIA
                    {
                        ProdutoId = Guid.Parse("11111111-1111-1111-1111-111111111111"),
                        LojaId = Guid.Parse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
                        Titulo = "CafÃ© 500g - Loja A",
                        Preco = 18.90m,
                        DistanciaKm = 1.2m,
                        Disponivel = true,
                        EmPromocao = true,
                        MediaAvaliacao = 4.8
                    },
                    new CandidatoIA
                    {
                        ProdutoId = Guid.Parse("22222222-2222-2222-2222-222222222222"),
                        LojaId = Guid.Parse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
                        Titulo = "CafÃ© 500g - Loja B",
                        Preco = 24.50m,
                        DistanciaKm = 4.5m,
                        Disponivel = true,
                        EmPromocao = false,
                        MediaAvaliacao = 4.1
                    }
                }
            };

            var sut = new MotorRecomendacaoContextual(new MotorPontuacaoIA());
            var d1 = sut.Recomendar(CriarContexto());
            var d2 = sut.Recomendar(CriarContexto());

            Assert.NotNull(d1.Melhor);
            Assert.NotNull(d2.Melhor);
            Assert.Equal(d1.Melhor!.ProdutoId, d2.Melhor!.ProdutoId);
            Assert.Equal(d1.Melhor.Score, d2.Melhor.Score);
            Assert.Equal(d1.Confianca, d2.Confianca);
            Assert.Equal(d1.DadosUtilizadosResumo, d2.DadosUtilizadosResumo);
            Assert.Equal(d1.Ranking.Select(r => r.Titulo), d2.Ranking.Select(r => r.Titulo));
            Assert.Equal(d1.Motivos, d2.Motivos);
        }

        [Fact]
        public void Negativo_e_extremos_descarta_indisponiveis_preco_zero_negativo_e_limita_top5_com_confianca_zero()
        {
            var sut = new MotorRecomendacaoContextual(new MotorPontuacaoIA());

            var ctxIndisponiveis = new ContextoIA
            {
                Intencao = IntencaoIA.NaoEntendida,
                ProdutoTermo = "",
                LojaTermo = null,
                Candidatos =
                {
                    new CandidatoIA { Titulo = "Indisponivel", Preco = 10m, Disponivel = false },
                    new CandidatoIA { Titulo = "PrecoZero", Preco = 0m, Disponivel = true },
                    new CandidatoIA { Titulo = "PrecoNegativo", Preco = -5m, Disponivel = true }
                }
            };

            var decisaoVazia = sut.Recomendar(ctxIndisponiveis);
            Assert.Null(decisaoVazia.Melhor);
            Assert.Empty(decisaoVazia.Ranking);
            Assert.Equal(0, decisaoVazia.Confianca);
            Assert.Contains("Sem resultados suficientes.", decisaoVazia.Motivos);

            var ctxMuitos = new ContextoIA
            {
                Intencao = IntencaoIA.BuscarProduto,
                ProdutoTermo = "arroz",
                Latitude = -22.9,
                Longitude = -42.5,
                ClimaDisponivel = true,
                UsouRag = true,
                ResultadosRag = 3,
                Candidatos = Enumerable.Range(1, 8).Select(i => new CandidatoIA
                {
                    Titulo = $"Item {i}",
                    Preco = i * 5m,
                    DistanciaKm = i * 0.5m,
                    Disponivel = true
                }).ToList()
            };

            var decisaoTop5 = sut.Recomendar(ctxMuitos);
            Assert.Equal(5, decisaoTop5.Ranking.Count);
            Assert.Equal("Item 1", decisaoTop5.Melhor?.Titulo);
            Assert.Equal(1.0, decisaoTop5.Confianca);
        }

        [Fact]
        public void DI_resolve_IMotorRecomendacaoContextual_como_MotorRecomendacaoContextual()
        {
            using var factory = new CatalogoApiFactory();
            using var scope = factory.Services.CreateScope();
            var motor = scope.ServiceProvider.GetRequiredService<IMotorRecomendacaoContextual>();

            Assert.NotNull(motor);
            Assert.IsType<MotorRecomendacaoContextual>(motor);
        }

        [Fact]
        public void Reflexao_nenhum_tipo_com_nome_legado_MotorRecomendacaoIA_existe_nos_assemblies()
        {
            var assemblies = new Assembly[]
            {
                typeof(MotorRecomendacaoContextual).Assembly,
                typeof(IAController).Assembly,
                typeof(IntencaoIA).Assembly
            };

            var tiposLegados = assemblies
                .SelectMany(a => a.GetTypes())
                .Where(t => t.Name.Contains("MotorRecomendacaoIA", StringComparison.OrdinalIgnoreCase)
                         || t.Name.Contains("IMotorRecomendacaoIA", StringComparison.OrdinalIgnoreCase))
                .Select(t => t.FullName)
                .ToList();

            Assert.Empty(tiposLegados);
        }

        [Fact]
        public void Contratos_API_IAController_rotas_e_DTOs_preservados()
        {
            var controllerType = typeof(IAController);
            var routeAttr = controllerType.GetCustomAttribute<RouteAttribute>();
            Assert.NotNull(routeAttr);
            Assert.Equal("api/IA", routeAttr!.Template);
            Assert.NotNull(controllerType.GetCustomAttribute<AuthorizeAttribute>());

            var chatMethod = controllerType.GetMethod(nameof(IAController.Chat));
            Assert.NotNull(chatMethod);
            Assert.Equal("chat", chatMethod!.GetCustomAttribute<HttpPostAttribute>()?.Template);

            var analisarMethod = controllerType.GetMethod(nameof(IAController.Analisar));
            Assert.NotNull(analisarMethod);
            Assert.Equal("analisar", analisarMethod!.GetCustomAttribute<HttpPostAttribute>()?.Template);

            var propsAnalisarResp = typeof(IAAnalisarResponseDto).GetProperties().Select(p => p.Name).ToHashSet();
            foreach (var prop in new[] { "Sucesso", "SessaoId", "Resposta", "Intencao", "Confianca", "ProvedorLlm", "Resultados", "Motivos", "Fallbacks" })
            {
                Assert.Contains(prop, propsAnalisarResp);
            }

            var propsChatResp = typeof(IAChatResponseDto).GetProperties().Select(p => p.Name).ToHashSet();
            foreach (var prop in new[] { "Sucesso", "SessaoId", "Intencao", "Resposta", "ProvedorLlm", "Fallbacks", "Dados" })
            {
                Assert.Contains(prop, propsChatResp);
            }
        }
    }
}
