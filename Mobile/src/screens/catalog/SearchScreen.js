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
import { obterLocalizacaoAtual } from '../../services/locationService';
import { obterClima, normalizarCoordenadasClima } from '../../services/weatherService';
import { useAuth } from '../../context/AuthContext';
import {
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
import { COORDENADAS_SAQUAREMA, formatarPrecoBrl } from '../../utils/mapaUtils';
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
  const [modoVisualizacao, setModoVisualizacao] = useState(MODO_LISTA);
  const [ordenarPor, setOrdenarPor] = useState('preco');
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
  const { session, isCliente, sincronizarGpsCliente } = useAuth();
  const { colors } = useTheme();
  const { useSplitView, useSidebarNav, insets } = useLayoutProfile();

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
      const coords = await obterLocalizacaoAtual();
      setLocalizacaoCliente(coords);
    } catch {
      const lat = session?.perfil?.latitudeAtual;
      const lng = session?.perfil?.longitudeAtual;
      if (lat != null && lng != null) {
        setLocalizacaoCliente({ latitude: Number(lat), longitude: Number(lng) });
      }
    } finally {
      setGpsResolvido(true);
    }
  }, [session?.perfil?.latitudeAtual, session?.perfil?.longitudeAtual]);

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

  const coordsClima = useMemo(
    () =>
      normalizarCoordenadasClima(
        localizacaoCliente?.latitude ??
          session?.perfil?.latitudeAtual ??
          COORDENADAS_SAQUAREMA.latitude,
        localizacaoCliente?.longitude ??
          session?.perfil?.longitudeAtual ??
          COORDENADAS_SAQUAREMA.longitude
      ),
    [
      localizacaoCliente?.latitude,
      localizacaoCliente?.longitude,
      session?.perfil?.latitudeAtual,
      session?.perfil?.longitudeAtual,
    ]
  );

  useFocusEffect(
    useCallback(() => {
      const req = ++climaReqRef.current;
      if (!coordsClima) {
        setClima({
          status: gpsResolvido ? 'sem-localizacao' : 'loading',
          data: null,
        });
        return undefined;
      }
      setClima((prev) => (prev.data ? prev : { status: 'loading', data: null }));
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
      enriquecerEOrdenarResultadosBusca(produtos, lojas, coordsClima, {
        ordenarPor,
        apenasPromocao,
      }),
    [produtos, lojas, coordsClima, ordenarPor, apenasPromocao]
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
    if (clima.data?.localidade?.cidade) {
      return [clima.data.localidade.cidade, clima.data.localidade.estado]
        .filter(Boolean)
        .join(', ');
    }
    return 'Centro, Saquarema';
  }, [clima.data]);

  function alternarOrdenacao() {
    setOrdenarPor((prev) => (prev === 'preco' ? 'distancia' : 'preco'));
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
          !useSplitView && styles.resultCardMobile,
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
        <View style={[styles.resultRow, !useSplitView && styles.resultRowMobile]}>
          <View
            style={[
              styles.storeIconWrap,
              !useSplitView && styles.storeIconWrapMobile,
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
            !useSidebarNav && styles.floatingStoreCollapsedMobileDock,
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
            <Text style={[styles.floatingCollapsedPrice, tabularNums, { color: colors.primary }]}>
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
          !useSidebarNav && styles.floatingStoreCardMobileDock,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.floatingHeader}>
          <View style={styles.floatingInfoCol}>
            <Text style={[styles.floatingEyebrow, { color: colors.primary }]} numberOfLines={1}>
              {distanciaTrilha || 'Disponível na região'}
            </Text>
            <Pressable
              onPress={() =>
                selectedItem.lojaId && abrirCatalogoLoja(selectedItem.lojaId)
              }
              hitSlop={{ top: 8, bottom: 4, left: 4, right: 4 }}
              accessibilityRole="button"
              style={styles.mapCardHitCompact}
            >
              <Text
                style={[
                  styles.floatingStoreTitle,
                  !useSplitView && styles.floatingStoreTitleMobile,
                  { color: colors.text },
                ]}
                numberOfLines={1}
              >
                {selectedItem.lojaNome || 'Loja parceira'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => abrirProduto(selectedItem.id, selectedItem)}
              hitSlop={{ top: 4, bottom: 8, left: 4, right: 4 }}
              accessibilityRole="button"
              style={styles.mapCardHitCompact}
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
            <View style={styles.floatingPriceTopRow}>
              <Text
                style={[
                  styles.floatingPrice,
                  !useSplitView && styles.floatingPriceMobile,
                  tabularNums,
                  { color: colors.text },
                ]}
              >
                {formatarPrecoBrl(selectedItem.preco)}
              </Text>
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
            </View>
          </View>
        </View>

        <View style={[styles.floatingActions, !useSplitView && styles.floatingActionsMobile]}>
          <Pressable
            onPress={() => focarRotaNoMapa(selectedItem)}
            style={[
              styles.routeBtn,
              !useSplitView && styles.routeBtnMobile,
              { backgroundColor: colors.primary },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Como chegar"
          >
            <Ionicons
              name="navigate-outline"
              size={15}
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
          ) : null}
        </View>
      </View>
    );
  }

  function renderMapPanel({ fullScreenMobile = false } = {}) {
    return (
      <View
        style={[
          styles.mapPanel,
          fullScreenMobile && styles.mapPanelFullBleed,
          { backgroundColor: colors.map },
        ]}
      >
        <LojasMapView
          lojas={lojas}
          localizacaoCliente={localizacaoCliente || coordsClima}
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

        {useSplitView ? (
          <View style={styles.weatherFloatingWrap} pointerEvents="box-none">
            <WeatherCard
              status={clima.status}
              dados={clima.data}
              stale={clima.stale}
              compact={false}
              style={styles.weatherFloatingCard}
            />
          </View>
        ) : null}

        {renderMapFloatingCard()}
      </View>
    );
  }

  function renderBellButton(extraStyle) {
    return (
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
          extraStyle,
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
    );
  }

  function renderSearchHeaderControls({ compactMapMode = false } = {}) {
    const isCompactMobile = compactMapMode || !useSplitView;

    return (
      <View
        style={[
          styles.controlsSection,
          isCompactMobile && styles.controlsSectionCompact,
        ]}
        pointerEvents="box-none"
      >
        {/* Header Location + Title (oculto no mobile compacto para priorizar ofertas/mapa) */}
        {!isCompactMobile ? (
          <View style={styles.headerTop}>
            <View style={{ flex: 1 }}>
              <View style={styles.locationRow}>
                <Ionicons name="navigate" size={13} color={colors.primary} />
                <Text style={[styles.locationText, { color: colors.primary }]}>
                  {cidadeHeader}
                </Text>
              </View>
              <Text style={[styles.heroTitle, { color: colors.text }]}>
                O que você procura hoje?
              </Text>
            </View>
            {renderBellButton()}
          </View>
        ) : null}

        {/* Search Input Row (no mobile compacto inclui o sino ao lado direito sem linha morta acima) */}
        <View style={styles.searchRowWrap} pointerEvents="box-none">
          <View
            style={[
              styles.searchBox,
              isCompactMobile && styles.searchBoxMapOverlay,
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
            <Ionicons name="search-outline" size={19} color={colors.textMuted} />
            <TextInput
              value={termoBusca}
              onChangeText={setTermoBusca}
              placeholder={
                isCompactMobile
                  ? 'Buscar produtos ou lojas'
                  : 'Buscar produtos, marcas ou lojas'
              }
              placeholderTextColor={colors.placeholder}
              onSubmitEditing={handleSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              returnKeyType="search"
              style={[
                styles.searchInput,
                isCompactMobile && styles.searchInputCompact,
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
                isCompactMobile && styles.filterBtnCompact,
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
          {isCompactMobile ? renderBellButton(styles.bellBtnMapOverlay) : null}
        </View>

        {/* Collapsible Filter Panel */}
        {mostrarFiltros ? (
          <View
            style={[
              styles.filterDrawer,
              compactMapMode && styles.filterDrawerOverlay,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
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
          </View>
        ) : null}

        {/* Suggestion Chips (ocultas no mobile para liberar área útil) */}
        {!isCompactMobile ? (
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
        ) : null}

        {/* Mobile/Tablet Portrait List / Map Switcher */}
        {!useSplitView ? (
          <View style={styles.mobileModeRow} pointerEvents="box-none">
            <SegmentedControl
              options={[
                { value: MODO_LISTA, label: 'Ofertas' },
                { value: MODO_MAPA, label: 'Mapa' },
              ]}
              value={modoVisualizacao}
              onChange={setModoVisualizacao}
              compact
              style={compactMapMode ? styles.segmentedMapOverlay : undefined}
            />
            <View style={styles.mapRightPillsRow} pointerEvents="box-none">
              <View
                style={[
                  styles.compactMapCountPill,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.compactMapCount, tabularNums, { color: colors.text }]}>
                  {produtosEnriquecidos.length}{' '}
                  {produtosEnriquecidos.length === 1 ? 'oferta' : 'ofertas'}
                </Text>
              </View>
              {compactMapMode ? (
                <WeatherCard
                  status={clima.status}
                  dados={clima.data}
                  stale={clima.stale}
                  compact
                  style={styles.weatherInlinePill}
                />
              ) : (
                <Pressable
                  onPress={alternarOrdenacao}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Alternar ordenação"
                  style={[
                    styles.compactMapCountPill,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.sortTrigger, { color: colors.primary }]}>
                    {ordenarPor === 'preco' ? 'Menor preço ▾' : 'Mais perto ▾'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : null}

        {/* AI Savings Banner */}
        {!compactMapMode && economiaInfo && economiaInfo.economia > 0 ? (
          <AiBannerCard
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

        {/* Count + Sort Header (desktop split-view; no mobile já está na linha compacta) */}
        {!isCompactMobile ? (
          <View style={styles.resultsBar}>
            <Text style={[styles.resultsCount, { color: colors.text }]}>
              {produtosEnriquecidos.length}{' '}
              {produtosEnriquecidos.length === 1
                ? 'loja/oferta encontrada'
                : 'ofertas encontradas'}
            </Text>
            <Pressable onPress={alternarOrdenacao} hitSlop={8}>
              <Text style={[styles.sortTrigger, { color: colors.primary }]}>
                {ordenarPor === 'preco' ? 'Menor preço ▾' : 'Mais perto ▾'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {buscando ? (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            style={{ marginVertical: 2 }}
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
            !useSplitView && styles.listContentMobile,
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

  const isFullScreenMobileMap = !useSplitView && modoVisualizacao === MODO_MAPA;

  return (
    <FormScreen
      title="Buscar produtos"
      subtitle="Encontre as melhores ofertas"
      scrollable={false}
      fullBleed
      hideHeader
      noBodyPadding
      edgeToEdgeTop={isFullScreenMobileMap}
      error={feedError}
    >
      {useSplitView ? (
        <View style={styles.splitContainer}>
          {renderLeftListColumn()}
          {renderMapPanel()}
        </View>
      ) : modoVisualizacao === MODO_MAPA ? (
        <View style={styles.mobileMapFullScreenWrap}>
          {renderMapPanel({ fullScreenMobile: true })}
          <View
            style={[
              styles.mobileFloatingTopControls,
              { paddingTop: Math.max(insets?.top || 0, 10) },
            ]}
            pointerEvents="box-none"
          >
            {renderSearchHeaderControls({ compactMapMode: true })}
          </View>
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
  listContentMobile: {
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 8,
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
    gap: 8,
    marginBottom: 0,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  searchRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
  bellBtnMapOverlay: {
    width: 44,
    height: 44,
    borderRadius: radii.lg,
    ...shadows.float,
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
    flex: 1,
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
  searchBoxMapOverlay: {
    paddingVertical: 3,
    paddingRight: 5,
    borderRadius: radii.lg,
    ...shadows.float,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: inputFontSize(15),
    paddingVertical: 6,
    minHeight: 44,
    minWidth: 0,
  },
  searchInputCompact: {
    paddingVertical: 2,
    minHeight: 38,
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
  filterBtnCompact: {
    width: 38,
    height: 38,
    borderRadius: radii.sm,
  },
  filterDrawer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  filterDrawerOverlay: {
    ...shadows.float,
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
    gap: 8,
  },
  segmentedMapOverlay: {
    ...shadows.float,
  },
  mapRightPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  compactMapCountPill: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  compactMapCount: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11.5,
    fontWeight: '700',
  },
  weatherInlinePill: {
    ...shadows.soft,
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
  resultCardMobile: {
    borderRadius: radii.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  resultCardSelected: {
    borderWidth: 1.5,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  resultRowMobile: {
    gap: 10,
  },
  storeIconWrap: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  storeIconWrapMobile: {
    width: 42,
    height: 42,
    borderRadius: radii.sm,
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
  mapPanelFullBleed: {
    ...StyleSheet.absoluteFillObject,
  },
  weatherFloatingWrap: {
    position: 'absolute',
    top: 18,
    right: 18,
    zIndex: 10,
    maxWidth: 260,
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
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    zIndex: 10,
    ...shadows.float,
  },
  floatingStoreCollapsedMobileDock: {
    bottom: 84,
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.xl,
  },
  floatingStoreCardMobileDock: {
    bottom: 84,
  },
  floatingHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  floatingInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  floatingPriceRightCol: {
    alignItems: 'flex-end',
  },
  floatingPriceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mapCardHitCompact: {
    justifyContent: 'center',
  },
  collapseMapCardBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingEyebrow: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 15,
  },
  floatingStoreTitle: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  floatingStoreTitleMobile: {
    fontSize: 15.5,
    lineHeight: 20,
  },
  floatingProductSub: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  floatingPrice: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '700',
  },
  floatingPriceMobile: {
    fontSize: 17.5,
  },
  floatingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  floatingActionsMobile: {
    gap: 6,
    marginTop: 8,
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
  routeBtnMobile: {
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  routeBtnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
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
  mobileMapFullScreenWrap: {
    flex: 1,
    position: 'relative',
  },
  mobileFloatingTopControls: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  emptyText: {
    textAlign: 'center',
    marginTop: 28,
  },
});
