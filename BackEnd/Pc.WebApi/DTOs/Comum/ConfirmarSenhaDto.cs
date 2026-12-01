using System.ComponentModel.DataAnnotations;

namespace Pc.WebApi.DTOs.Comum
{
    public class ConfirmarSenhaDto
    {
        [Required(ErrorMessage = "Informe sua senha atual.")]
        public string SenhaAtual { get; set; } = string.Empty;
    }
}
