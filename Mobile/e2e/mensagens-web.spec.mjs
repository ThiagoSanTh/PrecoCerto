import { test, expect } from '@playwright/test';

function tokenDeTeste() {
  const parte = (valor) => Buffer.from(JSON.stringify(valor)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60 * 60;
  return `${parte({ alg: 'none', typ: 'JWT' })}.${parte({ sub: 'user-1', exp })}.assinatura`;
}

async function prepararSessaoMensagens(page) {
  await page.addInitScript(
    ({ token, session }) => {
      sessionStorage.setItem('@auth_token', token);
      localStorage.setItem('@session', JSON.stringify(session));
      localStorage.setItem('@userMode', 'store');
      localStorage.setItem('@theme', 'light');
      localStorage.setItem('@sw-migration-v3', 'done');
    },
    {
      token: tokenDeTeste(),
      session: {
        tipo: 'loja',
        perfil: {
          id: 'user-1',
          codigoPublico: 'loj-1',
          nomeUsuario: 'Thiago Almeida',
          nomeLoja: 'Loja Teste',
          email: 'loja@precocerto.app',
        },
      },
    }
  );

  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (!url.includes('/api/')) {
      await route.continue();
      return;
    }

    const path = new URL(url).pathname;

    if (path.includes('/Conversas') || path.includes('/chat')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0, hasNext: false }),
    });
  });
}

test('tela de Mensagens web desktop mantém coluna esquerda de 360px sem quebrar título ou busca', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await prepararSessaoMensagens(page);
  await page.goto('/');

  // Navega para aba Mensagens na sidebar
  await page.getByRole('button', { name: 'Mensagens', exact: true }).click();

  const titulo = page.getByRole('heading', { name: 'Mensagens' });
  await expect(titulo).toBeVisible();

  const busca = page.getByLabel('Buscar conversa');
  await expect(busca).toBeVisible();

  const tituloBox = await titulo.boundingBox();
  const buscaBox = await busca.boundingBox();

  expect(tituloBox).not.toBeNull();
  expect(buscaBox).not.toBeNull();

  // Título "Mensagens" não pode quebrar letra por letra na vertical (1 linha <= 44px)
  expect(tituloBox.height).toBeLessThanOrEqual(44);
  // Campo de busca precisa ter largura utilizável dentro da coluna de 360px
  expect(buscaBox.width).toBeGreaterThanOrEqual(240);

  // Painel direito continua visível ao lado
  await expect(page.getByText('Suas conversas em tempo real')).toBeVisible();
});
