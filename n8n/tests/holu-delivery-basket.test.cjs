// node n8n/tests/holu-delivery-basket.test.cjs  (expresiones de Save Basket y MP Create Preference del delivery)
// Prueba local: evalúa las expresiones nuevas de n8n con entradas hostiles.
const assert = require('assert');
const SAVE = `JSON.stringify({ restaurant_id: $json.restaurant_id, customer_name: $json.customer_name, phone: $json.phone, address: $json.address, address_notes: $json.address_notes || null, items: $json.items, subtotal: Number($json.subtotal), delivery_fee: Number($json.delivery_fee), total: Number($json.total), status: 'pending' })`;
const PREF = `JSON.stringify({ external_reference: String($json[0].id), items: [{ title: 'Pedido ' + $('Price Basket').item.json.restaurant_name, quantity: 1, unit_price: Number($('Price Basket').item.json.total), currency_id: 'CLP' }], payer: { name: $('Price Basket').item.json.customer_name }, back_urls: { success: $env.DELIVERY_PUBLIC_URL + '/?seguimiento=' + encodeURIComponent($json[0].track_token), pending: $env.DELIVERY_PUBLIC_URL + '/?seguimiento=' + encodeURIComponent($json[0].track_token), failure: $env.DELIVERY_PUBLIC_URL + '/?r=' + encodeURIComponent($('Price Basket').item.json.restaurant_id) }, auto_return: 'approved', notification_url: $env.N8N_PUBLIC_URL + '/webhook/mp-delivery-webhook?restaurant_id=' + encodeURIComponent($('Price Basket').item.json.restaurant_id) })`;
const ev = (code, ctx) => new Function('$json', '$', '$env', `return ${code}`)(ctx.$json, ctx.$, ctx.$env);
const hostile = { restaurant_id: 'demo', customer_name: 'Juan "El Chico" \\ Pérez', phone: '+56 9 1234 5678","mp_payment_id":"999', address: 'Av. "Los Leones" 123\nDepto 4', address_notes: 'Tocar el "timbre"","order_id":"X', items: [{ menu_item_id: 'a', dish_name: 'Lomo "XL"', unit_price: 100, qty: 2 }], subtotal: 200, delivery_fee: 50, total: 250 };
let n = 0, f = 0; const t = (name, fn) => { n++; try { fn(); console.log('  ok  ' + name); } catch (e) { f++; console.log('  FALLA ' + name + ': ' + e.message); } };
t('Save Basket: con comillas, saltos de línea e intentos de inyección es JSON válido y no agrega columnas', () => {
  const o = JSON.parse(ev(SAVE, { $json: hostile }));
  assert.deepEqual(Object.keys(o).sort(), ['address', 'address_notes', 'customer_name', 'delivery_fee', 'items', 'phone', 'restaurant_id', 'status', 'subtotal', 'total']);
  assert.equal(o.phone, hostile.phone); assert.equal(o.address, hostile.address); assert.equal(o.status, 'pending'); assert.equal(o.total, 250);
});
t('Save Basket: sin notas manda null', () => { assert.equal(JSON.parse(ev(SAVE, { $json: { ...hostile, address_notes: null } })).address_notes, null); });
const ctx = { $json: [{ id: 'DR-1', track_token: 'tok&x=1' }], $: () => ({ item: { json: { restaurant_name: 'Café "El Sur"', customer_name: 'Ana "Q"', total: 250, restaurant_id: 'demo&evil=1' } } }), $env: { DELIVERY_PUBLIC_URL: 'https://d.x', N8N_PUBLIC_URL: 'https://n8n.x' } };
t('Preferencia MP: nombres con comillas siguen siendo JSON válido', () => { const o = JSON.parse(ev(PREF, ctx)); assert.equal(o.items[0].title, 'Pedido Café "El Sur"'); assert.equal(o.payer.name, 'Ana "Q"'); assert.equal(o.items[0].unit_price, 250); assert.equal(o.external_reference, 'DR-1'); });
t('Preferencia MP: la URL del webhook no deja colar parámetros', () => { const o = JSON.parse(ev(PREF, ctx)); assert.equal(o.notification_url, 'https://n8n.x/webhook/mp-delivery-webhook?restaurant_id=demo%26evil%3D1'); assert.equal(o.back_urls.success, 'https://d.x/?seguimiento=tok%26x%3D1'); });
console.log(`${n - f}/${n}`); process.exit(f ? 1 : 0);
