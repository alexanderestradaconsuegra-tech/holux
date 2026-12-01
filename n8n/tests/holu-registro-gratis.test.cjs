// node n8n/tests/holu-registro-gratis.test.cjs
const fs = require('fs'); const path = require('path'); const assert = require('assert');
const wf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'holu-registro-gratis.json'), 'utf8'));
const CODE = wf.nodes.find((n) => n.name === 'Prepare Free Signup').parameters.jsCode;
const AF = Object.getPrototypeOf(async function () {}).constructor;
const sd = {};
const run = async (body, headers = { 'x-forwarded-for': '1.1.1.1' }) =>
  new AF('$input', '$getWorkflowStaticData', CODE)({ first: () => ({ json: { body, headers } }) }, () => sd);
const ok = (n) => ({ restaurant_name: 'R', owner_name: 'O', owner_email: `u${n}@x.cl` });
let n = 0, f = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('  ok  ' + name); } catch (e) { f++; console.log('  FALLA ' + name + ': ' + e.message); } };
(async () => {
  await t('un registro normal pasa y genera clave de 12', async () => { const r = await run(ok(1)); assert.equal(r[0].json.password.length, 12); });
  await t('3 por hora desde la misma IP, el 4.º se rechaza', async () => {
    await run(ok(2)); await run(ok(3));
    await assert.rejects(() => run(ok(4)), /Demasiados registros desde tu conexión/);
  });
  await t('otra IP sigue pasando', async () => { await run(ok(5), { 'x-forwarded-for': '2.2.2.2, 10.0.0.1' }); });
  await t('el mismo correo no se registra dos veces en 24 h', async () => {
    await assert.rejects(() => run(ok(5), { 'x-forwarded-for': '3.3.3.3' }), /con este correo/);
  });
  await t('pasada una hora la IP se libera', async () => {
    sd.signups.forEach((s) => { s.t -= 61 * 60000; });
    await run(ok(6));
  });
  await t('tope global de 40 por hora', async () => {
    sd.signups = Array.from({ length: 40 }, (_, i) => ({ t: Date.now(), ip: 'x' + i, email: `g${i}@x.cl` }));
    await assert.rejects(() => run(ok(7), { 'x-forwarded-for': '9.9.9.9' }), /Demasiados registros ahora mismo/);
  });
  await t('sin IP conocida no bloquea por IP', async () => {
    sd.signups = [];
    for (let i = 0; i < 5; i++) await run(ok(100 + i), {});
  });
  await t('la validación anterior sigue: sin nombre falla', async () => { await assert.rejects(() => run({ owner_email: 'a@b.cl' }), /Missing required field/); });
  await t('los rechazos no avisan por correo (ESPERADOS)', async () => {
    const af = fs.readFileSync(path.join(__dirname, '..', 'holu-aviso-fallos.code.js'), 'utf8');
    assert.ok(af.includes('Demasiados registros'));
  });
  console.log(`\n${n - f}/${n} pruebas pasaron`); process.exit(f ? 1 : 0);
})();
