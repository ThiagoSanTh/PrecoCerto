#!/usr/bin/env node
/**
 * Script reproduzível de benchmark para RNF05 (#124).
 * Uso:
 *   node BackEnd/scripts/benchmark-rnf05.mjs --url https://precocerto-production-a8da.up.railway.app --runs 20 --warmup 3
 */
import os from 'node:os';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const baseUrl = getArg('url', 'http://localhost:5000').replace(/\/$/, '');
const runs = Math.max(1, Number(getArg('runs', '20')));
const warmup = Math.max(0, Number(getArg('warmup', '3')));

const cenarios = [
  { nome: 'Health Check', path: '/health' },
  { nome: 'Feed de Ofertas (página 1)', path: '/api/Feed?pagina=1&tamanhoPagina=20' },
  { nome: 'Listagem de Lojas', path: '/api/Lojas' },
  { nome: 'Busca de Produtos (arroz)', path: '/api/Produtos?termo=arroz' },
];

function stats(amostras) {
  const sorted = [...amostras].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const media = sum / n;
  const p50 = sorted[Math.floor(0.5 * (n - 1))];
  const p95 = sorted[Math.floor(0.95 * (n - 1))];
  const variancia = sorted.reduce((acc, v) => acc + (v - media) ** 2, 0) / n;
  return {
    n,
    min: sorted[0],
    media,
    p50,
    p95,
    max: sorted[n - 1],
    desvio: Math.sqrt(variancia),
  };
}

async function medir(path) {
  const url = `${baseUrl}${path}`;
  for (let i = 0; i < warmup; i++) {
    await fetch(url).catch(() => null);
  }
  const tempos = [];
  let ultimoStatus = 0;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const res = await fetch(url);
    await res.arrayBuffer();
    tempos.push(performance.now() - t0);
    ultimoStatus = res.status;
  }
  return { status: ultimoStatus, ...stats(tempos) };
}

async function main() {
  console.log(`# Benchmark RNF05 — Preço Certo`);
  console.log(`- **Data:** ${new Date().toISOString()}`);
  console.log(`- **Alvo:** ${baseUrl}`);
  console.log(`- **Execuções:** ${runs} (warmup: ${warmup})`);
  console.log(`- **Ambiente:** Node ${process.version}, ${os.platform()} ${os.arch()}, ${os.cpus().length} CPUs\n`);
  console.log(`| Cenário | HTTP | n | Min (ms) | Média (ms) | p50 (ms) | p95 (ms) | Max (ms) | Desvio (ms) |`);
  console.log(`|---|---:|---:|---:|---:|---:|---:|---:|---:|`);

  for (const c of cenarios) {
    try {
      const r = await medir(c.path);
      console.log(
        `| ${c.nome} | ${r.status} | ${r.n} | ${r.min.toFixed(1)} | ${r.media.toFixed(1)} | ${r.p50.toFixed(1)} | ${r.p95.toFixed(1)} | ${r.max.toFixed(1)} | ${r.desvio.toFixed(1)} |`
      );
    } catch (err) {
      console.log(`| ${c.nome} | ERR | 0 | - | - | - | - | - | ${err.message} |`);
    }
  }
}

main();
