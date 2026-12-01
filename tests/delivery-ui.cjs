// Prueba de la página de pedidos (delivery.jsx) con la base y n8n simulados.
// Uso: VITE_GOOGLE_MAPS_API_KEY= npx vite --mode delivery.production --port 5197 --host 127.0.0.1 &  OUT=/tmp/delivery-ui node tests/delivery-ui.cjs
// (sin clave de Google: con clave, la página exige elegir la dirección de la lista de sugerencias)
const { chromium } = require('playwright');
const OUT = process.env.OUT; require('fs').mkdirSync(OUT, { recursive: true });
const json = (r, b, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
let ok = 0, bad = 0; const check = (n, c) => { c ? ok++ : bad++; console.log((c ? '  ok  ' : '  FALLA ') + n); };
const MENU = [
  { id: 'pd-1', name: 'Empanada de pino', subtitle: 'Plato de prueba', category: 'Entradas', price: 2500, image_url: null },
  { id: 'pd-2', name: 'Lomo a lo pobre', subtitle: 'Plato de prueba', category: 'Principales', price: 3500, image_url: null },
  { id: 'pd-4', name: 'Limonada', subtitle: 'Plato de prueba', category: 'Bebidas', price: 1500, image_url: null },
];
const REST = (delivery) => [{ id: 'prueba-delivery', name: 'Prueba Delivery', concept: 'x', settings: { delivery } }];
async function open(url, delivery, state = {}) {
  const br = await chromium.launch(); const page = await br.newPage({ viewport: { width: 400, height: 860 } });
  const calls = [];
  await page.route('**/*.supabase.co/**', (route) => {
    const u = route.request().url();
    if (u.includes('/rpc/restaurant_public')) return json(route, REST(delivery));
    if (u.includes('/rpc/track_delivery')) return json(route, state.track ? [state.track()] : []);
    if (u.includes('/rest/v1/menu_items')) return json(route, MENU);
    return json(route, []);
  });
  await page.route('**/*n8n-n8n*/**', (route) => { calls.push(JSON.parse(route.request().postData() || '{}')); return json(route, { ok: true, init_point: 'https://mp.test/checkout?pref=abc' }); });
  await page.route('https://mp.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>MercadoPago</h1>' }));
  await page.route(/fonts\.g|unsplash|maps\.g/, (r) => r.abort());
  await page.goto(url, { waitUntil: 'load' });
  return { br, page, calls };
}
(async () => {
  console.log('# pedido normal');
  let { br, page, calls } = await open('http://127.0.0.1:5197/?r=prueba-delivery', { enabled: true, fee: 1500, min_order: 3000, zones: 'Solo pruebas' });
  await page.waitForSelector('text=Empanada de pino'); await page.screenshot({ path: `${OUT}/1-carta.png` });
  await page.getByRole('button', { name: 'Agregar Empanada de pino' }).click();
  check('con $2.500 avisa que faltan $500 para el mínimo', (await page.locator('body').innerText()).includes('Faltan $500 para el mínimo'));
  await page.getByRole('button', { name: 'Principales' }).click();
  await page.getByRole('button', { name: 'Agregar Lomo a lo pobre' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.waitForSelector('text=¿Dónde lo llevamos?'); await page.screenshot({ path: `${OUT}/2-datos.png` });
  const t = await page.locator('body').innerText();
  check('subtotal $6.000, envío $1.500, total $7.500', /\$6\.000/.test(t) && /\$1\.500/.test(t) && /\$7\.500/.test(t));
  await page.getByRole('button', { name: 'Ir a pagar' }).click();
  check('sin datos pide nombre, teléfono y dirección', (await page.locator('body').innerText()).includes('Necesitamos tu nombre'));
  await page.getByPlaceholder('Tu nombre').fill('Ana "Q" Pérez'); await page.getByPlaceholder('+56 9 1234 5678').fill('+56 9 1111 2222'); await page.getByPlaceholder('Calle, número, depto').fill('Av. Prueba 123');
  await page.getByRole('button', { name: 'Ir a pagar' }).click(); await page.waitForTimeout(1200);
  check('mandó UN pedido a delivery-checkout', calls.length === 1);
  const b = calls[0] || {};
  check('viaja solo id y cantidad de cada plato (sin precios)', JSON.stringify(b.items) === JSON.stringify([{ menu_item_id: 'pd-1', qty: 1 }, { menu_item_id: 'pd-2', qty: 1 }]) && !JSON.stringify(b).includes('price') && b.total === undefined);
  check('el nombre con comillas viaja intacto', b.customer_name === 'Ana "Q" Pérez');
  check('redirige a MercadoPago', page.url().startsWith('https://mp.test/checkout'));
  await br.close();

  console.log('# delivery apagado / sin configurar');
  for (const [nombre, delivery] of [['apagado', { enabled: false }], ['sin configurar (plan Básico)', {}]]) {
    ({ br, page } = await open('http://127.0.0.1:5197/?r=prueba-delivery', delivery));
    await page.waitForSelector('text=Delivery no disponible');
    check(`${nombre}: muestra "Delivery no disponible" y no la carta`, (await page.getByText('Lomo a lo pobre').count()) === 0);
    await br.close();
  }
  ({ br, page } = await open('http://127.0.0.1:5197/', {}));
  await page.waitForSelector('text=Enlace incompleto'); check('sin ?r= pide el enlace completo', true); await br.close();

  console.log('# seguimiento');
  let status = 'pending';
  ({ br, page } = await open('http://127.0.0.1:5197/?seguimiento=TOK123', { enabled: true }, { track: () => ({ status, kitchen_status: 'received', eta_minutes: 40, total: 7500, delivery_fee: 1500, restaurant_name: 'Prueba Delivery', items: [{ dish_name: 'Lomo a lo pobre', qty: 1 }] }) }));
  await page.waitForSelector('text=Prueba Delivery'); await page.screenshot({ path: `${OUT}/3-seguimiento.png` });
  const tt = await page.locator('body').innerText();
  check('muestra el restaurante, el plato, el total y el tiempo', tt.includes('1× Lomo a lo pobre') && tt.includes('$7.500') && tt.includes('40 min'));
  await br.close();
  ({ br, page } = await open('http://127.0.0.1:5197/?seguimiento=NOEXISTE', { enabled: true }, {}));
  await page.waitForSelector('text=Pedido no encontrado'); check('un enlace de seguimiento inválido dice "Pedido no encontrado"', true); await br.close();
  console.log(`\n${ok}/${ok + bad}`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });
