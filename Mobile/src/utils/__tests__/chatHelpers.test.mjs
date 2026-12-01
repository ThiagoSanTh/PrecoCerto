import test from 'node:test';
import assert from 'node:assert/strict';
import {
  obterIniciaisContato,
  formatarHorarioConversa,
  formatarRotuloDia,
  contarNaoLidas,
  filtrarConversas,
  agruparMensagensComDatas,
} from '../chatHelpers.js';

test('obterIniciaisContato retorna iniciais corretas para nomes simples, compostos e vazios', () => {
  assert.equal(obterIniciaisContato('Mercado Central'), 'MC');
  assert.equal(obterIniciaisContato('Padaria Pão Quente'), 'PQ');
  assert.equal(obterIniciaisContato('Atacadão'), 'AT');
  assert.equal(obterIniciaisContato(''), '?');
  assert.equal(obterIniciaisContato(null), '?');
});

test('formatarHorarioConversa formata hoje, ontem e datas anteriores', () => {
  const agora = new Date(2026, 11, 1, 14, 30, 0);
  const hoje = new Date(2026, 11, 1, 9, 15, 0).toISOString();
  const ontem = new Date(2026, 10, 30, 18, 0, 0).toISOString();
  const antiga = new Date(2026, 10, 20, 10, 0, 0).toISOString();

  assert.match(formatarHorarioConversa(hoje, agora), /^\d{2}:\d{2}$/);
  assert.equal(formatarHorarioConversa(ontem, agora), 'Ontem');
  assert.equal(formatarHorarioConversa(antiga, agora), '20/11');
  assert.equal(formatarHorarioConversa('', agora), '');
});

test('filtrarConversas aplica busca textual e filtro de nao_lidas', () => {
  const lista = [
    { codigoPublico: '1', nomeContato: 'Mercado Sol', ultimaMensagemTexto: 'Tem café?', naoLidas: 2 },
    { codigoPublico: '2', nomeContato: 'Farmácia Vida', ultimaMensagemTexto: 'Bom dia', naoLidas: 0 },
    { codigoPublico: '3', nomeContato: 'Padaria Lua', ultimaMensagemTexto: 'Promoção de pão', naoLidas: 1 },
  ];

  assert.equal(filtrarConversas(lista, { filtro: 'todas' }).length, 3);
  assert.equal(filtrarConversas(lista, { filtro: 'nao_lidas' }).length, 2);
  assert.equal(filtrarConversas(lista, { busca: 'café', filtro: 'todas' }).length, 1);
  assert.equal(filtrarConversas(lista, { busca: 'farmácia', filtro: 'nao_lidas' }).length, 0);
});

test('contarNaoLidas soma corretamente mensagens nao lidas', () => {
  assert.equal(contarNaoLidas([{ naoLidas: 2 }, { naoLidas: 0 }, { naoLidas: 3 }]), 5);
  assert.equal(contarNaoLidas([]), 0);
});

test('agruparMensagensComDatas insere separadores de dia entre mensagens', () => {
  const agora = new Date(2026, 11, 1, 15, 0, 0);
  const msgs = [
    { codigoPublico: 'm1', texto: 'Oi', enviadaEm: new Date(2026, 10, 30, 10, 0, 0).toISOString() },
    { codigoPublico: 'm2', texto: 'Tudo bem?', enviadaEm: new Date(2026, 10, 30, 10, 5, 0).toISOString() },
    { codigoPublico: 'm3', texto: 'Hoje tem oferta?', enviadaEm: new Date(2026, 11, 1, 9, 0, 0).toISOString() },
  ];

  const agrupadas = agruparMensagensComDatas(msgs, agora);
  assert.equal(agrupadas.length, 5);
  assert.equal(agrupadas[0].type, 'date');
  assert.equal(agrupadas[0].label, 'Ontem');
  assert.equal(agrupadas[1].type, 'message');
  assert.equal(agrupadas[3].type, 'date');
  assert.equal(agrupadas[3].label, 'Hoje');
  assert.equal(formatarRotuloDia(msgs[2].enviadaEm, agora), 'Hoje');
});
