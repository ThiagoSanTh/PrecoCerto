import { calcularDistanciaKm, formatarDistancia, estimarCaminhada } from './geo.js';

function normalizarTexto(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const CODIGOS_WMO_CHUVA = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);

const STATUS_CLIMA_INDISPONIVEL = new Set([
  'erro',
  'erro-http',
  'timeout',
  'offline',
  'cota-excedida',
  'resposta-invalida',
  'sem-localizacao',
]);

export function ehCodigoClimaChuva(codigo) {
  const n = Number(codigo);
  if (!Number.isFinite(n)) return false;
  if (CODIGOS_WMO_CHUVA.has(n)) return true;
  // OpenWeatherMap codes: 200..232 (Thunderstorm), 300..321 (Drizzle), 500..531 (Rain)
  if ((n >= 200 && n <= 232) || (n >= 300 && n <= 321) || (n >= 500 && n <= 531)) {
    return true;
  }
  return false;
}

export function obterPesosUrgencia(urgencia = 'baixa') {
  const norm = normalizarTexto(urgencia);
  if (norm === 'alta' || norm === 'urgente' || norm === 'high') {
    return { urgencia: 'alta', wp: 0.3, wd: 0.7 };
  }
  return { urgencia: 'baixa', wp: 0.7, wd: 0.3 };
}

export function obterFatorClimatico(clima = 'estavel') {
  if (clima === 2 || clima === 2.0 || clima === true) return 2.0;
  if (clima === 1 || clima === 1.0 || clima === false || clima == null) return 1.0;

  if (typeof clima === 'number') {
    return ehCodigoClimaChuva(clima) ? 2.0 : 1.0;
  }

  if (typeof clima === 'string') {
    const norm = normalizarTexto(clima);
    if (STATUS_CLIMA_INDISPONIVEL.has(norm)) return 1.0;
    if (
      norm === 'chuva' ||
      norm === 'chuvoso' ||
      norm === 'rain' ||
      norm === 'drizzle' ||
      norm === 'thunder' ||
      norm === 'thunderstorm' ||
      norm === 'garoa' ||
      norm === 'tempestade'
    ) {
      return 2.0;
    }
    return 1.0;
  }

  if (typeof clima === 'object') {
    const statusNorm = normalizarTexto(clima.status);
    if (statusNorm && STATUS_CLIMA_INDISPONIVEL.has(statusNorm)) {
      return 1.0;
    }

    if (clima.chovendo === true || clima.chuva === true || clima.chuvaDetectada === true) {
      return 2.0;
    }
    const fcDireto = Number(clima.fc ?? clima.fatorClimatico ?? clima.FatorClimatico);
    if (Number.isFinite(fcDireto) && (fcDireto === 1 || fcDireto === 2)) {
      return fcDireto;
    }

    const dados = clima.data && typeof clima.data === 'object' ? clima.data : clima;
    if (dados.chuvaDetectada === true || dados.ChuvaDetectada === true) return 2.0;
    const fcDados = Number(dados.fatorClimatico ?? dados.FatorClimatico);
    if (Number.isFinite(fcDados) && (fcDados === 1 || fcDados === 2)) {
      return fcDados;
    }

    const atual = dados.atual ?? dados.Atual ?? dados.current ?? dados;
    if (atual?.chuvaDetectada === true || atual?.ChuvaDetectada === true) return 2.0;
    const fcAtual = Number(atual?.fatorClimatico ?? atual?.FatorClimatico);
    if (Number.isFinite(fcAtual) && (fcAtual === 1 || fcAtual === 2)) {
      return fcAtual;
    }

    const codigo =
      atual?.codigoClima ??
      atual?.CodigoClima ??
      atual?.weather_code ??
      dados?.weather?.[0]?.id ??
      atual?.weather?.[0]?.id;
    if (codigo != null && codigo !== '' && ehCodigoClimaChuva(codigo)) return 2.0;

    const icone = normalizarTexto(
      atual?.icone ??
        atual?.Icone ??
        dados?.weather?.[0]?.main ??
        atual?.weather?.[0]?.main
    );
    if (
      icone === 'rain' ||
      icone === 'drizzle' ||
      icone === 'thunder' ||
      icone === 'thunderstorm'
    ) {
      return 2.0;
    }

    const desc = normalizarTexto(
      atual?.descricao ??
        atual?.Descricao ??
        dados?.weather?.[0]?.description ??
        clima.condicao
    );
    if (
      desc.includes('chuva') ||
      desc.includes('garoa') ||
      desc.includes('tempestade') ||
      desc.includes('rain') ||
      desc.includes('drizzle') ||
      desc.includes('thunder')
    ) {
      return 2.0;
    }

    const precip = Number(
      atual?.precipitacao ??
        atual?.Precipitacao ??
        atual?.precipitation ??
        dados?.rain?.['1h'] ??
        dados?.rain?.['3h'] ??
        atual?.rain?.['1h'] ??
        atual?.rain?.['3h']
    );
    if (Number.isFinite(precip) && precip > 0) return 2.0;
  }

  return 1.0;
}

