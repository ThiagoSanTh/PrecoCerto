import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getStateFromPath } from '../../../node_modules/@react-navigation/core/lib/module/getStateFromPath.js';
import { getPathFromState } from '../../../node_modules/@react-navigation/core/lib/module/getPathFromState.js';
import { linkingScreens, PUBLIC_ROUTE_NAMES } from '../../navigation/linking.js';
import {
  calcularEconomiaBusca,
  enriquecerEOrdenarResultadosBusca,
} from '../insights.js';

const ROOT = path.resolve('Mobile/src');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function listJsFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__') continue;
      files.push(...listJsFiles(full));
    } else if (e.name.endsWith('.js') || e.name.endsWith('.jsx')) {
      files.push(full);
    }
  }
  return files;
}

test('POS/NEG: navegacao de Cliente (tabUser) e Lojista (tabStore) nao expoe rota/tab do Assistente IA', () => {
  const tabUser = readSrc('navigation/tabUser.routes.js');
  const tabStore = readSrc('navigation/tabStore.routes.js');
  const customTabBar = readSrc('components/CustomTabBar.js');

  for (const [label, src] of [
    ['tabUser.routes.js', tabUser],
    ['tabStore.routes.js', tabStore],
  ]) {
    assert.equal(/AiChatScreen/.test(src), false, `${label} nao deve importar AiChatScreen`);
    assert.equal(/name=["']IA["']/.test(src), false, `${label} nao deve ter Tab.Screen IA`);
    assert.equal(/name=["']AiChat["']/.test(src), false, `${label} nao deve ter Tab.Screen AiChat`);
    assert.equal(/Assistente\s*IA/i.test(src), false, `${label} nao deve exibir label Assistente IA`);
  }

  // Rotas preservadas de Cliente e Lojista (positivo)
  for (const r of ['Buscar', 'Favoritos', 'Histórico', 'Mensagens', 'Perfil']) {
    assert.equal(tabUser.includes(`name="${r}"`), true, `tabUser deve manter tab ${r}`);
  }
  for (const r of ['Painel', 'Produtos', 'Loja', 'Mensagens', 'Conta']) {
    assert.equal(tabStore.includes(`name="${r}"`), true, `tabStore deve manter tab ${r}`);
  }

  // CustomTabBar sem tab IA, badge Novo para IA ou atalho lateral Assistente IA
  assert.equal(/MOBILE_USER_ROUTES\s*=\s*new Set\(\[[^\]]*['"]IA['"]/.test(customTabBar), false);
  assert.equal(/MOBILE_STORE_ROUTES\s*=\s*new Set\(\[[^\]]*['"]IA['"]/.test(customTabBar), false);
  assert.equal(/ABAS_COM_SESSAO\s*=\s*new Set\(\[[^\]]*['"]IA['"]/.test(customTabBar), false);
  assert.equal(/Assistente\s*IA/i.test(customTabBar), false);
  assert.equal(/route:\s*['"]IA['"]/.test(customTabBar), false);
});

test('NEG/EXTREMO: deep link /ia ou /IA nao resolve para tab Home > IA e /assistente nao e rota publica', () => {
  const homeScreens = linkingScreens?.Home?.screens || {};
  assert.equal('IA' in homeScreens, false, 'linkingScreens.Home.screens nao deve conter IA');
  assert.equal(PUBLIC_ROUTE_NAMES.has('IA'), false);
  assert.equal(PUBLIC_ROUTE_NAMES.has('AiChat'), false);

  for (const badPath of ['/ia', '/IA', '/ia/', '/home/ia']) {
    const state = getStateFromPath(badPath, { screens: linkingScreens });
    const leaf = state?.routes?.at(-1);
    assert.equal(leaf?.name, 'NotFound', `${badPath} deve cair em NotFound`);
  }

  // Caso extremo: estado manual forçando tab inexistente IA sob Home nao gera /ia
  const fakeTabState = { routes: [{ name: 'Home', state: { routes: [{ name: 'Buscar' }] } }] };
  assert.NotEqual?.(getPathFromState(fakeTabState, { screens: linkingScreens }), '/ia');
});

test('NEG: telas principais de cliente, lojista e autenticacao nao fazem navigate para IA/AiChat', () => {
  const mainScreens = [
    'screens/catalog/SearchScreen.js',
    'screens/catalog/ProductDetailScreen.js',
    'screens/catalog/StoreCatalogScreen.js',
    'screens/store/MerchantDashboardScreen.js',
    'screens/store/ProductsScreen.js',
    'screens/store/StoreScreen.js',
    'screens/user/FavoritosScreen.js',
    'screens/user/HistoricoScreen.js',
    'screens/user/ConversasScreen.js',
    'screens/user/ChatScreen.js',
    'screens/auth/LoginScreen.js',
    'screens/auth/RegisterScreen.js',
    'screens/auth/ForgotPasswordScreen.js',
  ];

  for (const rel of mainScreens) {
    const src = readSrc(rel);
    assert.equal(
      /navigate\(\s*['"](?:IA|AiChat)['"]/.test(src),
      false,
      `${rel} nao deve navegar para IA/AiChat`
    );
    assert.equal(
      /screen:\s*['"](?:IA|AiChat)['"]/.test(src),
      false,
      `${rel} nao deve redirecionar para screen IA/AiChat`
    );
  }

  // ProfileScreen: cliente/lojista nao veem Assistente; apenas admin tem diagnostico interno
  const profileSrc = readSrc('screens/user/ProfileScreen.js');
  assert.equal(/Assistente Preço Certo|Assistente IA/.test(profileSrc), false);
  assert.equal(
    /String\(session\?\.tipo\s*\?\?\s*''\)\.toLowerCase\(\)\s*===\s*'admin'[\s\S]{0,400}navigate\(['"]AiChat['"]\)/.test(
      profileSrc
    ),
    true,
    'AiChat no ProfileScreen deve ser restrito estritamente ao perfil admin'
  );
});

test('NEG: ausencia de textos promocionais de IA montando lista ou recomendando em telas principais', () => {
  const allFiles = listJsFiles(ROOT).filter(
    (f) => !f.endsWith('AiChatScreen.js') && !f.endsWith('iaService.js')
  );

  const forbiddenPatterns = [
    /Assistente com IA/i,
    /IA que monta sua lista/i,
    /IA monta lista/i,
    /Analisar com IA/i,
    /INSIGHTS DA IA/i,
    /Consultando IA/i,
  ];

  for (const file of allFiles) {
    const rel = path.relative(ROOT, file);
    const src = fs.readFileSync(file, 'utf8');
    for (const rx of forbiddenPatterns) {
      assert.equal(rx.test(src), false, `Texto promocional proibido (${rx}) encontrado em ${rel}`);
    }
  }
});

test('POS/EXTREMO: SearchScreen e MerchantDashboardScreen funcionam de forma deterministica sem importar iaService', () => {
  const searchSrc = readSrc('screens/catalog/SearchScreen.js');
  const dashboardSrc = readSrc('screens/store/MerchantDashboardScreen.js');

  assert.equal(/iaService|enviarPerguntaIA/.test(searchSrc), false, 'SearchScreen nao deve importar iaService');
  assert.equal(/iaService|enviarPerguntaIA/.test(dashboardSrc), false, 'MerchantDashboardScreen nao deve importar iaService');

  // Determinismo e extremos na recomendação/ordenação da busca local
  assert.deepEqual(enriquecerEOrdenarResultadosBusca([], [], null), []);
  assert.deepEqual(enriquecerEOrdenarResultadosBusca(null, null, undefined), []);
  assert.equal(calcularEconomiaBusca([]), null);

  const ofertas = [
    { id: '1', nome: 'Arroz 5kg', lojaId: 'L1', lojaNome: 'Loja Cara', preco: 32.5, emPromocao: false },
    { id: '2', nome: 'Arroz 5kg', lojaId: 'L2', lojaNome: 'Loja Barata', preco: 24.9, emPromocao: true },
  ];
  const lojas = [
    { id: 'L1', nomeFantasia: 'Loja Cara', latitude: -22.92, longitude: -42.51 },
    { id: 'L2', nomeFantasia: 'Loja Barata', latitude: -22.93, longitude: -42.52 },
  ];
  const cliente = { latitude: -22.925, longitude: -42.515 };

  const run1 = enriquecerEOrdenarResultadosBusca(ofertas, lojas, cliente, { ordenarPor: 'preco' });
  const run2 = enriquecerEOrdenarResultadosBusca(ofertas, lojas, cliente, { ordenarPor: 'preco' });
  assert.deepEqual(run1, run2, 'Mesma entrada deve produzir exatamente a mesma saida');
  assert.equal(run1[0].id, '2');
  assert.equal(run1[0].melhorPreco, true);

  const eco = calcularEconomiaBusca(run1);
  assert.ok(eco);
  assert.equal(eco.economia, 7.6);
  assert.equal(eco.melhorLojaNome, 'Loja Barata');
});
