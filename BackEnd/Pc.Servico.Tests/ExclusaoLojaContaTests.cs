using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Moq;
using Pc.Dominio.Entities.Catalogo;
using Pc.Dominio.Entities.Estabelecimentos;
using Pc.Dominio.Entities.Usuarios;
using Pc.Dominio.Enums;
using Pc.Infraestrutura;
using Pc.Repositorio.Implementacoes;
using Pc.Servico.Implementacoes;
using Pc.Servico.Interfaces;
using Pc.Servico.Modelos;
using Xunit;

namespace Pc.Servico.Tests;

public class ExclusaoLojaContaTests
{
    private sealed class FakePasswordHasher : IPasswordHasher
    {
        public string Hash(string password) => $"HASH:{password}";
        public bool Verify(string password, string hash) => hash == $"HASH:{password}";
        public bool IsBcryptHash(string value) => value.StartsWith("HASH:", StringComparison.Ordinal);
    }

    private sealed class TestAppDbContext(DbContextOptions<AppDbContext> options) : AppDbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            modelBuilder.Entity<Pc.Dominio.Entities.Rag.DocumentoRag>().Ignore(d => d.Embedding);
        }
    }

    private static (SqliteConnection Conn, AppDbContext Ctx) CriarBanco()
    {
        var conn = new SqliteConnection("DataSource=:memory:");
        conn.Open();
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(conn)
            .Options;
        var ctx = new TestAppDbContext(options);
        ctx.Database.EnsureCreated();
        return (conn, ctx);
    }

    private static (Usuario Dono, Usuario Vendedor, Loja Loja, Oferta Oferta) SemearCenario(AppDbContext ctx)
    {
        var endereco = new Endereco
        {
            Id = Guid.NewGuid(),
            Cep = "01001000",
            Logradouro = "Rua Teste",
            Numero = "10",
            Bairro = "Centro",
            Cidade = "São Paulo",
            Estado = "SP"
        };

        var dono = new Usuario
        {
            Id = Guid.NewGuid(),
            NomeUsuario = "Dono Loja",
            Email = "dono@teste.com",
            SenhaHash = "HASH:senha123",
            Telefone = "11999990000",
            Papel = PapelUsuario.Lojista,
            Tipo = TipoUsuario.Lojista,
            Ativo = true,
            EmailConfirmado = true
        };

        var loja = new Loja
        {
            Id = Guid.NewGuid(),
            NomeFantasia = "Loja Teste",
            Cnpj = "11222333000181",
            UsuarioId = dono.Id,
            EnderecoId = endereco.Id,
            Endereco = endereco,
            Ativo = true
        };

        var vendedor = new Usuario
        {
            Id = Guid.NewGuid(),
            NomeUsuario = "Vendedor Loja",
            Email = "vendedor@teste.com",
            SenhaHash = "HASH:vend123",
            Papel = PapelUsuario.Vendedor,
            Tipo = TipoUsuario.Vendedor,
            LojaVinculadaId = loja.Id,
            Cargo = "Estoquista",
            Ativo = true,
            EmailConfirmado = true
        };

        var produto = new Produto
        {
            Id = Guid.NewGuid(),
            NomeProduto = "Arroz 5kg",
            Ativo = true
        };

        var oferta = new Oferta
        {
            Id = Guid.NewGuid(),
            ProdutoId = produto.Id,
            LojaId = loja.Id,
            Preco = 25.90m,
            Ativo = true
        };

        ctx.Enderecos.Add(endereco);
        ctx.Usuarios.AddRange(dono, vendedor);
        ctx.Lojas.Add(loja);
        ctx.Produtos.Add(produto);
        ctx.Ofertas.Add(oferta);
        ctx.SaveChanges();

        return (dono, vendedor, loja, oferta);
    }

    [Fact]
    public async Task InutilizarLoja_DesativaLojaEOfertas_DesvinculaDonoEVendedor_EOcultaDeConsultas()
    {
        var (conn, ctx) = CriarBanco();
        await using var _ = ctx;
        using var __ = conn;

        var (dono, vendedor, loja, oferta) = SemearCenario(ctx);

        var ragMock = new Mock<IRagCascadeIndexador>();
        var lojaRepo = new LojaRepositorio(ctx);
        var lojaServico = new LojaServico(lojaRepo, ragMock.Object);

        var ok = await lojaServico.InutilizarAsync(loja.Id);

        Assert.True(ok);
        ragMock.Verify(r => r.EnfileirarLojaRemovidaAsync(loja.Id, default), Times.Once);

        // Consultas públicas não retornam mais a loja
        Assert.Null(await lojaRepo.ObterPorIdAsync(loja.Id));
        Assert.Null(await lojaRepo.ObterPorUsuarioIdAsync(dono.Id));
        Assert.Empty(await lojaRepo.ListarAsync());

        // Estado persistido no banco
        var lojaDb = await ctx.Lojas.AsNoTracking().FirstAsync(l => l.Id == loja.Id);
        Assert.False(lojaDb.Ativo);
        Assert.Null(lojaDb.UsuarioId);

        var ofertaDb = await ctx.Ofertas.AsNoTracking().FirstAsync(o => o.Id == oferta.Id);
        Assert.False(ofertaDb.Ativo);

        var donoDb = await ctx.Usuarios.AsNoTracking().FirstAsync(u => u.Id == dono.Id);
        Assert.True(donoDb.Ativo);
        Assert.Equal(PapelUsuario.Cliente, donoDb.Papel);
        Assert.Equal(TipoUsuario.Cliente, donoDb.Tipo);

        var vendedorDb = await ctx.Usuarios.AsNoTracking().FirstAsync(u => u.Id == vendedor.Id);
        Assert.True(vendedorDb.Ativo);
        Assert.Equal(PapelUsuario.Cliente, vendedorDb.Papel);
        Assert.Equal(TipoUsuario.Cliente, vendedorDb.Tipo);
        Assert.Null(vendedorDb.LojaVinculadaId);
        Assert.Null(vendedorDb.Cargo);
    }

    [Fact]
    public async Task ExcluirConta_ComSenhaIncorreta_LancaErroENaoAlteraContaNemLoja()
    {
        var (conn, ctx) = CriarBanco();
        await using var _ = ctx;
        using var __ = conn;

        var (dono, _, loja, _) = SemearCenario(ctx);

        var ragMock = new Mock<IRagCascadeIndexador>();
        var validadorEmail = new Mock<IValidadorEmail>();
        var lojaServico = new LojaServico(new LojaRepositorio(ctx), ragMock.Object);
        var clienteServico = new ClienteServico(
            new ClienteRepositorio(ctx),
            new FakePasswordHasher(),
            validadorEmail.Object,
            lojaServico);

        var ex = await Assert.ThrowsAsync<Exception>(() =>
            clienteServico.ExcluirContaAsync(dono.Id, "senha-errada"));

        Assert.Equal("Senha atual incorreta.", ex.Message);

        var donoDb = await ctx.Usuarios.AsNoTracking().FirstAsync(u => u.Id == dono.Id);
        Assert.True(donoDb.Ativo);
        Assert.Equal("dono@teste.com", donoDb.Email);

        var lojaDb = await ctx.Lojas.AsNoTracking().FirstAsync(l => l.Id == loja.Id);
        Assert.True(lojaDb.Ativo);
    }

    [Fact]
    public async Task ExcluirConta_Lojista_DesativaAnonimizaUsuario_InutilizaLoja_ELiberaEmail()
    {
        var (conn, ctx) = CriarBanco();
        await using var _ = ctx;
        using var __ = conn;

        var (dono, vendedor, loja, oferta) = SemearCenario(ctx);

        var ragMock = new Mock<IRagCascadeIndexador>();
        var validadorEmail = new Mock<IValidadorEmail>();
        var clienteRepo = new ClienteRepositorio(ctx);
        var lojaServico = new LojaServico(new LojaRepositorio(ctx), ragMock.Object);
        var clienteServico = new ClienteServico(
            clienteRepo,
            new FakePasswordHasher(),
            validadorEmail.Object,
            lojaServico);

        await clienteServico.ExcluirContaAsync(dono.Id, "senha123");

        // Usuário desativado e anonimizado
        var donoDb = await ctx.Usuarios.AsNoTracking().FirstAsync(u => u.Id == dono.Id);
        Assert.False(donoDb.Ativo);
        Assert.Equal("Usuário excluído", donoDb.NomeUsuario);
        Assert.StartsWith("deleted_", donoDb.Email);
        Assert.EndsWith("@deleted.local", donoDb.Email);
        Assert.Null(donoDb.Telefone);
        Assert.Equal(string.Empty, donoDb.SenhaHash);

        // E-mail original liberado para novo cadastro e login bloqueado
        Assert.Null(await clienteRepo.ObterPorEmailCadastroAsync("dono@teste.com"));
        var login = await clienteServico.ValidarLoginDetalhadoAsync("dono@teste.com", "senha123");
        Assert.Equal(LoginErroCodigo.EmailNaoEncontrado, login.Erro);

        // Loja e ofertas inutilizadas, vendedor desvinculado
        var lojaDb = await ctx.Lojas.AsNoTracking().FirstAsync(l => l.Id == loja.Id);
        Assert.False(lojaDb.Ativo);
        Assert.Null(lojaDb.UsuarioId);

        var ofertaDb = await ctx.Ofertas.AsNoTracking().FirstAsync(o => o.Id == oferta.Id);
        Assert.False(ofertaDb.Ativo);

        var vendedorDb = await ctx.Usuarios.AsNoTracking().FirstAsync(u => u.Id == vendedor.Id);
        Assert.Equal(PapelUsuario.Cliente, vendedorDb.Papel);
        Assert.Null(vendedorDb.LojaVinculadaId);
    }
}
