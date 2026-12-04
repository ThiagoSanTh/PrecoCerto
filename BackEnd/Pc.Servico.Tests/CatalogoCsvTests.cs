using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Moq;
using Pc.Dominio.Entities.Catalogo;
using Pc.Dominio.Enums;
using Pc.Servico.Interfaces;
using Pc.WebApi.Controllers;
using Xunit;

namespace Pc.Servico.Tests
{
    public class CatalogoCsvTests
    {
        private static ClaimsPrincipal CriarLojista(Guid userId, Guid lojaId) =>
            new(new ClaimsIdentity(new[]
            {
                new Claim(ClaimTypes.NameIdentifier, userId.ToString()),
                new Claim(ClaimTypes.Role, "Lojista"),
                new Claim("lojaId", lojaId.ToString())
            }, "Bearer"));

        [Fact]
        public async Task Exportar_bloqueia_acesso_a_loja_de_outro_lojista()
        {
            var lojaA = Guid.NewGuid();
            var lojaB = Guid.NewGuid();
            var servico = new Mock<IProdutoServico>();
            var acesso = new Mock<ILojaAcesso>();
            acesso.Setup(a => a.UsuarioPertenceALojaAsync(It.IsAny<Guid>(), lojaB)).ReturnsAsync(false);

            var controller = new CatalogoCsvController(servico.Object, acesso.Object)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext { User = CriarLojista(Guid.NewGuid(), lojaA) }
                }
            };

            var res = await controller.Exportar(lojaB);
            Assert.IsType<ForbidResult>(res);
        }

        [Fact]
        public async Task Exportar_gera_csv_com_cabecalho_e_produtos_da_loja()
        {
            var lojaId = Guid.NewGuid();
            var servico = new Mock<IProdutoServico>();
            servico.Setup(s => s.ListarProdutosAsync(lojaId)).ReturnsAsync(new List<Produto>
            {
                new()
                {
                    Id = Guid.NewGuid(),
                    LojaId = lojaId,
                    CodigoBarras = "7891000100103",
                    NomeProduto = "Arroz 5kg",
                    Marca = "Tio João",
                    Categoria = CategoriaProduto.Alimentos,
                    Preco = 24.90m,
                    Descricao = "Tipo 1"
                }
            });

            var acesso = new Mock<ILojaAcesso>();
            acesso.Setup(a => a.UsuarioPertenceALojaAsync(It.IsAny<Guid>(), lojaId)).ReturnsAsync(true);

            var controller = new CatalogoCsvController(servico.Object, acesso.Object)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext { User = CriarLojista(Guid.NewGuid(), lojaId) }
                }
            };

            var res = await controller.Exportar(lojaId);
            var file = Assert.IsType<FileContentResult>(res);
            var csv = Encoding.UTF8.GetString(file.FileContents);

            Assert.Contains("CodigoBarras;NomeProduto;Marca;Categoria;Preco;Descricao", csv);
            Assert.Contains("7891000100103;Arroz 5kg;Tio João;Alimentos;24.90;Tipo 1", csv);
        }

        [Fact]
        public async Task Importar_deduplica_por_ean_e_reporta_erros_por_linha_sem_abortar()
        {
            var lojaId = Guid.NewGuid();
            var existenteId = Guid.NewGuid();
            var servico = new Mock<IProdutoServico>();
            servico.Setup(s => s.ListarProdutosAsync(lojaId)).ReturnsAsync(new List<Produto>
            {
                new() { Id = existenteId, LojaId = lojaId, CodigoBarras = "7891000100103", NomeProduto = "Arroz", Preco = 20m }
            });
            servico.Setup(s => s.AdicionarAsync(It.IsAny<Produto>()))
                .ReturnsAsync((Produto p) => { p.Id = Guid.NewGuid(); return p; });

            var acesso = new Mock<ILojaAcesso>();
            acesso.Setup(a => a.UsuarioPertenceALojaAsync(It.IsAny<Guid>(), lojaId)).ReturnsAsync(true);

            var csv = string.Join("\n", new[]
            {
                "CodigoBarras;NomeProduto;Marca;Categoria;Preco;Descricao",
                "7891000100103;Arroz 5kg;Tio João;Alimentos;25.50;Atualizado",
                "7891000200209;Feijão 1kg;Kicaldo;Alimentos;8.90;Novo",
                "7891000300308;;MarcaX;Alimentos;-5.00;Invalido"
            });

            var bytes = Encoding.UTF8.GetBytes(csv);
            var formFile = new FormFile(new MemoryStream(bytes), 0, bytes.Length, "arquivo", "catalogo.csv");

            var controller = new CatalogoCsvController(servico.Object, acesso.Object)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext { User = CriarLojista(Guid.NewGuid(), lojaId) }
                }
            };

            var res = await controller.Importar(lojaId, formFile, dryRun: false);
            Assert.IsType<OkObjectResult>(res);

            servico.Verify(s => s.AtualizarPorLojaAsync(existenteId, It.IsAny<Produto>(), lojaId), Times.Once);
            servico.Verify(s => s.AdicionarAsync(It.Is<Produto>(p => p.CodigoBarras == "7891000200209")), Times.Once);
        }
    }
}