/**
 * Equação PFC Seção 4.5.4: S = (P * wp) + (D * fc * wd)
 * Menor S = melhor posição no ranking.
 */
export function calcularScoreContextual({
  preco,
  distanciaKm = 0,
  urgencia = 'baixa',
  clima = 'estavel',
  fc: fcExplicito,
  wp: wpExplicito,
  wd: wdExplicito,
} = {}) {
  const p = Number(preco);
  if (!Number.isFinite(p) || p <= 0) return null;

  const dBruto = distanciaKm == null ? 0 : Number(distanciaKm);
  const d = Number.isFinite(dBruto) && dBruto >= 0 ? dBruto : 0;

  const pesos = obterPesosUrgencia(urgencia);
  const wp = Number.isFinite(Number(wpExplicito)) ? Number(wpExplicito) : pesos.wp;
  const wd = Number.isFinite(Number(wdExplicito)) ? Number(wdExplicito) : pesos.wd;
  const fc = Number.isFinite(Number(fcExplicito))
    ? Number(fcExplicito)
    : obterFatorClimatico(clima);

  const pCents = Math.round(p * 100);
  const wpTenth = Math.round(wp * 10);
  const wdTenth = Math.round(wd * 10);
  const fcInt = Math.round(fc * 10);

  // Caminho inteiro exato quando parâmetros seguem escala decimal padrão (evita imprecisão IEEE-754)
  if (
    Math.abs(p * 100 - pCents) < 1e-6 &&
    Math.abs(wp * 10 - wpTenth) < 1e-6 &&
    Math.abs(wd * 10 - wdTenth) < 1e-6 &&
    Math.abs(fc * 10 - fcInt) < 1e-6
  ) {
    const termoPrecoMicro = pCents * wpTenth * 100; // escala 1e-5
    const termoDistMicro = Math.round(d * 1000) * fcInt * wdTenth; // escala 1e-5
    const soma = (termoPrecoMicro + termoDistMicro) / 100000;
    return Number(soma.toFixed(2));
  }

  const score = p * wp + d * fc * wd;
  return Number(score.toFixed(2));
}

export function ofertaElegivelParaRanking(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.disponivel === false || item.Disponivel === false || item.ativo === false || item.Ativo === false) {
    return false;
  }
  const preco = Number(item.preco ?? item.Preco ?? item.precoExibicao ?? item.precoBase);
  if (!Number.isFinite(preco) || preco <= 0) return false;

  const estoqueBruto =
    item.quantidadeEstoque ??
    item.QuantidadeEstoque ??
    item.estoque ??
    item.Estoque ??
    undefined;
  if (estoqueBruto !== undefined && estoqueBruto !== null && estoqueBruto !== '') {
    const qtd = Number(estoqueBruto);
    if (!Number.isFinite(qtd) || qtd <= 0) return false;
  }
  return true;
}

export function chaveProdutoOferta(item) {
  const pid = item?.produtoId ?? item?.ProdutoId;
  if (pid != null && String(pid).trim() !== '') {
    return `id:${String(pid).trim().toLowerCase()}`;
  }
  const nome = normalizarTexto(item?.nomeProduto ?? item?.NomeProduto ?? item?.nome ?? item?.Nome);
  if (nome) return `nome:${nome}`;
  return '';
}

