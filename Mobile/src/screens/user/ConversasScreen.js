import {
  View,
  Text,
  TextInput,
  Alert,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Platform,
  StyleSheet,
} from 'react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import {
  listarConversas,
  listarConversasComStale,
} from '../../services/chatService';
import { FormScreen } from '../../components/form';
import {
  PillBadge,
  SegmentedControl,
  SurfaceCard,
} from '../../components/ui/DesignPrimitives';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useChatBadge } from '../../context/ChatBadgeContext';
import { useLayoutProfile } from '../../hooks/useLayoutProfile';
import { usePresencaChat } from '../../hooks/usePresencaChat';
import { irParaLogin } from '../../navigation/authIntent';
import {
  contarNaoLidas,
  filtrarConversas,
  formatarHorarioConversa,
  obterIniciaisContato,
} from '../../utils/chatHelpers';
import { ChatThreadPanel } from './ChatScreen';
import { fonts, inputFontSize, radii, shadows, tabularNums } from '../../theme';

export default function ConversasScreen({ navigation }) {
  const [conversas, setConversas] = useState([]);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('todas');
  const [searchFocused, setSearchFocused] = useState(false);
  const [ativaCodigo, setAtivaCodigo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { session, emModoLoja } = useAuth();
  const { colors } = useTheme();
  const { atualizarFromConversas } = useChatBadge();
  const { useSplitView, useSidebarNav, isCompactPhone } = useLayoutProfile();
  usePresencaChat();

  const carregar = useCallback(
    async (force = false) => {
      try {
        const result = force
          ? { data: await listarConversas({ force: true }) }
          : await listarConversasComStale();
        const lista = Array.isArray(result.data) ? result.data : [];
        setConversas(lista);
        atualizarFromConversas(lista);
      } catch (error) {
        const status = error?.response?.status;
        if (status !== 429) {
          Alert.alert('Erro', 'Não foi possível carregar as conversas.');
        }
      }
    },
    [atualizarFromConversas]
  );

  useFocusEffect(
    useCallback(() => {
      if (!session) {
        setConversas([]);
        setLoading(false);
        return undefined;
      }
      let ativo = true;
      async function init() {
        setLoading(true);
        await carregar(false);
        if (ativo) setLoading(false);
      }
      init();
      return () => {
        ativo = false;
      };
    }, [session, carregar])
  );

  useEffect(() => {
    if (conversas.length === 0) {
      setAtivaCodigo(null);
      return;
    }
    const existe = conversas.some((c) => c.codigoPublico === ativaCodigo);
    if (!existe) {
      setAtivaCodigo(conversas[0].codigoPublico);
    }
  }, [conversas, ativaCodigo]);

  const totalNaoLidas = useMemo(() => contarNaoLidas(conversas), [conversas]);

  const conversasFiltradas = useMemo(
    () => filtrarConversas(conversas, { busca, filtro }),
    [conversas, busca, filtro]
  );

  const conversaAtiva = useMemo(
    () =>
      conversas.find((c) => c.codigoPublico === ativaCodigo) ||
      conversasFiltradas[0] ||
      null,
    [conversas, conversasFiltradas, ativaCodigo]
  );

  const handleNovaMensagemLocal = useCallback((codigo, msg) => {
    setConversas((prev) =>
      prev.map((c) =>
        c.codigoPublico === codigo
          ? {
              ...c,
              ultimaMensagemTexto: msg?.texto || c.ultimaMensagemTexto,
              ultimaMensagemEm: msg?.enviadaEm || c.ultimaMensagemEm,
              naoLidas: 0,
            }
          : c
      )
    );
  }, []);

  async function onRefresh() {
    setRefreshing(true);
    await carregar(true);
    setRefreshing(false);
  }

  function handleSelectConversa(item) {
    setAtivaCodigo(item.codigoPublico);
    setConversas((prev) =>
      prev.map((c) =>
        c.codigoPublico === item.codigoPublico ? { ...c, naoLidas: 0 } : c
      )
    );

    if (!useSplitView) {
      navigation.navigate('Chat', {
        conversaCodigo: item.codigoPublico,
        titulo: item.nomeContato || 'Conversa',
      });
    }
  }

  function handleLimparFiltros() {
    setBusca('');
    setFiltro('todas');
  }

  function handleExplorarLojas() {
    navigation.navigate('Buscar');
  }

  if (!session) {
    return (
      <FormScreen title="Mensagens" hideHeader maxContentWidth={680}>
        <SurfaceCard style={styles.authCard}>
          <View
            style={[
              styles.emptyIconBadge,
              { backgroundColor: colors.primarySoft },
            ]}
          >
            <Ionicons
              name="chatbubbles-outline"
              size={28}
              color={colors.primary}
            />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            Entre para ver suas mensagens
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
            Converse diretamente com lojas e acompanhe atendimentos em tempo
            real pelo Preço Certo.
          </Text>
          <Pressable
            onPress={() => irParaLogin(navigation)}
            accessibilityRole="button"
            style={[styles.primaryCta, { backgroundColor: colors.primary }]}
          >
            <Text
              style={[
                styles.primaryCtaText,
                { color: colors.primaryForeground },
              ]}
            >
              Entrar na conta
            </Text>
          </Pressable>
        </SurfaceCard>
      </FormScreen>
    );
  }

  const filterOptions = [
    { value: 'todas', label: `Todas (${conversas.length})` },
    {
      value: 'nao_lidas',
      label:
        totalNaoLidas > 0 ? `Não lidas (${totalNaoLidas})` : 'Não lidas',
    },
  ];

  function renderListaColuna() {
    const temFiltroAtivo = busca.trim().length > 0 || filtro !== 'todas';

    return (
      <View
        style={[
          styles.leftCol,
          { backgroundColor: colors.card },
          useSplitView && [
            styles.leftColSplit,
            { borderRightColor: colors.border },
          ],
        ]}
      >
        <View
          style={[
            styles.listHeader,
            { borderBottomColor: colors.border },
          ]}
        >
          <View style={styles.headerTopRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.eyebrow, { color: colors.primary }]}>
                {emModoLoja ? 'ATENDIMENTO DA LOJA' : 'ATENDIMENTO DIRETO'}
              </Text>
              <Text
                accessibilityRole="header"
                style={[
                  styles.listTitle,
                  isCompactPhone && styles.listTitleCompact,
                  { color: colors.text },
                ]}
              >
                Mensagens
              </Text>
            </View>
            {totalNaoLidas > 0 ? (
              <PillBadge
                label={`${totalNaoLidas} ${totalNaoLidas === 1 ? 'nova' : 'novas'}`}
                variant="highlight"
                textStyle={tabularNums}
              />
            ) : conversas.length > 0 ? (
              <PillBadge
                label={`${conversas.length} ${conversas.length === 1 ? 'chat' : 'chats'}`}
                variant="soft"
                textStyle={tabularNums}
              />
            ) : null}
          </View>

          <View
            style={[
              styles.searchWrap,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: searchFocused ? colors.primary : colors.border,
              },
            ]}
          >
            <Ionicons
              name="search-outline"
              size={16}
              color={searchFocused ? colors.primary : colors.textMuted}
            />
            <TextInput
              value={busca}
              onChangeText={setBusca}
              placeholder="Buscar por loja ou mensagem…"
              placeholderTextColor={colors.placeholder}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              accessibilityLabel="Buscar conversa"
              style={[
                styles.searchInput,
                { color: colors.text },
                Platform.OS === 'web' ? { outlineStyle: 'none' } : null,
              ]}
            />
            {busca.length > 0 ? (
              <Pressable
                onPress={() => setBusca('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Limpar busca"
              >
                <Ionicons
                  name="close-circle"
                  size={17}
                  color={colors.textMuted}
                />
              </Pressable>
            ) : null}
          </View>

          <SegmentedControl
            options={filterOptions}
            value={filtro}
            onChange={setFiltro}
            compact
          />
        </View>

        {loading ? (
          <View style={styles.loaderCenter}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[styles.loaderText, { color: colors.textMuted }]}>
              Carregando conversas…
            </Text>
          </View>
        ) : (
          <FlatList
            data={conversasFiltradas}
            keyExtractor={(item) => item.codigoPublico}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            }
            contentContainerStyle={[
              styles.listContent,
              useSidebarNav && styles.listContentDesktop,
              conversasFiltradas.length === 0 && styles.listContentEmpty,
            ]}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <View
                  style={[
                    styles.emptyIconBadge,
                    { backgroundColor: colors.primarySoft },
                  ]}
                >
                  <Ionicons
                    name={
                      temFiltroAtivo
                        ? 'search-outline'
                        : 'chatbubbles-outline'
                    }
                    size={26}
                    color={colors.primary}
                  />
                </View>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  {temFiltroAtivo
                    ? 'Nenhuma conversa encontrada'
                    : 'Nenhuma conversa ainda'}
                </Text>
                <Text
                  style={[styles.emptySubtitle, { color: colors.textMuted }]}
                >
                  {temFiltroAtivo
                    ? 'Tente ajustar o termo de busca ou trocar o filtro acima.'
                    : emModoLoja
                    ? 'Quando clientes enviarem mensagens para sua loja, elas aparecerão aqui.'
                    : 'Abra o chat em uma loja ou produto para tirar dúvidas direto com o vendedor.'}
                </Text>
                {temFiltroAtivo ? (
                  <Pressable
                    onPress={handleLimparFiltros}
                    accessibilityRole="button"
                    style={[
                      styles.secondaryCta,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.secondaryCtaText, { color: colors.text }]}
                    >
                      Limpar filtros
                    </Text>
                  </Pressable>
                ) : !emModoLoja ? (
                  <Pressable
                    onPress={handleExplorarLojas}
                    accessibilityRole="button"
                    style={[
                      styles.primaryCta,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Ionicons
                      name="storefront-outline"
                      size={16}
                      color={colors.primaryForeground}
                    />
                    <Text
                      style={[
                        styles.primaryCtaText,
                        { color: colors.primaryForeground },
                      ]}
                    >
                      Explorar lojas
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            }
            renderItem={({ item }) => {
              const selecionada =
                useSplitView &&
                conversaAtiva?.codigoPublico === item.codigoPublico;
              const horario = formatarHorarioConversa(item.ultimaMensagemEm);
              const previa =
                item.ultimaMensagemTexto ||
                (item.ultimaMensagemEm
                  ? `Atualizada em ${new Date(
                      item.ultimaMensagemEm
                    ).toLocaleDateString('pt-BR')}`
                  : 'Sem mensagens ainda');
              const naoLidas = Number(item.naoLidas || 0);
              const iniciais = obterIniciaisContato(item.nomeContato);

              return (
                <Pressable
                  onPress={() => handleSelectConversa(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Conversa com ${item.nomeContato || 'Contato'}`}
                  style={({ hovered, pressed }) => [
                    styles.conversaItem,
                    {
                      borderColor: selecionada
                        ? colors.primary
                        : 'transparent',
                      backgroundColor: selecionada
                        ? colors.primarySoft
                        : hovered || pressed
                        ? colors.surfaceSubtle
                        : 'transparent',
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.avatarCircle,
                      {
                        backgroundColor: selecionada
                          ? colors.primary
                          : colors.ink,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.avatarInitials,
                        {
                          color: selecionada
                            ? colors.primaryForeground
                            : colors.inkForeground,
                        },
                      ]}
                    >
                      {iniciais}
                    </Text>
                    <View
                      style={[
                        styles.avatarRoleBadge,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name={emModoLoja ? 'person' : 'storefront'}
                        size={9}
                        color={colors.primary}
                      />
                    </View>
                  </View>

                  <View style={styles.conversaBody}>
                    <View style={styles.conversaTopRow}>
                      <Text
                        style={[
                          styles.conversaName,
                          naoLidas > 0 && styles.conversaNameUnread,
                          { color: colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {item.nomeContato || 'Contato'}
                      </Text>
                      {horario ? (
                        <Text
                          style={[
                            styles.conversaTime,
                            tabularNums,
                            {
                              color:
                                naoLidas > 0
                                  ? colors.primary
                                  : colors.textMuted,
                            },
                          ]}
                        >
                          {horario}
                        </Text>
                      ) : null}
                    </View>

                    <View style={styles.conversaBottomRow}>
                      <Text
                        style={[
                          styles.conversaPreview,
                          {
                            color:
                              naoLidas > 0 ? colors.text : colors.textMuted,
                            fontWeight: naoLidas > 0 ? '600' : '400',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {previa}
                      </Text>
                      {naoLidas > 0 ? (
                        <View
                          style={[
                            styles.unreadBadge,
                            { backgroundColor: colors.primary },
                          ]}
                        >
                          <Text
                            style={[
                              styles.unreadText,
                              tabularNums,
                              { color: colors.primaryForeground },
                            ]}
                          >
                            {naoLidas > 99 ? '99+' : String(naoLidas)}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </Pressable>
              );
            }}
          />
        )}
      </View>
    );
  }

  return (
    <FormScreen
      title="Mensagens"
      hideHeader
      fullBleed
      noBodyPadding
      scrollable={false}
    >
      {useSplitView ? (
        <View style={[styles.splitRow, { backgroundColor: colors.background }]}>
          {renderListaColuna()}
          <View style={styles.rightCol}>
            {conversaAtiva ? (
              <ChatThreadPanel
                conversaCodigo={conversaAtiva.codigoPublico}
                titulo={conversaAtiva.nomeContato}
                onNovaMensagemLocal={handleNovaMensagemLocal}
              />
            ) : (
              <View style={styles.emptyDetailPane}>
                <View
                  style={[
                    styles.emptyIconBadgeLg,
                    { backgroundColor: colors.primarySoft },
                  ]}
                >
                  <Ionicons
                    name="chatbubbles-outline"
                    size={32}
                    color={colors.primary}
                  />
                </View>
                <Text style={[styles.emptyDetailTitle, { color: colors.text }]}>
                  Suas conversas em tempo real
                </Text>
                <Text
                  style={[styles.emptyDetailText, { color: colors.textMuted }]}
                >
                  Selecione uma conversa ao lado para acompanhar o atendimento
                  direto no Preço Certo.
                </Text>
              </View>
            )}
          </View>
        </View>
      ) : (
        renderListaColuna()
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  splitRow: {
    flex: 1,
    flexDirection: 'row',
  },
  leftCol: {
    flex: 1,
  },
  leftColSplit: {
    flex: 0,
    flexBasis: 360,
    width: 360,
    minWidth: 360,
    maxWidth: 360,
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: 1,
  },
  rightCol: {
    flex: 1,
    minWidth: 0,
  },
  listHeader: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    gap: 12,
    borderBottomWidth: 1,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  eyebrow: {
    fontFamily: fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.4,
  },
  listTitle: {
    fontFamily: fonts.display,
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginTop: 2,
  },
  listTitleCompact: {
    fontSize: 22,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: inputFontSize(13.5),
    paddingVertical: 2,
    minWidth: 0,
  },
  loaderCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loaderText: {
    fontFamily: fonts.sans,
    fontSize: 13,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 104,
    gap: 4,
  },
  listContentDesktop: {
    paddingBottom: 20,
  },
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  conversaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarInitials: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  avatarRoleBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conversaBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  conversaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conversaName: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 14.5,
    fontWeight: '600',
    flex: 1,
  },
  conversaNameUnread: {
    fontFamily: fonts.sansBold,
    fontWeight: '700',
  },
  conversaTime: {
    fontFamily: fonts.sansMedium,
    fontSize: 11.5,
  },
  conversaBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conversaPreview: {
    fontFamily: fonts.sans,
    fontSize: 12.5,
    flex: 1,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    fontFamily: fonts.sansBold,
    fontSize: 10.5,
    fontWeight: '700',
  },
  authCard: {
    alignItems: 'center',
    marginTop: 24,
    paddingVertical: 32,
    paddingHorizontal: 24,
    gap: 10,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 36,
    gap: 10,
  },
  emptyIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyIconBadgeLg: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontFamily: fonts.sans,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 300,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radii.md,
    ...shadows.soft,
  },
  primaryCtaText: {
    fontFamily: fonts.sansBold,
    fontSize: 13.5,
    fontWeight: '700',
  },
  secondaryCta: {
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  secondaryCtaText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyDetailPane: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 10,
  },
  emptyDetailTitle: {
    fontFamily: fonts.display,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  emptyDetailText: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 340,
  },
});
