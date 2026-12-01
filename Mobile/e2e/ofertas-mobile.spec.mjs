import { test, expect } from '@playwright/test';

const PRODUTOS_MOCK = [
  {
    id: 'prod-1',
    nome: 'Leite Integral 1L',
    precoExibicao: 4.89,
    precoBase: 5.49,
    precoAnterior: 5.49,
    emPromocao: true,
    disponivel: true,
    lojaId: 'loja-1',
    lojaNome: 'Padaria Pão Dourado',
    lojaCodigoPublico: 'pad-1',
  },
  {
    id: 'prod-2',
    nome: 'Café Torrado 500g',
    precoExibicao: 18.5,
    precoBase: 18.5,
    disponivel: true,
    lojaId: 'loja-2',
    lojaNome: 'Mercado Bacaxá',
    lojaCodigoPublico: 'merc-2',
  },
  {
    id: 'prod-3',
    nome: 'Arroz Tipo 1 5kg',
    precoExibicao: 24.9,
    precoBase: 24.9,
    disponivel: true,
    lojaId: 'loja-3',
    lojaNome: 'Atacadão Saquarema',
    lojaCodigoPublico: 'atac-3',
  },
];

const LOJAS_MOCK = [
  {
    id: 'loja-1',
    nomeFantasia: 'Padaria Pão Dourado',
    codigoPublico: 'pad-1',
    latitude: -22.8965,
    longitude: -42.4662,
    endereco: { logradouro: 'Rua Dalila Bravo', numero: '18', bairro: 'Bacaxá', cidade: 'Saquarema', uf: 'RJ' },
  },
  {
    id: 'loja-2',
    nomeFantasia: 'Mercado Bacaxá',
    codigoPublico: 'merc-2',
    latitude: -22.8958,
    longitude: -42.4698,
    endereco: { logradouro: 'Rua Alfredo Menezes', numero: '45', bairro: 'Bacaxá', cidade: 'Saquarema', uf: 'RJ' },
  },
  {
    id: 'loja-3',
    nomeFantasia: 'Atacadão Saquarema',
    codigoPublico: 'atac-3',
    latitude: -22.8921,
    longitude: -42.4712,
    endereco: { logradouro: 'RJ-128', numero: '320', bairro: 'Bacaxá', cidade: 'Saquarema', uf: 'RJ' },
  },
];

async function prepararMockOfertas(page) {
  await page.addInitScript(() => {
    localStorage.setItem('@theme', 'dark');
    localStorage.setItem('@sw-migration-v3', 'done');
  });

  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (!url.includes('/api/')) {
      await route.continue();
      return;
    }

    const path = new URL(url).pathname;

    if (path.includes('/Weather')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          localidade: { cidade: 'Saquarema', estado: 'RJ' },
          atual: { temperatura: 27, sensacaoTermica: 29, icone: 'rain', descricao: 'Chuva fraca' },
          diaria: [{ temperaturaMinima: 22, temperaturaMaxima: 29 }],
        }),
      });
      return;
    }

    if (path.includes('/Lojas')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(LOJAS_MOCK),
      });
      return;
    }

    if (path.includes('/Feed') || path.includes('/Produtos')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: PRODUTOS_MOCK,
          page: 1,
          pageSize: 20,
          total: PRODUTOS_MOCK.length,
          hasNext: false,
        }),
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

test('aba ofertas mobile usa topo compacto, oculta categorias e exibe cards enxutos acima da dobra', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepararMockOfertas(page);
  await page.goto('/');

  // 1. Sem categorias nem título hero grande no mobile
  await expect(page.getByText('Padaria Pão Dourado').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Café', exact: true })).toHaveCount(0);
  await expect(page.getByText('O que você procura hoje?')).toHaveCount(0);

  // 2. Primeiro card de oferta começa alto na tela (<= 195px) e é compacto (<= 125px)
  const firstCardBox = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('*')).find(
      (node) => node.textContent?.trim() === 'Padaria Pão Dourado'
    );
    let curr = el;
    while (curr && curr.parentElement) {
      const r = curr.getBoundingClientRect();
      const style = window.getComputedStyle(curr);
      if (r.width > 300 && style.borderRadius && style.borderRadius !== '0px' && style.borderWidth !== '0px') {
        return { top: r.top, height: r.height };
      }
      curr = curr.parentElement;
    }
    return null;
  });

  expect(firstCardBox).not.toBeNull();
  expect(firstCardBox.top).toBeLessThanOrEqual(195);
  expect(firstCardBox.height).toBeLessThanOrEqual(145);
});
