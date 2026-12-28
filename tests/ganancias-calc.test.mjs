// node tests/ganancias-calc.test.mjs
import assert from 'node:assert';
import { analyze, net, suggestPrice } from '../ganancias-calc.js';
let n = 0, f = 0;
const t = (name, fn) => { n++; try { fn(); console.log('  ok  ' + name); } catch (e) { f++; console.log('  FALLA ' + name + ': ' + e.message); } };
const R = (id, category, price, sold, cost, extra = {}) => ({ menu_item_id: id, dish_name: id, category, price, sold, revenue: price * sold, cost, tags: [], available: true, ...extra });
const by = (a, id) => a.dishes.find((d) => d.id === id);

t('la ganancia descuenta el IVA: $11.900 con costo $4.000 deja $6.000', () => assert.equal(Math.round(by(analyze([R('a', 'P', 11900, 1, 4000)]), 'a').margin), 6000));
t('ganancia del período = ventas sin IVA − costos', () => assert.equal(analyze([R('a', 'P', 11900, 10, 4000)]).profit, 60000));
const rows = [R('estrella', 'P', 13900, 80, 3900), R('subir', 'P', 15900, 130, 9500), R('promover', 'P', 16900, 10, 5200), R('revisar', 'P', 17900, 9, 11500)];
const a = analyze(rows);
t('popular y rentable → cuídalo', () => assert.equal(by(a, 'estrella').action, 'star'));
t('popular que deja poco → subir precio', () => assert.equal(by(a, 'subir').action, 'raise'));
t('rentable que nadie pide → destacar', () => assert.equal(by(a, 'promover').action, 'promote'));
t('ni se vende ni deja → revisar', () => assert.equal(by(a, 'revisar').action, 'review'));
t('la sugerencia nunca pasa de 8% y termina en 00', () => { const d = by(a, 'subir'); assert.ok(d.newPrice > d.price && d.newPrice <= d.price * 1.08 && d.newPrice % 100 === 0); });
t('la mejora estimada es solo la diferencia sin IVA por lo vendido', () => { const d = by(a, 'subir'); assert.equal(d.gain, Math.round((net(d.newPrice) - net(d.price)) * 130)); });
t('con 7 días la mejora se lleva a un mes', () => { const d = by(analyze(rows, 7), 'subir'); assert.equal(d.gain, Math.round((net(d.newPrice) - net(d.price)) * 130 * 30 / 7)); });
t('un plato que se vende bajo su costo se marca como pérdida, con precio que sí deja', () => { const d = by(analyze([R('x', 'P', 5000, 20, 6000), R('y', 'P', 9000, 20, 2000)]), 'x'); assert.equal(d.action, 'loses'); assert.ok(net(d.newPrice) > d.cost); });
t('una bebida no se compara con un fondo', () => { const b = analyze([...rows, R('b1', 'Bebidas', 5000, 60, 1000), R('b2', 'Bebidas', 4000, 50, 900)]); assert.equal(by(b, 'b1').action, 'star'); });
t('con menos de 10 ventas o un solo plato no aconseja', () => { assert.equal(by(analyze([R('a', 'P', 9000, 3, 2000), R('b', 'P', 9000, 2, 4000)]), 'a').action, 'wait'); assert.equal(by(analyze([R('a', 'P', 9000, 90, 2000)]), 'a').action, 'wait'); });
t('sin costo no inventa: queda en la lista de faltantes, por ventas', () => { const c = analyze([R('p', 'P', 1000, 1, null), R('q', 'P', 9000, 50, null)]); assert.deepEqual(c.missing.map((d) => d.id), ['q', 'p']); assert.equal(c.profit, 0); assert.equal(c.coverage, 0); });
t('un plato apagado no recibe consejo', () => assert.equal(by(analyze([...rows, R('off', 'P', 9000, 50, 5000, { available: false })]), 'off').action, undefined));
t('sin ventas ni platos no revienta', () => { assert.equal(analyze([]).opportunity, 0); assert.equal(analyze(null).profit, 0); assert.equal(by(analyze([R('a', 'P', 9000, 0, 3000)]), 'a').action, 'wait'); });
t('si el tope no alcanza ni para $100 no sugiere', () => assert.equal(suggestPrice(1000, 100, 900), null));
console.log(`\n${n - f}/${n}`); process.exit(f ? 1 : 0);