export function calcularEconomiaBusca(itens) {
  if (!Array.isArray(itens) || itens.length < 2) return null;

  const porProduto = new Map();
  itens.forEach((item) => {
    if (!ofertaElegivelParaRanking(item)) return;
    const preco = Number(item?.preco ?? item?.precoExibicao ?? item?.precoBase);
    if (!Number.isFinite(preco) || preco <= 0) return;
    const chave = chaveProdutoOferta(item) || '__unico__';
    if (!porProduto.has(chave)) porProduto.set(chave, []);
    porProduto.get(chave).push({
      item,
      preco,
      lojaId: item?.lojaId ?? item?.LojaId ?? item?.lojaNome ?? item?.id,
    });
  });

  let melhorEconomia = null;
  for (const validos of porProduto.values()) {
    if (validos.length < 2) continue;
    const lojasDistintas = new Set(validos.map((v) => String(v.lojaId)));
    if (lojasDistintas.size < 2) continue;

    validos.sort((a, b) => a.preco - b.preco);
    const menor = validos[0];
    const maior = validos[validos.length - 1];
    const economia = Number((maior.preco - menor.preco).toFixed(2));
    if (economia <= 0) continue;

    if (!melhorEconomia || economia > melhorEconomia.economia) {
      melhorEconomia = {
        economia,
        menorPreco: menor.preco,
        maiorPreco: maior.preco,
        melhorLojaId: menor.item.lojaId ?? null,
        melhorLojaNome: menor.item.lojaNome || menor.item.lojaNomeFantasia || 'loja mais barata',
        melhorCaminhada: menor.item.caminhadaFormatada || null,
        melhorItem: menor.item,
      };
    }
  }

  return melhorEconomia;
}

export function ranquearOfertasContextualmente(
  itens,
  {
    lojas = [],
    localizacaoCliente = null,
    urgencia = 'baixa',
    clima = 'estavel',
    produtoAlvo = null,
    fc: fcExplicito,
    wp: wpExplicito,
    wd: wdExplicito,
  } = {}
) {
  if (!Array.isArray(itens)) return [];

  const mapaLojas = new Map();
  (lojas || []).forEach((l) => {
    const id = l?.id ?? l?.Id;
    if (id != null) mapaLojas.set(String(id), l);
  });

  const elegiveis = itens.filter(ofertaElegivelParaRanking);
  if (elegiveis.length === 0) return [];

  let grupoFiltrado = elegiveis;
  const alvoTrim = produtoAlvo != null ? String(produtoAlvo).trim() : '';
  if (alvoTrim) {
    const alvoNorm = normalizarTexto(alvoTrim);
    grupoFiltrado = elegiveis.filter((item) => {
      const pid = String(item?.produtoId ?? item?.ProdutoId ?? '').trim().toLowerCase();
      const nome = normalizarTexto(item?.nomeProduto ?? item?.NomeProduto ?? item?.nome ?? item?.Nome);
      return pid === alvoNorm || nome === alvoNorm;
    });
  } else {
    const chavesDistintas = new Set(elegiveis.map(chaveProdutoOferta).filter(Boolean));
    if (chavesDistintas.size > 1) {
      const chaveBase = chaveProdutoOferta(elegiveis[0]);
      if (chaveBase) {
        grupoFiltrado = elegiveis.filter((item) => chaveProdutoOferta(item) === chaveBase);
      }
    }
  }

  const fc = Number.isFinite(Number(fcExplicito))
    ? Number(fcExplicito)
    : obterFatorClimatico(clima);
  const pesos = obterPesosUrgencia(urgencia);
  const wp = Number.isFinite(Number(wpExplicito)) ? Number(wpExplicito) : pesos.wp;
  const wd = Number.isFinite(Number(wdExplicito)) ? Number(wdExplicito) : pesos.wd;

  const comScore = grupoFiltrado
    .map((item) => {
      const loja = item?.lojaId ? mapaLojas.get(String(item.lojaId)) : null;
      const latLoja =
        loja?.latitude ??
        loja?.Latitude ??
        loja?.endereco?.latitude ??
        loja?.Endereco?.Latitude ??
        item?.latitude ??
        item?.Latitude ??
        item?.lojaLat ??
        null;
      const lngLoja =
        loja?.longitude ??
        loja?.Longitude ??
        loja?.endereco?.longitude ??
        loja?.Endereco?.Longitude ??
        item?.longitude ??
        item?.Longitude ??
        item?.lojaLng ??
        null;

      const temCoordsParaHaversine =
        localizacaoCliente?.latitude !== undefined ||
        localizacaoCliente?.longitude !== undefined ||
        latLoja != null ||
        lngLoja != null;

      let distanciaKm = null;
      if (temCoordsParaHaversine) {
        distanciaKm = calcularDistanciaKm(
          localizacaoCliente?.latitude,
          localizacaoCliente?.longitude,
          latLoja,
          lngLoja
        );
      } else {
        const dExplicita = Number(item?.distanciaKm ?? item?.DistanciaKm);
        if (
          (item?.distanciaKm != null || item?.DistanciaKm != null) &&
          Number.isFinite(dExplicita) &&
          dExplicita >= 0
        ) {
          distanciaKm = dExplicita;
        }
      }

      const precoNum = Number(item?.preco ?? item?.Preco ?? item?.precoExibicao ?? item?.precoBase);
      const scoreContextual = calcularScoreContextual({
        preco: precoNum,
        distanciaKm: distanciaKm ?? 0,
        urgencia,
        clima,
        fc,
        wp,
        wd,
      });

      return {
        ...item,
        preco: precoNum,
        distanciaKm,
        scoreContextual,
        fatorClimatico: fc,
        pesoPreco: wp,
        pesoDistancia: wd,
      };
    })
    .filter((item) => item.scoreContextual != null);

  comScore.sort((a, b) => {
    if (a.scoreContextual !== b.scoreContextual) {
      return a.scoreContextual - b.scoreContextual;
    }
    if (a.preco !== b.preco) {
      return a.preco - b.preco;
    }
    const da = a.distanciaKm ?? Infinity;
    const db = b.distanciaKm ?? Infinity;
    return da - db;
  });

  return comScore.map((item, idx) => ({
    ...item,
    posicaoRanking: idx + 1,
    melhorOpcaoContextual: idx === 0,
  }));
}

