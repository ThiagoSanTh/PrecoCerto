import api from './api';
import { pageSizeSeguro } from './apiAccess';
import { obterCache, salvarCache, invalidarCache } from './feedCache';

const NS = 'lojasMapa';
const TTL = 60_000;

function arredondarCoord(n) {
  return Math.round(Number(n) * 1000) / 1000;
}

function normalizarPaginado(data) {
  if (Array.isArray(data)) {
    return { items: data, page: 1, pageSize: data.length, total: data.length, hasNext: false };
  }
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    page: data?.page ?? 1,
    pageSize: data?.pageSize ?? 20,
    total: data?.total ?? 0,
    hasNext: data?.hasNext ?? false,
  };
}

export async function listarLojas({ page = 1, pageSize = 100 } = {}) {
  const { data } = await api.get('/Lojas', { params: { page, pageSize: pageSizeSeguro(pageSize) } });
  return normalizarPaginado(data);
}

const NS_TODAS = 'lojasFeedMapa';

/**
 * Lojas com lat/lng para o mapa do feed, sem esperar GPS.
 */
export async function listarLojasParaFeedMapa() {
  const cached = obterCache(NS_TODAS, 'todas', TTL);
  if (cached) return cached;

  const lista = [];
  let page = 1;
  let hasNext = true;
  while (hasNext && page <= 20) {
    const { items, hasNext: next } = await listarLojas({ page, pageSize: 100 });
    lista.push(...items);
    hasNext = Boolean(next);
    page += 1;
  }
  salvarCache(NS_TODAS, 'todas', lista);
  return lista;
}

export async function listarLojasMapa(latitude, longitude, raioKm = 15) {
  const cacheKey = {
    latitude: arredondarCoord(latitude),
    longitude: arredondarCoord(longitude),
    raioKm,
  };
  const cached = obterCache(NS, cacheKey, TTL);
  if (cached) return cached;

  const { data } = await api.get('/Lojas/mapa', {
    params: { latitude, longitude, raioKm },
  });
  const lista = Array.isArray(data) ? data : [];
  salvarCache(NS, cacheKey, lista);
  return lista;
}

export function invalidarLojasCache() {
  invalidarCache(NS);
  invalidarCache(NS_TODAS);
}

export async function obterLoja(id) {
  const { data } = await api.get(`/Lojas/${encodeURIComponent(String(id))}`);
  return data;
}

export async function criarLoja(loja) {
  const { data } = await api.post('/Lojas', loja);
  invalidarLojasCache();
  return data;
}

export async function atualizarLoja(id, loja) {
  await api.put(`/Lojas/${encodeURIComponent(String(id))}`, loja);
  invalidarLojasCache();
}

export async function buscarLojasPorNome(nome, page = 1, pageSize = 20) {
  const { data } = await api.post('/Lojas/buscar', JSON.stringify(nome), {
    params: { page, pageSize: pageSizeSeguro(pageSize) },
  });
  return normalizarPaginado(data);
}

export async function excluirLoja(id, senhaAtual) {
  await api.post(`/Lojas/${encodeURIComponent(String(id))}/excluir`, { senhaAtual });
  invalidarLojasCache();
}
