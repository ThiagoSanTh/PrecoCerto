import {
  FlatList,
  ActivityIndicator,
  View,
  Text,
  TextInput,
  Pressable,
  Image,
  ScrollView,
  Linking,
  Platform,
  StyleSheet,
  Alert,
} from 'react-native';
import { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { listarFeedComStale, listarFeed } from '../../services/feedService';
import { listarLojasParaFeedMapa } from '../../services/lojaService';
import {
  registrarPesquisa,
  listarUltimosTermosCliente,
} from '../../services/historicoService';
import {
  adicionarFavorito,
  listarFavoritosCliente,
  removerFavoritoProduto,
} from '../../services/favoritoService';
import { abrirConversa } from '../../services/chatService';
import { navegarParaChat } from '../../navigation/chatNavigation';
import { redirecionarParaCadastro } from '../../navigation/authGate';
import {
  solicitarLocalizacaoGps,
  obterMensagemErroLocalizacao,
  STATUS_LOCALIZACAO,
} from '../../services/locationService';
import { obterClima, normalizarCoordenadasClima } from '../../services/weatherService';
import { useAuth } from '../../context/AuthContext';
import {
  irParaLogin,
  setPendingAuthAction,
  clearPendingAuthAction,
  setCompraPendente,
  peekCompraPendente,
  consumeCompraPendente,
} from '../../navigation/authIntent';
import { useTheme } from '../../context/ThemeContext';
import { useLayoutProfile } from '../../hooks/useLayoutProfile';
import { mapApiError } from '../../utils/apiErrorUtils';
import LojasMapView from '../../components/LojasMapView';
import { MODO_LISTA, MODO_MAPA } from '../../components/feed/MapSearchOverlay';
import WeatherCard from '../../components/feed/WeatherCard';
import { FormScreen, ListCardText } from '../../components/form';
import {
  AiBannerCard,
  PillBadge,
  SegmentedControl,
} from '../../components/ui/DesignPrimitives';
import { montarMapaBuscaPorLoja } from '../../utils/mapaPinUtils';
import {
  BAIRROS_SAQUAREMA,
  COORDENADAS_SAQUAREMA,
  formatarPrecoBrl,
  obterBairroReferencia,
  resolverLocalizacaoReferencia,
} from '../../utils/mapaUtils';
import { montarUrlRotaGoogleMaps } from '../../utils/geo';
import {
  calcularEconomiaBusca,
  enriquecerEOrdenarResultadosBusca,
} from '../../utils/insights';
import { fonts, inputFontSize, radii, shadows, tabularNums } from '../../theme';

const DEBOUNCE_BUSCA_MS = 400;
const DEBOUNCE_HISTORICO_MS = 1200;
const PAGE_SIZE = 20;
const MAX_PRODUTOS_POR_PIN = 4;
const DEFAULT_CHIPS = [
  'Café',
  'Arroz',
  'Leite',
  'Fralda',
  'Ração',
  'Limpeza',
];

export default function SearchScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const [termoBusca, setTermoBusca] = useState('');
  const [produtos, setProdutos] = useState([]);
  const [lojas, setLojas] = useState([]);
  const [localizacaoCliente, setLocalizacaoCliente] = useState(null);
  const [localizacaoManual, setLocalizacaoManual] = useState(null);
  const [statusGps, setStatusGps] = useState(null);
  const [mensagemGps, setMensagemGps] = useState(null);
  const [mostrarSeletorBairro, setMostrarSeletorBairro] = useState(false);
  const [modoVisualizacao, setModoVisualizacao] = useState(MODO_LISTA);
  const [ordenarPor, setOrdenarPor] = useState('contextual');
  const [urgencia, setUrgencia] = useState('baixa');
  const [apenasPromocao, setApenasPromocao] = useState(false);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [focoRotaKey, setFocoRotaKey] = useState(0);
  const [cardMapaRecolhido, setCardMapaRecolhido] = useState(false);
  const [chipsSugestao, setChipsSugestao] = useState(DEFAULT_CHIPS);
  const [abrindoChatId, setAbrindoChatId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [buscando, setBuscando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [feedError, setFeedError] = useState(null);
  const [catalogoIndisponivel, setCatalogoIndisponivel] = useState(false);
  const [favoritosIds, setFavoritosIds] = useState(() => new Set());
  const [clima, setClima] = useState({ status: 'loading', data: null });
  const [gpsResolvido, setGpsResolvido] = useState(false);
  const {
    session,
    isCliente,
    sincronizarGpsCliente,
    userLocation,
    locationStatus,
    locationMessage,
    selecionarLocalizacaoManual,
  } = useAuth();
  const { colors } = useTheme();
  const { useSplitView, useSidebarNav } = useLayoutProfile();

  const clienteId = isCliente ? session?.perfil?.id : null;
  const buscaIdRef = useRef(0);
  const feedErroLogadoRef = useRef(false);
  const climaReqRef = useRef(0);
  const termoAtivo = termoBusca.trim();
  const termoAtivoRef = useRef(termoAtivo);
  termoAtivoRef.current = termoAtivo;
  const primeiraBuscaRef = useRef(true);

  useEffect(() => {
    const inicial = route?.params?.termoInicial;
    if (typeof inicial === 'string' && inicial.trim()) {
      setTermoBusca(inicial.trim());
      navigation.setParams?.({ termoInicial: undefined });
    }
  }, [route?.params?.termoInicial, navigation]);

  const carregarLojasMapa = useCallback(async () => {
    try {
      const lista = await listarLojasParaFeedMapa();
      setLojas(Array.isArray(lista) ? lista : []);
    } catch {
      setLojas([]);
    }
  }, []);

  const carregarTermosRecentes = useCallback(async () => {
    if (!clienteId) {
      setChipsSugestao(DEFAULT_CHIPS);
      return;
    }
    try {
      const recentes = await listarUltimosTermosCliente(clienteId, 6);
      const limpos = (Array.isArray(recentes) ? recentes : [])
        .map((t) => (typeof t === 'string' ? t.trim() : t?.termoPesquisa?.trim()))
        .filter(Boolean);
      const combinados = [...new Set([...limpos, ...DEFAULT_CHIPS])].slice(0, 6);
      setChipsSugestao(combinados.length > 0 ? combinados : DEFAULT_CHIPS);
    } catch {
      setChipsSugestao(DEFAULT_CHIPS);
    }
  }, [clienteId]);

  const carregarGps = useCallback(async () => {
    try {
      const res = await solicitarLocalizacaoGps();
      if (res.ok && res.coords) {
        setLocalizacaoCliente({
          latitude: res.latitude,
          longitude: res.longitude,
          origem: 'gps',
        });
        setStatusGps(STATUS_LOCALIZACAO.GRANTED);
        setMensagemGps(null);
      } else {
        setLocalizacaoCliente(null);
        setStatusGps(res.status || STATUS_LOCALIZACAO.UNAVAILABLE);
        setMensagemGps(
          res.mensagem || obterMensagemErroLocalizacao(res.status)
        );
      }
    } catch {
      setLocalizacaoCliente(null);
      setStatusGps(STATUS_LOCALIZACAO.UNAVAILABLE);
      setMensagemGps(
        obterMensagemErroLocalizacao(STATUS_LOCALIZACAO.UNAVAILABLE)
      );
    } finally {
      setGpsResolvido(true);
    }
  }, []);

  function handleSelecionarBairroManual(bairroOuId) {
    const bairro = obterBairroReferencia(bairroOuId);
    if (!bairro) return;
    const locManual = {
      ...bairro,
      origem: 'manual',
      bairroId: bairro.id,
      bairroNome: bairro.nome,
      label: `${bairro.nome}, Saquarema - RJ`,
    };
    setLocalizacaoManual(locManual);
    selecionarLocalizacaoManual?.(locManual);
    setMostrarSeletorBairro(false);
  }

  function handleLimparBairroManual() {
    setLocalizacaoManual(null);
    selecionarLocalizacaoManual?.(null);
    carregarGps();
  }

  const carregarFavoritos = useCallback(async () => {
    if (!clienteId) {
      setFavoritosIds(new Set());
      return;
    }
    try {
      const res = await listarFavoritosCliente(clienteId, 1, 100);
      const ids = new Set(
        (res.items || [])
          .map((f) => String(f.produtoId))
          .filter((id) => id && id !== 'undefined')
      );
      setFavoritosIds(ids);
    } catch (error) {
      console.error('carregar favoritos:', error?.message || error);
    }
  }, [clienteId]);

  function registrarBuscaExecutada(termo, extra = {}) {
    if (!clienteId || !termo) return;
    registrarPesquisa(clienteId, termo, extra).catch((error) => {
      console.error('registrar pesquisa:', error?.message || error);
    });
  }

  const carregarFeed = useCallback(
    async (termo = '', pagina = 1, append = false, useStale = false) => {
      const loader = pagina === 1 && !append ? setLoading : setCarregandoMais;
      loader(true);
      try {
        let resultado;
        if (useStale && pagina === 1 && !append) {
          const res = await listarFeedComStale({
            page: pagina,
            pageSize: PAGE_SIZE,
            termo,
          });
          resultado = res.data;
        } else {
          resultado = await listarFeed({
            page: pagina,
            pageSize: PAGE_SIZE,
            termo,
            force: true,
          });
        }

        setPage(resultado.page);
        setHasNext(resultado.hasNext);
        setProdutos((prev) =>
          append ? [...prev, ...resultado.items] : resultado.items
        );
        setFeedError(null);
        setCatalogoIndisponivel(false);
        feedErroLogadoRef.current = false;
      } catch (error) {
        if (pagina === 1 && !append && error?.response?.status === 401) {
          setProdutos([]);
          setHasNext(false);
          setFeedError(null);
          setCatalogoIndisponivel(true);
          return;
        }
        if (!feedErroLogadoRef.current) {
          console.error('carregar feed:', error.message);
          feedErroLogadoRef.current = true;
        }
        if (pagina === 1 && !append) {
          setCatalogoIndisponivel(false);
          setFeedError(mapApiError(error));
        }
      } finally {
        loader(false);
        setBuscando(false);
      }
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      carregarFeed(termoAtivoRef.current, 1, false, true);
      carregarLojasMapa();
      carregarGps();
      carregarFavoritos();
      carregarTermosRecentes();
      if (isCliente) sincronizarGpsCliente();
    }, [
      isCliente,
      carregarFeed,
      carregarLojasMapa,
      carregarGps,
      carregarFavoritos,
      carregarTermosRecentes,
      sincronizarGpsCliente,
    ])
  );

  const localizacaoAtiva = useMemo(
    () =>
      resolverLocalizacaoReferencia({
        manualLocation:
          localizacaoManual ||
          (userLocation?.origem === 'manual' ? userLocation : null),
        gpsLocation:
          localizacaoCliente ||
          (userLocation?.origem === 'gps' ? userLocation : null),
        fallbackPadrao: false,
      }),
    [localizacaoManual, localizacaoCliente, userLocation]
  );

  const coordsClima = useMemo(
    () =>
      normalizarCoordenadasClima(
        localizacaoAtiva?.latitude ?? COORDENADAS_SAQUAREMA.latitude,
        localizacaoAtiva?.longitude ?? COORDENADAS_SAQUAREMA.longitude
      ),
    [localizacaoAtiva?.latitude, localizacaoAtiva?.longitude]
  );

  useFocusEffect(
    useCallback(() => {
      const req = ++climaReqRef.current;
      if (!coordsClima) {
        setClima({
          status: gpsResolvido ? 'sem-localizacao' : 'loading',
          data: null,
          fatorClimatico: 1.0,
          chuva: false,
        });
        return undefined;
      }
      setClima((prev) =>
        prev.data
          ? prev
          : { status: 'loading', data: null, fatorClimatico: 1.0, chuva: false }
      );
      obterClima(coordsClima).then((res) => {
        if (climaReqRef.current === req) setClima(res);
      });
      return undefined;
    }, [coordsClima, gpsResolvido])
  );

  const executarBusca = useCallback(
    async (termo) => {
      const buscaId = ++buscaIdRef.current;
      setBuscando(true);
      await carregarFeed(termo, 1, false, false);
      if (buscaId !== buscaIdRef.current) return;
    },
    [carregarFeed]
  );

  useEffect(() => {
    if (!termoAtivo) {
      buscaIdRef.current += 1;
      setBuscando(false);
      if (primeiraBuscaRef.current) {
        primeiraBuscaRef.current = false;
        return undefined;
      }
      carregarFeed('', 1, false, true);
      return undefined;
    }

    primeiraBuscaRef.current = false;
    const buscaTimer = setTimeout(() => executarBusca(termoAtivo), DEBOUNCE_BUSCA_MS);
    const historicoTimer = setTimeout(
      () => registrarBuscaExecutada(termoAtivo),
      DEBOUNCE_HISTORICO_MS
    );
    return () => {
      clearTimeout(buscaTimer);
      clearTimeout(historicoTimer);
    };
  }, [termoAtivo, executarBusca, carregarFeed]);

  async function handleSearch() {
    if (!termoAtivo) {
      await carregarFeed('', 1, false, true);
      return;
    }

    if (isCliente) sincronizarGpsCliente()?.catch?.(() => {});
    await executarBusca(termoAtivo);
    registrarBuscaExecutada(termoAtivo);
  }

  function handleChipPress(chip) {
    if (termoBusca.trim().toLowerCase() === chip.toLowerCase()) {
      setTermoBusca('');
    } else {
      setTermoBusca(chip);
    }
  }

  function carregarMais() {
    if (!hasNext || carregandoMais || loading) return;
    carregarFeed(termoAtivo, page + 1, true, false);
  }

  const produtosEnriquecidos = useMemo(
    () =>
      enriquecerEOrdenarResultadosBusca(produtos, lojas, localizacaoAtiva, {
        ordenarPor,
        apenasPromocao,
        urgencia,
        clima,
      }),
    [produtos, lojas, localizacaoAtiva, ordenarPor, apenasPromocao, urgencia, clima]
  );

  const economiaInfo = useMemo(
    () => calcularEconomiaBusca(produtosEnriquecidos),
    [produtosEnriquecidos]
  );

  const compraPendenteIdRef = useRef(peekCompraPendente());
  if (session && route.params?.retomarCompraId) {
    compraPendenteIdRef.current = String(route.params.retomarCompraId);
    setCompraPendente(compraPendenteIdRef.current);
  } else if (peekCompraPendente()) {
    compraPendenteIdRef.current = peekCompraPendente();
  }

  useEffect(() => {
    const pendente = compraPendenteIdRef.current;
    if (produtosEnriquecidos.length === 0) {
      if (!pendente) setSelectedId(null);
      return;
    }
    if (pendente) {
      const achou = produtosEnriquecidos.some((p) => String(p.id) === pendente);
      if (!achou) return;
      if (String(selectedId) !== pendente) setSelectedId(pendente);
      compraPendenteIdRef.current = null;
      consumeCompraPendente();
      return;
    }
    const existe = produtosEnriquecidos.some(
      (p) => String(p.id) === String(selectedId)
    );
    if (!existe) setSelectedId(produtosEnriquecidos[0].id);
  }, [produtosEnriquecidos, selectedId]);

  const selectedItem = useMemo(() => {
    const pendente = compraPendenteIdRef.current;
    if (pendente) {
      return (
        produtosEnriquecidos.find((p) => String(p.id) === pendente) || null
      );
    }
    return (
      produtosEnriquecidos.find((p) => String(p.id) === String(selectedId)) ||
      produtosEnriquecidos[0] ||
      null
    );
  }, [produtosEnriquecidos, selectedId]);

  const lojaIdsDestaque = useMemo(() => {
    if (selectedItem?.lojaId) return [String(selectedItem.lojaId)];
    if (!termoAtivo) return null;
    const ids = new Set(produtosEnriquecidos.map((p) => p.lojaId).filter(Boolean));
    return [...ids].map(String);
  }, [produtosEnriquecidos, termoAtivo, selectedItem]);

  const { produtosPorLoja, imagemPinPorLoja } = useMemo(
    () => montarMapaBuscaPorLoja(produtosEnriquecidos, termoAtivo, MAX_PRODUTOS_POR_PIN),
    [produtosEnriquecidos, termoAtivo]
  );

  function abrirProduto(productId, produto) {
    const id = productId ?? produto?.id ?? produto?.Id;
    if (!id) return;

    if (clienteId && termoAtivo) {
      registrarBuscaExecutada(termoAtivo, {
        produtoId: id,
        lojaId: produto?.lojaId ?? null,
      });
    }
    navigation.navigate({
      name: 'ProductDetail',
      params: { productId: String(id) },
      merge: true,
    });
  }

  function abrirProdutoDoMapa(productId) {
    const produto = produtosEnriquecidos.find(
      (p) => String(p.id) === String(productId)
    );
    if (produto) {
      setSelectedId(produto.id);
      setCardMapaRecolhido(false);
    }
    abrirProduto(productId, produto);
  }

  function abrirCatalogoLoja(lojaId) {
    if (!lojaId) return;
    const loja = lojas.find((l) => String(l.id ?? l.Id) === String(lojaId));
    navigation.navigate({
      name: 'StoreCatalog',
      params: {
        lojaId: String(lojaId),
        lojaNome: loja?.nomeFantasia || loja?.NomeFantasia,
      },
      merge: true,
    });
  }

  function handleSelectStoreFromMap(lojaId) {
    if (!lojaId) return;
    const match = produtosEnriquecidos.find(
      (p) => String(p.lojaId) === String(lojaId)
    );
    if (match) {
      setSelectedId(match.id);
      setCardMapaRecolhido(false);
    }
  }

  function focarRotaNoMapa(item) {
    if (!item) return;
    setSelectedId(item.id);
    setCardMapaRecolhido(false);
    if (!useSplitView) {
      setModoVisualizacao(MODO_MAPA);
    }
    setFocoRotaKey((k) => k + 1);
  }

  async function abrirRotaParaItem(item) {
    if (!item) return;
    const url = montarUrlRotaGoogleMaps({
      destinoLat: item.latitudeLoja ?? item.lojaLat,
      destinoLng: item.longitudeLoja ?? item.lojaLng,
      enderecoDestino: item.lojaEnderecoTexto || item.lojaNome || item.nome,
      origemLat: coordsClima?.latitude,
      origemLng: coordsClima?.longitude,
    });
    if (!url) {
      Alert.alert('Rota', 'Endereço da loja não disponível para rota.');
      return;
    }
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Rota', 'Não foi possível abrir o aplicativo de mapas.');
    }
  }

  function pedirCompra(item, screen = 'Search') {
    if (!item || session) return;
    setCompraPendente(item.id);
    setPendingAuthAction({
      type: 'comprar',
      screen,
      item: {
        id: item.id,
        lojaId: item.lojaId ?? null,
        lojaNome: item.lojaNome ?? null,
        nome: item.nome ?? null,
      },
    });
    irParaLogin(navigation);
  }

  useEffect(() => {
    if (!route.params?.retomarCompraId) return undefined;
    navigation.setParams?.({ retomarCompraId: undefined });
    return undefined;
  }, [route.params?.retomarCompraId, navigation]);

  async function handleAbrirChatItem(item) {
    if (!item) return;
    if (!session) {
      redirecionarParaCadastro(navigation);
      return;
    }
    if (!clienteId) {
      Alert.alert(
        'Chat',
        'O chat é da conta de cliente. Troque para o modo cliente para conversar com a loja.'
      );
      return;
    }
    const loja = lojas.find((l) => String(l.id ?? l.Id) === String(item.lojaId));
    const lojaCodigo =
      item.lojaCodigoPublico ||
      loja?.codigoPublico ||
      loja?.CodigoPublico ||
      item.lojaId;

    if (!lojaCodigo) {
      Alert.alert('Chat', 'Loja não identificada para este produto.');
      return;
    }

    setAbrindoChatId(String(item.id));
    try {
      const data = await abrirConversa(lojaCodigo, { produtoId: item.id });
      navegarParaChat(navigation, {
        conversaCodigo: data.codigoPublico,
        titulo: item.lojaNome || loja?.nomeFantasia || 'Loja',
      });
    } catch (error) {
      const detalhe = error?.response?.data?.message;
      Alert.alert('Chat', detalhe || 'Não foi possível iniciar a conversa com a loja.');
    } finally {
      setAbrindoChatId(null);
    }
  }

  async function handleFavorito(item) {
    if (!session) {
      redirecionarParaCadastro(navigation);
      return;
    }
    if (!clienteId || !item?.id) return;
    const id = String(item.id);
    const jaFavorito = favoritosIds.has(id);
    setFavoritosIds((prev) => {
      const next = new Set(prev);
      if (jaFavorito) next.delete(id);
      else next.add(id);
      return next;
    });
    try {
      if (jaFavorito) {
        await removerFavoritoProduto(clienteId, id);
      } else {
        await adicionarFavorito({
          clienteId,
          produtoId: id,
          lojaId: item.lojaId ?? null,
        });
      }
    } catch (error) {
      console.error('favorito:', error?.message || error);
      setFavoritosIds((prev) => {
        const next = new Set(prev);
        if (jaFavorito) next.add(id);
        else next.delete(id);
        return next;
      });
      const status = error?.response?.status;
      Alert.alert(
        'Favoritos',
        status === 403
          ? 'Não foi possível favoritar neste modo. Entre de novo e tente outra vez.'
          : 'Não foi possível atualizar os favoritos.'
      );
    }
  }

  const cidadeHeader = useMemo(() => {
    if (localizacaoAtiva?.origem === 'manual' && localizacaoAtiva?.bairroNome) {
      return `${localizacaoAtiva.bairroNome}, Saquarema`;
    }
    if (clima.data?.localidade?.cidade) {
      return [clima.data.localidade.cidade, clima.data.localidade.estado]
        .filter(Boolean)
        .join(', ');
    }
    return 'Centro, Saquarema';
  }, [localizacaoAtiva, clima.data]);

  const avisoGpsAtivo = useMemo(() => {
    if (localizacaoAtiva?.origem === 'manual') return null;
    const msg = mensagemGps || locationMessage;
    if (msg) return msg;
    const st = statusGps || locationStatus;
    if (st && st !== STATUS_LOCALIZACAO.GRANTED && st !== 'manual') {
      return obterMensagemErroLocalizacao(st);
    }
    return null;
  }, [localizacaoAtiva?.origem, mensagemGps, locationMessage, statusGps, locationStatus]);

  function alternarOrdenacao() {
    setOrdenarPor((prev) =>
      prev === 'contextual' ? 'preco' : prev === 'preco' ? 'distancia' : 'contextual'
    );
  }

  function renderResultCard({ item }) {
    const isSelected = String(item.id) === String(selectedItem?.id);
    const ehFavorito = favoritosIds.has(String(item.id));
    const temDesconto =
      item.precoAnterior != null && Number(item.precoAnterior) > Number(item.preco);

    return (
      <Pressable
        onPress={() => {
          if (useSplitView) {
            if (isSelected) {
              abrirProduto(item.id, item);
            } else {
              setSelectedId(item.id);
            }
          } else {
            setSelectedId(item.id);
            abrirProduto(item.id, item);
          }
        }}
        style={({ hovered }) => [
          styles.resultCard,
          {
            backgroundColor: colors.card,
            borderColor: isSelected
              ? colors.primary
              : hovered
                ? 'rgba(14, 124, 102, 0.45)'
                : colors.border,
          },
          isSelected && styles.resultCardSelected,
          isSelected &&
            Platform.OS === 'web' && {
              boxShadow:
                '0 0 0 1px #0E7C66, 0 8px 24px -8px rgba(15, 29, 34, 0.12)',
            },
        ]}
      >
        <View style={styles.resultRow}>
          <View
            style={[
              styles.storeIconWrap,
              { backgroundColor: colors.surfaceSubtle },
            ]}
          >
            {item.imagemUrl ? (
              <Image source={{ uri: item.imagemUrl }} style={styles.productThumb} />
            ) : (
              <Ionicons name="storefront-outline" size={20} color={colors.primary} />
            )}
          </View>

          <View style={styles.resultMain}>
            <View style={styles.storeTitleRow}>
              <Text
                style={[styles.storeName, { color: colors.text }]}
                numberOfLines={1}
              >
                {item.lojaNome || 'Loja parceira'}
              </Text>
              {item.melhorPreco ? (
                <PillBadge label="MELHOR PREÇO" variant="highlight" />
              ) : null}
            </View>

            <Text
              style={[styles.productName, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              {item.nome}
            </Text>

            <View style={styles.metaRow}>
              {item.distanciaFormatada ? (
                <View style={styles.metaItem}>
                  <Ionicons
                    name="location-outline"
                    size={12}
                    color={colors.textMuted}
                  />
                  <Text style={[styles.metaText, { color: colors.textMuted }]}>
                    {item.distanciaFormatada}
                  </Text>
                </View>
              ) : null}

              {item.caminhadaFormatada ? (
                <View style={styles.metaItem}>
                  <Ionicons
                    name="walk-outline"
                    size={12}
                    color={colors.textMuted}
                  />
                  <Text style={[styles.metaText, { color: colors.textMuted }]}>
                    {item.caminhadaFormatada}
                  </Text>
                </View>
              ) : null}

              {item.notaLoja != null ? (
                <View style={styles.metaItem}>
                  <Ionicons name="star" size={12} color={colors.chart4 || colors.warning} />
                  <Text style={[styles.metaText, tabularNums, { color: colors.textMuted }]}>
                    {Number(item.notaLoja).toFixed(1)}
                  </Text>
                </View>
              ) : null}

              <Text
                style={[
                  styles.metaStatus,
                  {
                    color:
                      item.disponivel === false
                        ? colors.destructive
                        : colors.success,
                  },
                ]}
              >
                {item.disponivel === false ? 'Indisponível' : 'Disponível'}
              </Text>

              <Pressable
                onPress={(e) => {
                  e?.stopPropagation?.();
                  abrirProduto(item.id, item);
                }}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Ver produto"
                style={styles.verDetalhesBtn}
              >
                <Text style={[styles.verDetalhesLink, { color: colors.primary }]}>
                  Ver produto →
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.priceColumn}>
            <Text style={[styles.priceValue, tabularNums, { color: colors.text }]}>
              {formatarPrecoBrl(item.preco)}
            </Text>
            {temDesconto ? (
              <Text style={[styles.oldPriceValue, tabularNums, { color: colors.textMuted }]}>
                {formatarPrecoBrl(item.precoAnterior)}
              </Text>
            ) : null}
            {clienteId || !session ? (
              <Pressable
                onPress={(e) => {
                  e?.stopPropagation?.();
                  handleFavorito(item);
                }}
                hitSlop={8}
                style={styles.cardFavBtn}
                accessibilityRole="button"
                accessibilityLabel={
                  ehFavorito ? 'Remover dos favoritos' : 'Adicionar aos favoritos'
                }
              >
                <Ionicons
                  name={ehFavorito ? 'heart' : 'heart-outline'}
                  size={17}
                  color={ehFavorito ? colors.danger : colors.textMuted}
                />
              </Pressable>
            ) : !session ? (
              <Pressable
                onPress={(e) => {
                  e?.stopPropagation?.();
                  pedirCompra(item);
                }}
                accessibilityRole="button"
                accessibilityLabel="Comprar"
                style={({ pressed, focused }) => [
                  styles.comprarBtn,
                  { backgroundColor: colors.primary },
                  pressed && { opacity: 0.88 },
                  focused && styles.focusRing,
                ]}
              >
                <Text style={[styles.comprarBtnText, { color: colors.primaryForeground }]}>
                  Comprar
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  }

  function renderMapFloatingCard() {
    if (!selectedItem) return null;
    const ehFavorito = favoritosIds.has(String(selectedItem.id));
    const distanciaTrilha = [
      selectedItem.distanciaFormatada,
      selectedItem.caminhadaFormatada,
    ]
      .filter(Boolean)
      .join(' · ');

    if (!useSplitView && cardMapaRecolhido) {
      return (
        <Pressable
          onPress={() => setCardMapaRecolhido(false)}
          style={[
            styles.floatingStoreCollapsed,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Expandir detalhes da oferta selecionada"
        >
          <View style={styles.floatingCollapsedLeft}>
            <Ionicons name="storefront-outline" size={16} color={colors.primary} />
            <Text
              style={[styles.floatingCollapsedTitle, { color: colors.text }]}
              numberOfLines={1}
            >
              {selectedItem.lojaNome || 'Loja parceira'}
            </Text>
            <Text style={[styles.floatingCollapsedPrice, { color: colors.primary }]}>
              {formatarPrecoBrl(selectedItem.preco)}
            </Text>
          </View>
          <Ionicons name="chevron-up" size={18} color={colors.textMuted} />
        </Pressable>
      );
    }

    return (
      <View
        style={[
          styles.floatingStoreCard,
          !useSplitView && styles.floatingStoreCardMobile,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.floatingHeader}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.floatingEyebrow, { color: colors.primary }]} numberOfLines={1}>
              {distanciaTrilha || 'Disponível na região'}
            </Text>
            <Pressable
              onPress={() =>
                selectedItem.lojaId && abrirCatalogoLoja(selectedItem.lojaId)
              }
              accessibilityRole="button"
              style={styles.mapCardHit}
            >
              <Text
                style={[styles.floatingStoreTitle, { color: colors.text }]}
                numberOfLines={1}
              >
                {selectedItem.lojaNome || 'Loja parceira'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => abrirProduto(selectedItem.id, selectedItem)}
              accessibilityRole="button"
              style={styles.mapCardHit}
            >
              <Text
                style={[styles.floatingProductSub, { color: colors.textMuted }]}
                numberOfLines={1}
              >
                {selectedItem.nome} · ver detalhes
              </Text>
            </Pressable>
          </View>
          <View style={styles.floatingPriceRightCol}>
            {!useSplitView ? (
              <Pressable
                onPress={() => setCardMapaRecolhido(true)}
                hitSlop={10}
                style={[styles.collapseMapCardBtn, { backgroundColor: colors.surfaceSubtle }]}
                accessibilityRole="button"
                accessibilityLabel="Recolher card da loja"
              >
                <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
            <Text style={[styles.floatingPrice, tabularNums, { color: colors.text }]}>
              {formatarPrecoBrl(selectedItem.preco)}
            </Text>
          </View>
        </View>

        <View style={styles.floatingActions}>
          <Pressable
            onPress={() => focarRotaNoMapa(selectedItem)}
            style={[styles.routeBtn, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel="Como chegar"
          >
            <Ionicons
              name="navigate-outline"
              size={16}
              color={colors.primaryForeground}
            />
            <Text
              style={[
                styles.routeBtnText,
                { color: colors.primaryForeground },
              ]}
            >
              Como chegar
            </Text>
          </Pressable>

          <Pressable
            onPress={() => abrirRotaParaItem(selectedItem)}
            style={[
              styles.iconActionBtn,
              { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Abrir rota no Google Maps"
          >
            <Ionicons name="compass-outline" size={17} color={colors.text} />
          </Pressable>

          {clienteId || !session ? (
            <Pressable
              onPress={() => handleFavorito(selectedItem)}
              style={[
                styles.iconActionBtn,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                ehFavorito ? 'Remover dos favoritos' : 'Favoritar produto'
              }
            >
              <Ionicons
                name={ehFavorito ? 'heart' : 'heart-outline'}
                size={17}
                color={ehFavorito ? colors.danger : colors.text}
              />
            </Pressable>
          ) : null}

          {session ? (
            <Pressable
              onPress={() => handleAbrirChatItem(selectedItem)}
              disabled={abrindoChatId === String(selectedItem.id)}
              style={[
                styles.iconActionBtn,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Conversar com a loja"
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={17}
                color={colors.text}
              />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => pedirCompra(selectedItem)}
              accessibilityRole="button"
              accessibilityLabel="Comprar"
              style={({ pressed, focused }) => [
                styles.comprarBtn,
                { backgroundColor: colors.primary },
                pressed && { opacity: 0.88 },
                focused && styles.focusRing,
              ]}
            >
              <Text style={[styles.comprarBtnText, { color: colors.primaryForeground }]}>
                Comprar
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  function renderMapPanel() {
    return (
      <View style={[styles.mapPanel, { backgroundColor: colors.map }]}>
        <LojasMapView
          lojas={lojas}
          localizacaoCliente={localizacaoAtiva}
          lojaIdsDestaque={lojaIdsDestaque}
          lojaSelecionadaId={selectedItem?.lojaId || null}
          rotaAtiva={Boolean(selectedItem?.lojaId)}
          focoRotaKey={focoRotaKey}
          produtosPorLoja={produtosPorLoja}
          imagemPinPorLoja={imagemPinPorLoja}
          buscaAtiva={Boolean(termoAtivo)}
          onProductPress={abrirProdutoDoMapa}
          onStorePress={abrirCatalogoLoja}
          onStoreSelect={handleSelectStoreFromMap}
          edgeToEdge
          hideInternalCard
        />

        <View
          style={[
            styles.weatherFloatingWrap,
            !useSplitView && styles.weatherFloatingWrapMobile,
          ]}
          pointerEvents="box-none"
        >
          <WeatherCard
            status={clima.status}
            dados={clima.data}
            stale={clima.stale}
            compact={!useSplitView}
            style={styles.weatherFloatingCard}
          />
        </View>

        {renderMapFloatingCard()}
      </View>
    );
  }

  function renderSearchHeaderControls({ compactMapMode = false } = {}) {
    return (
      <View style={[styles.controlsSection, compactMapMode && styles.controlsSectionCompact]}>
        {/* Header Location + Title */}
        {!compactMapMode || !session ? (
          <View style={styles.headerTop}>
            {!compactMapMode ? (
              <View style={{ flex: 1 }}>
                <Pressable
                  onPress={() => setMostrarSeletorBairro((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel="Selecionar bairro ou referência em Saquarema"
                  style={styles.locationRow}
                >
                  <Ionicons name="navigate" size={13} color={colors.primary} />
                  <Text style={[styles.locationText, { color: colors.primary }]}>
                    {cidadeHeader} ▾
                  </Text>
                </Pressable>
                <Text style={[styles.heroTitle, { color: colors.text }]}>
                  O que você procura hoje?
                </Text>
              </View>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            <Pressable
              onPress={() => {
                if (!session) {
                  redirecionarParaCadastro(navigation);
                  return;
                }
                navigation.navigate('Favoritos');
              }}
              style={[
                styles.bellBtn,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Alertas de preço nos favoritos"
            >
              <Ionicons name="notifications-outline" size={18} color={colors.text} />
              {favoritosIds.size > 0 ? (
                <View style={[styles.bellDot, { backgroundColor: colors.primary }]} />
              ) : null}
            </Pressable>
          </View>
        ) : null}

        {/* Banner amigável de GPS + Fallback Manual de Bairro em Saquarema (RF02/RF10/CT02) */}
        {!compactMapMode && (avisoGpsAtivo || mostrarSeletorBairro || localizacaoAtiva?.origem === 'manual') ? (
          <View
            style={[
              styles.filterDrawer,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            {avisoGpsAtivo ? (
              <Text style={[styles.filterOptionText, { color: colors.text, width: '100%' }]}>
                {avisoGpsAtivo}
              </Text>
            ) : localizacaoAtiva?.origem === 'manual' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                <Text style={[styles.filterOptionText, { color: colors.text }]}>
                  Referência manual: {localizacaoAtiva.bairroNome} (Saquarema)
                </Text>
                <Pressable
                  onPress={handleLimparBairroManual}
                  accessibilityRole="button"
                  accessibilityLabel="Usar GPS atual"
                >
                  <Text style={[styles.filterOptionText, { color: colors.primary }]}>
                    Usar GPS
                  </Text>
                </Pressable>
              </View>
            ) : null}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
            >
              {BAIRROS_SAQUAREMA.map((bairro) => {
                const selecionado =
                  localizacaoAtiva?.origem === 'manual' &&
                  localizacaoAtiva?.bairroId === bairro.id;
                return (
                  <Pressable
                    key={bairro.id}
                    onPress={() => handleSelecionarBairroManual(bairro)}
                    accessibilityRole="button"
                    accessibilityLabel={`Bairro ${bairro.nome}`}
                    style={[
                      styles.filterOptionPill,
                      selecionado && {
                        backgroundColor: colors.primarySoft,
                        borderColor: colors.primary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterOptionText,
                        {
                          color: selecionado
                            ? colors.accentForeground
                            : colors.textMuted,
                        },
                      ]}
                    >
                      {bairro.nome}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Search Input Box */}
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: colors.card,
              borderColor: searchFocused ? colors.primary : colors.border,
            },
            searchFocused &&
              Platform.OS === 'web' && {
                boxShadow: '0 0 0 2px rgba(14, 124, 102, 0.22)',
              },
          ]}
        >
          <Ionicons name="search-outline" size={20} color={colors.textMuted} />
          <TextInput
            value={termoBusca}
            onChangeText={setTermoBusca}
            placeholder="Buscar produtos, marcas ou lojas"
            placeholderTextColor={colors.placeholder}
            onSubmitEditing={handleSearch}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            returnKeyType="search"
            style={[
              styles.searchInput,
              { color: colors.text },
              Platform.OS === 'web' ? { outlineStyle: 'none' } : null,
            ]}
          />
          {termoBusca.length > 0 ? (
            <Pressable
              onPress={() => setTermoBusca('')}
              style={styles.clearBtn}
              accessibilityRole="button"
              accessibilityLabel="Limpar busca"
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setMostrarFiltros((v) => !v)}
            hitSlop={8}
            style={[
              styles.filterBtn,
              {
                backgroundColor:
                  mostrarFiltros || apenasPromocao ? colors.primary : colors.ink,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Opções de ordenação e filtros"
          >
            <Ionicons
              name="options-outline"
              size={17}
              color={colors.inkForeground}
            />
          </Pressable>
        </View>

        {/* Collapsible Filter Panel */}
        {mostrarFiltros ? (
          <View
            style={[
              styles.filterDrawer,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Pressable
              onPress={() => setOrdenarPor('contextual')}
              style={[
                styles.filterOptionPill,
                ordenarPor === 'contextual' && {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterOptionText,
                  {
                    color:
                      ordenarPor === 'contextual'
                        ? colors.accentForeground
                        : colors.textMuted,
                  },
                ]}
              >
                Recomendado
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setOrdenarPor('preco')}
              style={[
                styles.filterOptionPill,
                ordenarPor === 'preco' && {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterOptionText,
                  {
                    color:
                      ordenarPor === 'preco'
                        ? colors.accentForeground
                        : colors.textMuted,
                  },
                ]}
              >
                Menor preço
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setOrdenarPor('distancia')}
              style={[
                styles.filterOptionPill,
                ordenarPor === 'distancia' && {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterOptionText,
                  {
                    color:
                      ordenarPor === 'distancia'
                        ? colors.accentForeground
                        : colors.textMuted,
                  },
                ]}
              >
                Mais próximo
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setApenasPromocao((v) => !v)}
              style={[
                styles.filterOptionPill,
                apenasPromocao && {
                  backgroundColor: colors.highlight,
                  borderColor: colors.highlight,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterOptionText,
                  {
                    color: apenasPromocao
                      ? colors.highlightForeground
                      : colors.textMuted,
                  },
                ]}
              >
                Só promoções
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setUrgencia((u) => (u === 'alta' ? 'baixa' : 'alta'))}
              style={[
                styles.filterOptionPill,
                urgencia === 'alta' && {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterOptionText,
                  {
                    color:
                      urgencia === 'alta'
                        ? colors.accentForeground
                        : colors.textMuted,
                  },
                ]}
              >
                {urgencia === 'alta' ? 'Urgência: Alta' : 'Urgência: Baixa'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Suggestion Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {chipsSugestao.map((chip) => {
            const ativo =
              termoBusca.trim().toLowerCase() === chip.toLowerCase();
            return (
              <Pressable
                key={chip}
                onPress={() => handleChipPress(chip)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={chip}
                style={[
                  styles.chip,
                  {
                    backgroundColor: ativo ? colors.primarySoft : colors.card,
                    borderColor: ativo ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    {
                      color: ativo
                        ? colors.accentForeground
                        : colors.textMuted,
                    },
                  ]}
                >
                  {chip}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Mobile/Tablet Portrait List / Map Switcher */}
        {!useSplitView ? (
          <View style={styles.mobileModeRow}>
            <SegmentedControl
              options={[
                { value: MODO_LISTA, label: 'Ofertas' },
                { value: MODO_MAPA, label: 'Mapa' },
              ]}
              value={modoVisualizacao}
              onChange={setModoVisualizacao}
            />
            {compactMapMode ? (
              <Text style={[styles.compactMapCount, { color: colors.textMuted }]}>
                {produtosEnriquecidos.length}{' '}
                {produtosEnriquecidos.length === 1 ? 'oferta' : 'ofertas'}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Banner de economia (cálculo determinístico, sem IA) */}
        {!compactMapMode && economiaInfo && economiaInfo.economia > 0 ? (
          <AiBannerCard
            icon="pricetag"
            onPress={() => {
              if (economiaInfo.melhorItem?.id) {
                setSelectedId(economiaInfo.melhorItem.id);
              }
            }}
          >
            <Text style={[styles.aiBannerText, { color: colors.inkForeground }]}>
              <Text style={styles.aiBannerBold}>
                Economize {formatarPrecoBrl(economiaInfo.economia)}
              </Text>{' '}
              comprando em {economiaInfo.melhorLojaNome}
              {economiaInfo.melhorCaminhada
                ? ` — a ${economiaInfo.melhorCaminhada} de você.`
                : '.'}
            </Text>
          </AiBannerCard>
        ) : null}

        {/* Count + Sort Header */}
        {!compactMapMode ? (
          <View style={styles.resultsBar}>
            <Text style={[styles.resultsCount, { color: colors.text }]}>
              {produtosEnriquecidos.length}{' '}
              {produtosEnriquecidos.length === 1
                ? 'loja/oferta encontrada'
                : 'ofertas encontradas'}
            </Text>
            <Pressable onPress={alternarOrdenacao} hitSlop={8}>
              <Text style={[styles.sortTrigger, { color: colors.primary }]}>
                {ordenarPor === 'contextual'
                  ? 'Recomendado ▾'
                  : ordenarPor === 'preco'
                    ? 'Menor preço ▾'
                    : 'Mais perto ▾'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {buscando ? (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            style={{ marginVertical: 4 }}
          />
        ) : null}
      </View>
    );
  }

  function renderLeftListColumn() {
    return (
      <View
        style={[
          styles.leftColumn,
          useSplitView && [
            styles.leftColumnDesktop,
            { borderRightColor: colors.border },
          ],
        ]}
      >
        <FlatList
          data={produtosEnriquecidos}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderResultCard}
          ListHeaderComponent={renderSearchHeaderControls()}
          contentContainerStyle={[
            styles.listContent,
            useSplitView && styles.listContentDesktop,
            !useSidebarNav && styles.listContentMobileDock,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onEndReached={carregarMais}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            carregandoMais ? (
              <ActivityIndicator
                size="small"
                color={colors.primary}
                style={{ marginVertical: 14 }}
              />
            ) : null
          }
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator
                size="large"
                color={colors.primary}
                style={{ marginTop: 32 }}
              />
            ) : (
              <ListCardText
                style={[styles.emptyText, { color: colors.textMuted }]}
              >
                {catalogoIndisponivel
                  ? 'Não foi possível carregar os produtos agora. Você pode continuar no mapa ou tentar de novo em instantes.'
                  : termoAtivo
                    ? 'Nenhuma oferta encontrada para essa busca.'
                    : 'Nenhum produto cadastrado ainda.'}
              </ListCardText>
            )
          }
        />
      </View>
    );
  }

  return (
    <FormScreen
      title="Buscar produtos"
      subtitle="Encontre as melhores ofertas"
      scrollable={false}
      fullBleed
      hideHeader
      noBodyPadding
      error={feedError}
    >
      {useSplitView ? (
        <View style={styles.splitContainer}>
          {renderLeftListColumn()}
          {renderMapPanel()}
        </View>
      ) : modoVisualizacao === MODO_MAPA ? (
        <View style={[styles.mobileSplitWrap, !useSidebarNav && styles.mobileSplitWrapDock]}>
          <View style={styles.mobileTopControls}>
            {renderSearchHeaderControls({ compactMapMode: true })}
          </View>
          {renderMapPanel()}
        </View>
      ) : (
        renderLeftListColumn()
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  splitContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  leftColumn: {
    flex: 1,
  },
  leftColumnDesktop: {
    flex: 0,
    flexBasis: 440,
    width: 440,
    minWidth: 440,
    maxWidth: 440,
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: 1,
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  listContentDesktop: {
    padding: 22,
  },
  listContentMobileDock: {
    paddingBottom: 110,
  },
  controlsSection: {
    gap: 14,
    marginBottom: 8,
  },
  controlsSectionCompact: {
    gap: 10,
    marginBottom: 4,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  bellDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  entrarBtn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entrarBtnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 15,
    fontWeight: '700',
  },
  comprarBtn: {
    minHeight: 44,
    minWidth: 44,
    marginTop: 8,
    marginLeft: 12,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comprarBtnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
    fontWeight: '700',
  },
  focusRing: {
    outlineWidth: 3,
    outlineStyle: 'solid',
    outlineColor: '#0F172A',
    outlineOffset: 2,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  locationText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  heroTitle: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: '700',
    marginTop: 4,
    letterSpacing: -0.4,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radii.xl,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 7,
    ...shadows.soft,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: inputFontSize(15),
    paddingVertical: 6,
    minHeight: 44,
    minWidth: 0,
  },
  clearBtn: {
    padding: 4,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterDrawer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  filterOptionPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  filterOptionText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  chipsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  mobileModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  compactMapCount: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  aiBannerText: {
    fontFamily: fonts.sans,
    fontSize: 13.5,
    lineHeight: 19,
  },
  aiBannerBold: {
    fontFamily: fonts.sansBold,
    fontWeight: '700',
  },
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  resultsCount: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '600',
  },
  sortTrigger: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  resultCard: {
    borderWidth: 1,
    borderRadius: radii.xl,
    padding: 15,
    ...shadows.soft,
  },
  resultCardSelected: {
    borderWidth: 1.5,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  storeIconWrap: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  productThumb: {
    width: '100%',
    height: '100%',
  },
  resultMain: {
    flex: 1,
    minWidth: 0,
  },
  storeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  storeName: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
  },
  productName: {
    fontFamily: fonts.sans,
    fontSize: 13,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
  },
  metaStatus: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  verDetalhesBtn: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
  },
  verDetalhesLink: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  priceColumn: {
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  priceValue: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: '700',
  },
  oldPriceValue: {
    fontFamily: fonts.sans,
    fontSize: 11.5,
    textDecorationLine: 'line-through',
    marginTop: 2,
  },
  cardFavBtn: {
    marginTop: 8,
    padding: 2,
  },
  mapPanel: {
    flex: 1,
    position: 'relative',
  },
  weatherFloatingWrap: {
    position: 'absolute',
    top: 18,
    right: 18,
    zIndex: 10,
    maxWidth: 260,
  },
  weatherFloatingWrapMobile: {
    top: 10,
    right: 10,
    maxWidth: 220,
  },
  weatherFloatingCard: {
    borderRadius: radii.xl,
    ...shadows.soft,
  },
  floatingStoreCollapsed: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    zIndex: 10,
    ...shadows.float,
  },
  floatingCollapsedLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  floatingCollapsedTitle: {
    flex: 1,
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
    fontWeight: '600',
  },
  floatingCollapsedPrice: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '700',
  },
  floatingStoreCard: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 22,
    maxWidth: 440,
    alignSelf: 'center',
    width: '90%',
    borderRadius: radii['2xl'],
    borderWidth: 1,
    padding: 18,
    zIndex: 10,
    ...shadows.float,
  },
  floatingStoreCardMobile: {
    left: 12,
    right: 12,
    bottom: 12,
    width: undefined,
    padding: 14,
    borderRadius: radii.xl,
  },
  floatingHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  floatingPriceRightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  mapCardHit: {
    minHeight: 44,
    justifyContent: 'center',
  },
  collapseMapCardBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingEyebrow: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  floatingStoreTitle: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: '700',
    minHeight: 44,
    lineHeight: 44,
  },
  floatingProductSub: {
    fontFamily: fonts.sans,
    fontSize: 12.5,
    minHeight: 44,
    lineHeight: 44,
  },
  floatingPrice: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '700',
  },
  floatingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  routeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radii.md,
  },
  routeBtnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
    fontWeight: '600',
  },
  iconActionBtn: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileSplitWrap: {
    flex: 1,
  },
  mobileSplitWrapDock: {
    paddingBottom: 88,
  },
  mobileTopControls: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
  },
  emptyText: {
    textAlign: 'center',
    marginTop: 28,
  },
});