export function enriquecerEOrdenarResultadosBusca(
  itens,
  lojas = [],
  localizacaoCliente = null,
  {
    ordenarPor = 'preco',
    apenasPromocao = false,
    urgencia = 'baixa',
    clima = 'estavel',
    produtoAlvo = null,
  } = {}
) {
  if (!Array.isArray(itens)) return [];

  const mapaLojas = new Map();
  (lojas || []).forEach((l) => {
    const id = l?.id ?? l?.Id;
    if (id != null) mapaLojas.set(String(id), l);
  });

  const elegiveis = itens.filter(ofertaElegivelParaRanking);

  const filtradosPromo = apenasPromocao
    ? elegiveis.filter((item) => {
        const atual = Number(item?.preco ?? item?.precoExibicao);
        const ant = Number(item?.precoAnterior);
        return Boolean(item?.emPromocao) || (Number.isFinite(ant) && ant > atual);
      })
    : elegiveis;

  let filtrados = filtradosPromo;
  const alvoTrim = produtoAlvo != null ? String(produtoAlvo).trim() : '';
  if (alvoTrim) {
    const alvoNorm = normalizarTexto(alvoTrim);
    filtrados = filtradosPromo.filter((item) => {
      const pid = String(item?.produtoId ?? item?.ProdutoId ?? '').trim().toLowerCase();
      const nome = normalizarTexto(item?.nomeProduto ?? item?.NomeProduto ?? item?.nome ?? item?.Nome);
      return pid === alvoNorm || nome === alvoNorm;
    });
  } else if (ordenarPor === 'contextual' || ordenarPor === 'recomendado') {
    const chavesDistintas = new Set(filtradosPromo.map(chaveProdutoOferta).filter(Boolean));
    if (chavesDistintas.size > 1) {
      const chaveBase = chaveProdutoOferta(filtradosPromo[0]);
      if (chaveBase) {
        filtrados = filtradosPromo.filter((item) => chaveProdutoOferta(item) === chaveBase);
      }
    }
  }

  const menorPrecoPorProduto = new Map();
  const contagemPorProduto = new Map();
  filtrados.forEach((item) => {
    const chave = chaveProdutoOferta(item) || '__unico__';
    const p = Number(item?.preco ?? item?.precoExibicao ?? item?.precoBase);
    contagemPorProduto.set(chave, (contagemPorProduto.get(chave) || 0) + 1);
    if (Number.isFinite(p) && p > 0) {
      const atual = menorPrecoPorProduto.get(chave);
      if (atual === undefined || p < atual) {
        menorPrecoPorProduto.set(chave, p);
      }
    }
  });

  const fc = obterFatorClimatico(clima);
  const pesos = obterPesosUrgencia(urgencia);

  const enriquecidos = filtrados.map((item) => {
    const loja = item?.lojaId ? mapaLojas.get(String(item.lojaId)) : null;
    const latLoja =
      loja?.latitude ??
      loja?.Latitude ??
      loja?.endereco?.latitude ??
      loja?.Endereco?.Latitude ??
      item?.latitude ??
      item?.Latitude ??
      null;
    const lngLoja =
      loja?.longitude ??
      loja?.Longitude ??
      loja?.endereco?.longitude ??
      loja?.Endereco?.Longitude ??
      item?.longitude ??
      item?.Longitude ??
      null;

    const temCoordsParaHaversine =
      localizacaoCliente?.latitude !== undefined ||
      localizacaoCliente?.longitude !== undefined ||
      latLoja != null ||
      lngLoja != null;

    let distanciaKm = null;
    if (temCoordsParaHaversine) {
      distanciaKm = calcularDistanciaKm(
        localizacaoCliente?.latitude,
        localizacaoCliente?.longitude,
        latLoja,
        lngLoja
      );
    } else {
      const dExplicita = Number(item?.distanciaKm ?? item?.DistanciaKm);
      if (
        (item?.distanciaKm != null || item?.DistanciaKm != null) &&
        Number.isFinite(dExplicita) &&
        dExplicita >= 0
      ) {
        distanciaKm = dExplicita;
      }
    }

    const notaBruta = loja?.mediaAvaliacoes ?? loja?.MediaAvaliacoes ?? null;
    const notaLoja =
      notaBruta != null && Number.isFinite(Number(notaBruta)) && Number(notaBruta) > 0
        ? Number(Number(notaBruta).toFixed(1))
        : null;

    const precoNum = Number(item?.preco ?? item?.precoExibicao ?? item?.precoBase ?? 0);
    const chaveProd = chaveProdutoOferta(item) || '__unico__';
    const menorDoProduto = menorPrecoPorProduto.get(chaveProd) ?? Infinity;
    const qtdDoProduto = contagemPorProduto.get(chaveProd) || 0;

    const scoreContextual = calcularScoreContextual({
      preco: precoNum,
      distanciaKm: distanciaKm ?? 0,
      urgencia,
      clima,
      fc,
      wp: pesos.wp,
      wd: pesos.wd,
    });

    return {
      ...item,
      preco: precoNum,
      lojaNome:
        item?.lojaNome ||
        item?.lojaNomeFantasia ||
        loja?.nomeFantasia ||
        loja?.NomeFantasia ||
        'Loja parceira',
      lojaCodigoPublico:
        item?.lojaCodigoPublico || loja?.codigoPublico || loja?.CodigoPublico || null,
      latitudeLoja: latLoja != null ? Number(latLoja) : null,
      longitudeLoja: lngLoja != null ? Number(lngLoja) : null,
      lojaLat: latLoja != null ? Number(latLoja) : null,
      lojaLng: lngLoja != null ? Number(lngLoja) : null,
      distanciaKm,
      distanciaFormatada: formatarDistancia(distanciaKm),
      caminhadaFormatada: estimarCaminhada(distanciaKm),
      notaLoja,
      scoreContextual,
      fatorClimatico: fc,
      pesoPreco: pesos.wp,
      pesoDistancia: pesos.wd,
      melhorPreco:
        qtdDoProduto > 1 &&
        Number.isFinite(precoNum) &&
        precoNum > 0 &&
        Math.abs(precoNum - menorDoProduto) < 0.005,
    };
  });

  enriquecidos.sort((a, b) => {
    if (ordenarPor === 'contextual' || ordenarPor === 'recomendado') {
      const sa = a.scoreContextual ?? Infinity;
      const sb = b.scoreContextual ?? Infinity;
      if (sa !== sb) return sa - sb;
    }
    if (ordenarPor === 'distancia') {
      const da = a.distanciaKm ?? Infinity;
      const db = b.distanciaKm ?? Infinity;
      if (da !== db) return da - db;
    }
    const pa = Number.isFinite(a.preco) && a.preco > 0 ? a.preco : Infinity;
    const pb = Number.isFinite(b.preco) && b.preco > 0 ? b.preco : Infinity;
    if (pa !== pb) return pa - pb;
    const da = a.distanciaKm ?? Infinity;
    const db = b.distanciaKm ?? Infinity;
    return da - db;
  });

  return enriquecidos;
}

