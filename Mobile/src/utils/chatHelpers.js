export function obterIniciaisContato(nome) {
  const limpo = String(nome || '').trim();
  if (!limpo) return '?';
  const partes = limpo.split(/\s+/).filter(Boolean);
  if (partes.length === 1) {
    return partes[0].slice(0, 2).toUpperCase();
  }
  return `${partes[0][0] || ''}${partes[partes.length - 1][0] || ''}`.toUpperCase();
}

function isMesmoDia(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isOntem(data, agora) {
  const ontem = new Date(agora);
  ontem.setDate(ontem.getDate() - 1);
  return isMesmoDia(data, ontem);
}

export function formatarHorarioConversa(iso, agora = new Date()) {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';

  if (isMesmoDia(data, agora)) {
    return data.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (isOntem(data, agora)) {
    return 'Ontem';
  }
  return data.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });
}

export function formatarRotuloDia(iso, agora = new Date()) {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';

  if (isMesmoDia(data, agora)) return 'Hoje';
  if (isOntem(data, agora)) return 'Ontem';
  return data.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function contarNaoLidas(conversas) {
  if (!Array.isArray(conversas)) return 0;
  return conversas.reduce((acc, c) => acc + Math.max(0, Number(c?.naoLidas || 0)), 0);
}

export function filtrarConversas(conversas, { busca = '', filtro = 'todas' } = {}) {
  if (!Array.isArray(conversas)) return [];
  const q = String(busca || '').trim().toLowerCase();

  return conversas.filter((c) => {
    if (filtro === 'nao_lidas' && Number(c?.naoLidas || 0) <= 0) {
      return false;
    }
    if (!q) return true;
    const nome = String(c?.nomeContato || '').toLowerCase();
    const msg = String(c?.ultimaMensagemTexto || '').toLowerCase();
    return nome.includes(q) || msg.includes(q);
  });
}

export function agruparMensagensComDatas(mensagens, agora = new Date()) {
  if (!Array.isArray(mensagens) || mensagens.length === 0) return [];
  const itens = [];
  let ultimoDiaChave = null;

  mensagens.forEach((msg) => {
    const data = msg?.enviadaEm ? new Date(msg.enviadaEm) : null;
    if (data && !Number.isNaN(data.getTime())) {
      const chaveDia = `${data.getFullYear()}-${data.getMonth()}-${data.getDate()}`;
      if (chaveDia !== ultimoDiaChave) {
        ultimoDiaChave = chaveDia;
        itens.push({
          type: 'date',
          id: `date-${chaveDia}`,
          label: formatarRotuloDia(msg.enviadaEm, agora),
        });
      }
    }
    itens.push({
      type: 'message',
      id: msg.codigoPublico,
      message: msg,
    });
  });

  return itens;
}
