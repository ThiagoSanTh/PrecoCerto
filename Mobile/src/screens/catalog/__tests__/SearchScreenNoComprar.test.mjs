import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const searchScreenPath = path.resolve(__dirname, '../SearchScreen.js');

test('tela inicial sem login (SearchScreen) nao exibe botao Comprar nos cards', () => {
  const source = fs.readFileSync(searchScreenPath, 'utf8');

  assert.doesNotMatch(
    source,
    /accessibilityLabel="Comprar"/,
    'SearchScreen não deve renderizar botão com accessibilityLabel="Comprar" nos cards'
  );
  assert.doesNotMatch(
    source,
    /pedirCompra\s*\(/,
    'SearchScreen não deve disparar pedirCompra a partir dos cards'
  );
});