export const ordenarEFiltrarResultadosBusca = enriquecerEOrdenarResultadosBusca;

export function calcularDescontoPercentual(precoAtual, precoAnterior) {
  const atual = Number(precoAtual);
  const anterior = Number(precoAnterior);
  if (!Number.isFinite(atual) || !Number.isFinite(anterior)) return 0;
  if (anterior <= 0 || atual <= 0 || anterior <= atual) return 0;
  return Number((((anterior - atual) / anterior) * 100).toFixed(1));
}

export function contarFavoritosEmPromocao(favoritos) {
  if (!Array.isArray(favoritos)) return 0;
  return favoritos.filter((f) => {
    const preco = Number(f?.precoExibicao ?? f?.oferta?.preco ?? f?.precoBase ?? f?.produto?.preco);
    const anterior = Number(f?.precoAnterior ?? f?.oferta?.precoAnterior);
    const emPromo = Boolean(f?.emPromocao ?? f?.oferta?.emPromocao);
    return emPromo || calcularDescontoPercentual(preco, anterior) > 0;
  }).length;
}

function chaveDiaLocal(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function agruparHistoricoPorDia(historico, dataReferencia = new Date()) {
  if (!Array.isArray(historico) || historico.length === 0) return [];

  const ref = new Date(dataReferencia);
  const hojeKey = chaveDiaLocal(ref);
  const ontem = new Date(ref);
  ontem.setDate(ontem.getDate() - 1);
  const ontemKey = chaveDiaLocal(ontem);

  const gruposMap = new Map();

  historico.forEach((item) => {
    const dt = item?.dataPesquisa ? new Date(item.dataPesquisa) : null;
    const valido = dt && !Number.isNaN(dt.getTime());
    const key = valido ? chaveDiaLocal(dt) : 'Recentes';

    let rotulo = 'Recentes';
    if (valido) {
      if (key === hojeKey) rotulo = 'Hoje';
      else if (key === ontemKey) rotulo = 'Ontem';
      else {
        rotulo = dt.toLocaleDateString('pt-BR', {
          day: '2-digit',
          month: 'long',
        });
      }
    }

    const hora = valido
      ? dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : '';

    if (!gruposMap.has(key)) {
      gruposMap.set(key, { dia: rotulo, day: rotulo, items: [] });
    }
    gruposMap.get(key).items.push({
      ...item,
      horaFormatada: hora,
    });
  });

  return [...gruposMap.values()];
}

export function calcularIndicadoresHistorico(historico, dataReferencia = new Date()) {
  if (!Array.isArray(historico) || historico.length === 0) {
    return {
      buscasNoMes: 0,
      buscasMes: 0,
      termosDiferentes: 0,
      termosUnicos: 0,
      lojasVisitadas: 0,
    };
  }

  const ref = new Date(dataReferencia);
  const mesRef = ref.getMonth();
  const anoRef = ref.getFullYear();

  let buscasNoMes = 0;
  const termos = new Set();
  const lojas = new Set();

  historico.forEach((h) => {
    const dt = h?.dataPesquisa ? new Date(h.dataPesquisa) : null;
    if (dt && !Number.isNaN(dt.getTime())) {
      if (dt.getMonth() === mesRef && dt.getFullYear() === anoRef) {
        buscasNoMes += 1;
      }
    } else {
      buscasNoMes += 1;
    }

    const termoNorm = normalizarTexto(h?.termoPesquisa);
    if (termoNorm) termos.add(termoNorm);

    if (h?.lojaId) lojas.add(String(h.lojaId));
  });

  return {
    buscasNoMes,
    buscasMes: buscasNoMes,
    termosDiferentes: termos.size,
    termosUnicos: termos.size,
    lojasVisitadas: lojas.size,
  };
}

export function calcularIndicadoresProdutosLoja(meusProdutos = [], arg2 = [], arg3 = null) {
  const lista = Array.isArray(meusProdutos) ? meusProdutos : [];
  const calledWithOfertasLojaAndTodas = Array.isArray(arg3);
  const ofertas = calledWithOfertasLojaAndTodas
    ? arg3
    : Array.isArray(arg2)
      ? arg2
      : [];
  const ofertasLojaExplicitas =
    calledWithOfertasLojaAndTodas && Array.isArray(arg2) ? arg2 : null;
  const lojaId = calledWithOfertasLojaAndTodas
    ? (lista[0]?.lojaId ?? lista[0]?.LojaId ?? ofertasLojaExplicitas?.[0]?.lojaId ?? null)
    : arg3;

  const ofertasDaLojaPorProduto = new Map();
  const todasOfertasPorProduto = new Map();

  if (ofertasLojaExplicitas) {
    ofertasLojaExplicitas.forEach((o) => {
      const pid = String(o?.produtoId ?? '');
      if (!pid) return;
      const atual = ofertasDaLojaPorProduto.get(pid);
      if (!atual || Number(o.preco) < Number(atual.preco)) {
        ofertasDaLojaPorProduto.set(pid, o);
      }
    });
  }

  ofertas.forEach((o) => {
    const pid = String(o?.produtoId ?? '');
    if (!pid) return;
    if (!todasOfertasPorProduto.has(pid)) todasOfertasPorProduto.set(pid, []);
    todasOfertasPorProduto.get(pid).push(o);

    if (!ofertasLojaExplicitas && lojaId && String(o?.lojaId) === String(lojaId)) {
      const atual = ofertasDaLojaPorProduto.get(pid);
      if (!atual || Number(o.preco) < Number(atual.preco)) {
        ofertasDaLojaPorProduto.set(pid, o);
      }
    }
  });

  let estoqueBaixo = 0;
  let semEstoque = 0;
  let primeiroLugarCount = 0;

  const produtosEnriquecidos = lista.map((p) => {
    const pid = String(p?.id ?? '');
    const ofertaMinha = ofertasDaLojaPorProduto.get(pid);

    const qtd =
      ofertaMinha?.quantidadeEstoque != null
        ? Number(ofertaMinha.quantidadeEstoque)
        : p?.quantidadeEstoque != null
          ? Number(p.quantidadeEstoque)
          : p?.estoque != null
            ? Number(p.estoque)
            : null;
    const disp = ofertaMinha ? ofertaMinha.disponivel !== false : p?.disponivel !== false;

    if (ofertaMinha) {
      if (!disp || (qtd != null && qtd <= 0)) {
        semEstoque += 1;
      } else if (qtd != null && qtd > 0 && qtd < 10) {
        estoqueBaixo += 1;
      }
    }

    const meuPreco = Number(ofertaMinha?.preco ?? p?.preco ?? 0);
    const ofertasDoProduto = todasOfertasPorProduto.get(pid) || [];
    const precosValidos = ofertasDoProduto
      .map((o) => Number(o.preco))
      .filter((v) => Number.isFinite(v) && v > 0);

    if (precosValidos.length > 0 && Number.isFinite(meuPreco) && meuPreco > 0) {
      const menorMercado = Math.min(...precosValidos);
      if (meuPreco <= menorMercado + 0.005) {
        primeiroLugarCount += 1;
      }
    } else if (Number.isFinite(meuPreco) && meuPreco > 0) {
      primeiroLugarCount += 1;
    }

    const precosOrdenados = [
      ...new Set(
        [meuPreco, ...precosValidos]
          .filter((v) => Number.isFinite(v) && v > 0)
          .sort((a, b) => a - b)
      ),
    ];
    const posicaoRanking =
      precosOrdenados.length > 0
        ? Math.max(
            1,
            precosOrdenados.findIndex((v) => Math.abs(v - meuPreco) < 0.005) + 1
          ) || 1
        : 1;

    return {
      ...p,
      precoEfetivo: Number.isFinite(meuPreco) ? meuPreco : 0,
      estoque: qtd,
      disponivel: disp,
      posicaoRanking,
    };
  });

  const percentualPrimeiroLugar =
    lista.length > 0 ? Math.round((primeiroLugarCount / lista.length) * 100) : 0;

  return {
    ativos: lista.length,
    produtosAtivos: lista.length,
    estoqueBaixo,
    semEstoque,
    percentualPrimeiroLugar,
    produtosEnriquecidos,
    ofertasDaLojaPorProduto,
    todasOfertasPorProduto,
  };
}

export function calcularCompetitividadePrecos(meusProdutos = [], todasOfertas = [], lojaId = null) {
  const { ofertasDaLojaPorProduto, todasOfertasPorProduto } = calcularIndicadoresProdutosLoja(
    meusProdutos,
    todasOfertas,
    lojaId
  );

  return (meusProdutos || [])
    .map((p) => {
      const pid = String(p?.id ?? '');
      const nome = p?.nome || p?.nomeProduto || 'Produto';
      const ofertaMinha = ofertasDaLojaPorProduto.get(pid);
      const meuPreco = Number(ofertaMinha?.preco ?? p?.preco ?? 0);

      const ofertasProduto = (todasOfertasPorProduto.get(pid) || []).filter(
        (o) => Number.isFinite(Number(o?.preco)) && Number(o.preco) > 0
      );

      const concorrentes = ofertasProduto.filter(
        (o) => !lojaId || String(o.lojaId) !== String(lojaId)
      );

      const baseComparacao = concorrentes.length > 0 ? concorrentes : ofertasProduto;
      const mediaMercado =
        baseComparacao.length > 0
          ? baseComparacao.reduce((acc, o) => acc + Number(o.preco), 0) / baseComparacao.length
          : meuPreco;

      const diferencaPercentual =
        mediaMercado > 0 ? Number((((meuPreco - mediaMercado) / mediaMercado) * 100).toFixed(1)) : 0;

      const precosOrdenados = [
        ...new Set(
          [meuPreco, ...ofertasProduto.map((o) => Number(o.preco))]
            .filter((v) => Number.isFinite(v) && v > 0)
            .sort((a, b) => a - b)
        ),
      ];
      const posicaoRanking =
        Math.max(
          1,
          precosOrdenados.findIndex((v) => Math.abs(v - meuPreco) < 0.005) + 1
        ) || 1;

      return {
        produtoId: pid,
        nome,
        meuPreco,
        mediaMercado: Number(mediaMercado.toFixed(2)),
        diferencaPercentual,
        posicaoRanking,
        temConcorrentes: concorrentes.length > 0,
      };
    })
    .filter((item) => item.meuPreco > 0);
}

export function cruzarTermosMaisProcuradosComCatalogo(relatorio = [], meusProdutos = []) {
  if (!Array.isArray(relatorio) || relatorio.length === 0) return [];
  const produtosNorm = (meusProdutos || []).map((p) => ({
    ...p,
    texto: normalizarTexto(`${p?.nome || p?.nomeProduto || ''} ${p?.marca || ''}`),
  }));

  const maxQtd = Math.max(
    1,
    ...relatorio.map((r) => Number(r?.quantidade ?? r?.Quantidade ?? 0))
  );

  return relatorio.map((r) => {
    const termo = r?.termo ?? r?.Termo ?? '';
    const qtd = Number(r?.quantidade ?? r?.Quantidade ?? 0);
    const termoNorm = normalizarTexto(termo);
    const emCatalogo =
      Boolean(termoNorm) &&
      produtosNorm.some(
        (p) => p.texto.includes(termoNorm) || termoNorm.includes(p.texto.split(' ')[0] || '__')
      );

    return {
      termo,
      quantidade: qtd,
      ultimaPesquisa: r?.ultimaPesquisa ?? r?.UltimaPesquisa ?? null,
      emCatalogo,
      percentualBarra: Math.max(8, Math.round((qtd / maxQtd) * 100)),
    };
  });
}
