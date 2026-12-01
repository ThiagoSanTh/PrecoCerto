using Pc.Dominio.Entities.Usuarios;
using Pc.Servico.Modelos;

namespace Pc.Servico.Interfaces
{
    /// <summary>
    /// Serviço do usuário (entidade unificada Usuario).
    /// Mantém o nome IClienteServico por compatibilidade com os controllers existentes.
    /// </summary>
    public interface IClienteServico
    {
        Task<Usuario> RegistrarAsync(Usuario cliente);

        Task<Usuario?> ValidarLoginAsync(string email, string senha);

        Task<LoginValidacaoResult> ValidarLoginDetalhadoAsync(string email, string senha);

        Task<Usuario?> ObterPorIdAsync(Guid id);

        Task<Usuario?> ObterComLojaAsync(Guid id);

        Task<Usuario?> ObterPorEmailAsync(string email);

        Task<List<Usuario>> ListarAtivosAsync();

        Task<List<Usuario>> ListarAsync();

        Task AtualizarAsync(Usuario cliente);

        Task AtualizarLocalizacaoAsync(Guid clienteId, decimal latitude, decimal longitude);

        Task<List<Usuario>> ObterPorProximidadeAsync(decimal latitude, decimal longitude, decimal raioKm);

        Task AlterarSenhaAsync(Guid clienteId, string senhaAtual, string novaSenha);

        Task RemoverAsync(Guid id);

        Task<string?> GerarTokenRecuperacaoSenhaAsync(string email);

        Task<bool> RedefinirSenhaComTokenAsync(string token, string novaSenha);

        Task AlterarEmailAsync(Guid usuarioId, string senhaAtual, string novoEmail);

        /// <summary>Marca um usuário como Lojista (após abrir loja com CNPJ válido).</summary>
        Task DefinirComoLojistaAsync(Guid usuarioId);

        /// <summary>
        /// Promove um cliente a Vendedor desta loja. Recusa quem já é vendedor de outra.
        /// </summary>
        Task PromoverParaVendedorAsync(Guid usuarioId, Guid lojaId, string? cargo);

        /// <summary>Remove o vendedor desta loja, voltando o usuário a Cliente.</summary>
        Task RemoverVendedorAsync(Guid usuarioId, Guid lojaId);

        /// <summary>Lista os vendedores vinculados a uma loja.</summary>
        Task<List<Usuario>> ListarVendedoresPorLojaAsync(Guid lojaId);

        /// <summary>Valida a senha atual do usuário autenticado.</summary>
        Task<bool> ValidarSenhaAtualAsync(Guid usuarioId, string senhaAtual);

        /// <summary>Desativa e anonimiza a conta do usuário, inutilizando sua loja se for Lojista.</summary>
        Task ExcluirContaAsync(Guid usuarioId, string senhaAtual);
    }
}
