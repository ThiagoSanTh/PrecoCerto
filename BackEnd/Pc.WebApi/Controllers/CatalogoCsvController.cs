using System.Globalization;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Pc.Dominio.Entities.Catalogo;
using Pc.Dominio.Enums;
using Pc.Servico.Interfaces;
using Pc.WebApi.Authorization;

namespace Pc.WebApi.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    [Authorize(Roles = "Lojista,Vendedor,Admin")]
    public class CatalogoCsvController : ControllerBase
    {
        private readonly IProdutoServico _produtoServico;
        private readonly ILojaAcesso _lojaAcesso;

        public CatalogoCsvController(IProdutoServico produtoServico, ILojaAcesso lojaAcesso)
        {
            _produtoServico = produtoServico;
            _lojaAcesso = lojaAcesso;
        }

        [HttpGet("exportar")]
        public async Task<IActionResult> Exportar([FromQuery] Guid lojaId)
        {
            if (lojaId == Guid.Empty)
                return BadRequest(new { message = "LojaId é obrigatório." });

            if (!await Authz.PertenceAsync(User, lojaId, _lojaAcesso))
                return Forbid();

            var produtos = await _produtoServico.ListarProdutosAsync(lojaId);
            var sb = new StringBuilder();
            sb.AppendLine("CodigoBarras;NomeProduto;Marca;Categoria;Preco;Descricao");

            foreach (var p in produtos)
            {
                sb.AppendLine(string.Join(";",
                    EscaparCsv(p.CodigoBarras),
                    EscaparCsv(p.NomeProduto),
                    EscaparCsv(p.Marca),
                    EscaparCsv(p.Categoria.ToString()),
                    p.Preco.ToString("0.00", CultureInfo.InvariantCulture),
                    EscaparCsv(p.Descricao)));
            }

            // UTF-8 com BOM para abrir corretamente acentos no Excel.
            var utf8Bom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: true);
            var bytes = utf8Bom.GetBytes(sb.ToString());
            return File(bytes, "text/csv; charset=utf-8", $"catalogo-loja-{lojaId}.csv");
        }

        [HttpPost("importar")]
        public async Task<IActionResult> Importar(
            [FromQuery] Guid lojaId,
            IFormFile? arquivo,
            [FromQuery] bool dryRun = false)
        {
            if (lojaId == Guid.Empty)
                return BadRequest(new { message = "LojaId é obrigatório." });

            if (!await Authz.PertenceAsync(User, lojaId, _lojaAcesso))
                return Forbid();

            if (arquivo is null || arquivo.Length == 0)
                return BadRequest(new { message = "Arquivo CSV obrigatório." });

            using var reader = new StreamReader(arquivo.OpenReadStream(), Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            var conteudo = await reader.ReadToEndAsync();
            var linhas = conteudo.Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);

            if (linhas.Length < 2)
                return BadRequest(new { message = "Arquivo CSV precisa conter cabeçalho e ao menos uma linha de dados." });

            var separador = linhas[0].Contains(';') ? ';' : ',';
            var existentes = await _produtoServico.ListarProdutosAsync(lojaId);
            var porEan = existentes
                .Where(p => !string.IsNullOrWhiteSpace(p.CodigoBarras))
                .GroupBy(p => p.CodigoBarras!.Trim(), StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            var importados = 0;
            var atualizados = 0;
            var erros = new List<object>();
            var preview = new List<object>();

            for (var i = 1; i < linhas.Length; i++)
            {
                var numeroLinha = i + 1;
                var cols = linhas[i].Split(separador).Select(c => c.Trim().Trim('"')).ToArray();
                if (cols.Length < 5)
                {
                    erros.Add(new { linha = numeroLinha, mensagem = "Colunas insuficientes (esperado: CodigoBarras;NomeProduto;Marca;Categoria;Preco;Descricao)." });
                    continue;
                }

                var ean = cols[0];
                var nome = cols[1];
                var marca = cols[2];
                var categoriaTxt = cols[3];
                var precoTxt = cols[4].Replace(',', '.');
                var descricao = cols.Length > 5 ? cols[5] : string.Empty;

                if (string.IsNullOrWhiteSpace(nome))
                {
                    erros.Add(new { linha = numeroLinha, mensagem = "NomeProduto é obrigatório." });
                    continue;
                }

                if (!decimal.TryParse(precoTxt, NumberStyles.Number, CultureInfo.InvariantCulture, out var preco) || preco <= 0)
                {
                    erros.Add(new { linha = numeroLinha, mensagem = $"Preço inválido: '{cols[4]}'." });
                    continue;
                }

                var categoria = Enum.TryParse<CategoriaProduto>(categoriaTxt, ignoreCase: true, out var parsedCat)
                    ? parsedCat
                    : CategoriaProduto.Outros;

                var acao = !string.IsNullOrWhiteSpace(ean) && porEan.ContainsKey(ean) ? "atualizar" : "criar";
                preview.Add(new { linha = numeroLinha, acao, codigoBarras = ean, nomeProduto = nome, preco, categoria = categoria.ToString() });

                if (dryRun)
                    continue;

                if (acao == "atualizar")
                {
                    var existente = porEan[ean];
                    await _produtoServico.AtualizarPorLojaAsync(existente.Id, new Produto
                    {
                        NomeProduto = nome,
                        Marca = marca,
                        CodigoBarras = ean,
                        Categoria = categoria,
                        Preco = preco,
                        Descricao = descricao
                    }, lojaId);
                    atualizados++;
                }
                else
                {
                    var criado = await _produtoServico.AdicionarAsync(new Produto
                    {
                        LojaId = lojaId,
                        NomeProduto = nome,
                        Marca = marca,
                        CodigoBarras = string.IsNullOrWhiteSpace(ean) ? null : ean,
                        Categoria = categoria,
                        Preco = preco,
                        Descricao = descricao
                    });
                    if (!string.IsNullOrWhiteSpace(ean))
                        porEan[ean] = criado;
                    importados++;
                }
            }

            return Ok(new
            {
                dryRun,
                totalLinhas = linhas.Length - 1,
                importados,
                atualizados,
                erros,
                preview
            });
        }

        private static string EscaparCsv(string? valor)
        {
            if (string.IsNullOrEmpty(valor)) return string.Empty;
            var limpo = valor.Replace("\r", " ").Replace("\n", " ");
            if (limpo.Contains(';') || limpo.Contains('"'))
                return $"\"{limpo.Replace("\"", "\"\"")}\"";
            return limpo;
        }
    }
}
