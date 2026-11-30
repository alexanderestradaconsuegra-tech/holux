const { chromium } = require('playwright');
const B = 'http://localhost:4180';
const OUT = process.argv[2];
const items = [
  ['m1', 'Entradas', 'Ceviche de reineta', 'Cítricos, cebolla morada y cilantro', 9900, 'ceviche'],
  ['m2', 'Entradas', 'Empanada de pino', 'Masa casera, horno de barro', 4500, 'empanada'],
  ['m3', 'Principales', 'Lomo a lo pobre', 'Papas fritas, cebolla y huevo', 15900, 'lomo'],
  ['m4', 'Principales', 'Pastel de choclo', 'En greda, con pino tradicional', 13900, 'pastel'],
  ['m5', 'Postres', 'Leche asada', 'Caramelo natural', 5500, 'leche'],
  ['m6', 'Bebidas', 'Pisco sour', 'Pisco 35°, limón de pica', 6900, 'pisco'],
].map(([id, category, name, subtitle, price, img], i) => ({
  id, category, name, subtitle, description: subtitle, price,
  avg_prep_minutes: 15, kcal: 0, tags: i === 2 || i === 0 ? ['TOP'] : [], allergens: [], wine_pair: '',
  image_url: `${B}/platos/${img}.jpg`, sort_order: i, available: true, visible_client: true,
}));

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 804 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  // El comodín va primero: Playwright aplica primero la ruta registrada más recientemente.
  await p.route('https://*.supabase.co/**', (r) => r.fulfill({ json: [] }));
  await p.route('**/rest/v1/rpc/resolve_qr', (r) => r.fulfill({ json: [{ table_id: 7, table_number: 7, label: 'Mesa 7', zone: 'Salón', active: true, restaurant_id: 'demo', restaurant_name: 'Restaurante Demo', concept: 'Cocina chilena', google_review_url: '' }] }));
  await p.route('**/rest/v1/rpc/restaurant_public', (r) => r.fulfill({ json: [{ settings: { promos: [] } }] }));
  await p.route('**/rest/v1/menu_items*', (r) => r.fulfill({ json: items }));
  await p.route('**/rest/v1/orders*', (r) => r.fulfill({ json: [] }));
  await p.goto(B + '/?qr=DEMO7');
  await p.waitForTimeout(2200);
  await p.click('nav.nav button:has-text("Carta")');
  await p.waitForTimeout(1500);
  await p.screenshot({ path: OUT + '/screen_a.png' });
  await p.click('button.add >> nth=0');
  await p.waitForTimeout(500);
  await p.click('button.add >> nth=2');
  await p.waitForTimeout(1100);
  await p.screenshot({ path: OUT + '/screen_b.png' });
  await b.close();
})();

