import { useEffect, useMemo, useState } from "react";
import { analyze, net } from "./ganancias-calc.js";

// "Ganancias": qué plato deja plata, cuál no, y qué hacer hoy. Solo administrador (la base lo exige).
const PERIODS = [[7, "7 días"], [30, "30 días"], [90, "90 días"]];
const FEATURED = "Recomendado";
const isFeatured = (d) => d.tags.some((t) => String(t).toLowerCase() === FEATURED.toLowerCase());

// Una estimación no se muestra al peso: $138.151 → $138.000.
const approx = (n) => { const step = n >= 10000 ? 1000 : 100; return Math.round(n / step) * step; };

const CSS = `
.gn-hero{display:grid;grid-template-columns:1.2fr 1fr;gap:20px;align-items:end}
.gn-hero strong{display:block;font-size:clamp(34px,5vw,52px);line-height:1.05;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.gn-hero .up{color:var(--green)}
.gn-muted{color:var(--muted);font-size:13px;line-height:1.5;margin:0}
.gn-tip{display:grid;grid-template-columns:1fr auto;gap:8px 18px;align-items:center;padding:16px 0;border-top:1px solid var(--line)}
.gn-tip:first-of-type{border-top:0}
.gn-tip>div>b{font-size:16px}
.gn-tip p b{font-size:inherit;color:var(--text)}
.gn-tip p{margin:4px 0 0}
.gn-tip .btn,.gn-cost .btn{min-height:44px}
.gn-cost{display:grid;grid-template-columns:1fr 130px auto;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.gn-wrap{overflow-x:auto}
.gn-table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.gn-table th{color:var(--muted);font-size:12px;font-weight:700;text-align:right;padding:8px 10px;white-space:nowrap}
.gn-table td{text-align:right;padding:11px 10px;border-top:1px solid var(--line);white-space:nowrap}
.gn-table th:first-child,.gn-table td:first-child{text-align:left;padding-left:0;white-space:normal;min-width:130px}
.gn-link{background:none;border:0;color:inherit;font:inherit;text-decoration:underline;text-decoration-style:dotted;text-underline-offset:4px;cursor:pointer;min-height:32px}
@media(max-width:640px){.gn-hero,.gn-tip{grid-template-columns:1fr}.gn-tip .btn{width:100%}.gn-cost{grid-template-columns:1fr 110px}.gn-cost .btn{grid-column:1/-1}}
`;

const LABEL = {
  loses: ["Pierdes plata", "red"], raise: ["Sube el precio", ""], promote: ["Destácalo", "blue"],
  review: ["Revísalo", ""], star: ["Cuídalo", "green"], wait: ["Faltan ventas", ""],
};

function CostInput({ dish, onSave, onDone, money }) {
  const [v, setV] = useState(dish.cost ? String(dish.cost) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (e) => {
    e.preventDefault();
    const n = Math.round(Number(v));
    if (!(n > 0)) return setErr("Ingresa cuánto te cuesta hacerlo");
    setBusy(true); setErr("");
    try { await onSave(dish.id, n); onDone?.(); }
    catch (x) { setErr(x.message.slice(0, 120)); setBusy(false); }
  };
  return (
    <form className="gn-cost" onSubmit={save}>
      <label htmlFor={`c-${dish.id}`}><b>{dish.name}</b><span className="gn-muted" style={{ display: "block" }}>Se vende a {money(dish.price)}{dish.sold ? ` · ${dish.sold} vendidos` : ""}</span></label>
      <input id={`c-${dish.id}`} className="input" type="number" inputMode="numeric" min="1" placeholder="Costo $" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn primary" disabled={busy || !v}>{busy ? "Guardando..." : "Guardar"}</button>
      {err && <p role="alert" style={{ gridColumn: "1/-1", margin: 0, color: "var(--red2)", fontSize: 13 }}>{err}</p>}
    </form>
  );
}

function Tip({ dish, state, money, onApplied }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const item = state.menuItems.find((m) => m.id === dish.id);
  const priceTip = dish.action === "raise" || dish.action === "loses";
  const apply = async () => {
    if (!item) return setErr("Abre la pestaña Carta y vuelve a intentarlo.");
    setBusy(true); setErr("");
    try {
      const tags = [FEATURED, ...String(item.tags || "").split(",").map((t) => t.trim()).filter(Boolean)].join(",");
      await state.saveMenuItem(priceTip ? { ...item, price: dish.newPrice } : { ...item, tags });
      onApplied(priceTip ? `${dish.name} ahora cuesta ${money(dish.newPrice)} en tu carta QR.` : `${dish.name} ahora aparece como «${FEATURED}» en tu carta QR.`);
    } catch (e) { setErr(e.message.slice(0, 140)); setBusy(false); }
  };
  const [label, tone] = LABEL[dish.action];
  return (
    <div className="gn-tip">
      <div>
        <b>{dish.name}</b> <span className={`badge ${tone}`} style={{ marginLeft: 6 }}>{label}</span>
        <p className="gn-muted">
          {dish.action === "loses" && <>Hacerlo cuesta {money(dish.cost)} y te quedan {money(Math.round(net(dish.price)))} sin IVA. Con {money(dish.newPrice)} deja de perder.</>}
          {dish.action === "raise" && <>Se vende mucho, pero te deja solo {money(Math.round(dish.margin))} por plato. De {money(dish.price)} a <b>{money(dish.newPrice)}</b> ganarías unos <b style={{ color: "var(--green)" }}>{money(approx(dish.gain))} más al mes</b> si vendes lo mismo.</>}
          {dish.action === "promote" && <>Te deja {money(Math.round(dish.margin))} por plato, más que otros de {dish.category}, pero se pide poco ({dish.sold} vendidos). Que se vea en la carta y que el camarero lo ofrezca.</>}
          {dish.action === "review" && <>Vende poco ({dish.sold}) y deja menos que otros de {dish.category}: {money(Math.round(dish.margin))}. Baja su costo, cámbiale el precio o sácalo de la carta.</>}
        </p>
        {err && <p role="alert" style={{ color: "var(--red2)", fontSize: 13 }}>{err}</p>}
      </div>
      {priceTip && (confirm
        ? <div style={{ display: "flex", gap: 8 }}><button className="btn primary" disabled={busy} onClick={apply}>{busy ? "Cambiando..." : `Sí, ${money(dish.newPrice)}`}</button><button className="btn ghost" disabled={busy} onClick={() => setConfirm(false)}>No</button></div>
        : <button className="btn primary" onClick={() => setConfirm(true)}>Cambiar a {money(dish.newPrice)}</button>)}
      {dish.action === "promote" && <button className="btn ghost" disabled={busy} onClick={apply}>{busy ? "Destacando..." : "Destacar en la carta"}</button>}
    </div>
  );
}

export function ProfitView({ state, rpc, money }) {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const [editing, setEditing] = useState(null);

  const load = async () => {
    try { const r = await rpc("dish_profit", { p_days: days }, state.authToken); setRows(Array.isArray(r) ? r : []); setErr(""); }
    catch (e) { setErr(e.message.slice(0, 160)); }
  };
  useEffect(() => { load(); }, [days]);
  const saveCost = async (id, cost) => { await rpc("save_dish_cost", { p_menu_item_id: id, p_cost: cost }, state.authToken); await load(); };

  const a = useMemo(() => analyze(rows, days), [rows, days]);
  const ORDER = { loses: 0, raise: 1, promote: 2, review: 3 };
  const tips = a.dishes.filter((d) => d.action in ORDER && !(d.action === "promote" && isFeatured(d)))
    .sort((x, y) => ORDER[x.action] - ORDER[y.action] || (y.gain || 0) - (x.gain || 0));
  const costed = a.ranking.length;

  if (err && !rows) return <div className="panel"><p style={{ color: "var(--red2)", textAlign: "center", padding: "32px 0" }}>No se pudieron cargar tus ganancias: {err}</p><div style={{ textAlign: "center" }}><button className="btn ghost" onClick={load}>Reintentar</button></div></div>;
  if (!rows) return <div className="panel"><p style={{ color: "var(--muted)", textAlign: "center", padding: "32px 0" }}>Calculando tus ganancias...</p></div>;
  if (rows.length === 0) return <div className="panel"><h2>Ganancias</h2><p className="gn-muted" style={{ padding: "14px 0" }}>Primero carga tus platos en la pestaña Carta. Con el costo de cada uno, aquí verás cuáles te dejan plata.</p></div>;

  return (
    <div className="grid">
      <style>{CSS}</style>
      <div className="panel">
        <div className="panel-head">
          <h2>Lo que de verdad ganas</h2>
          <div className="period-switch" role="group" aria-label="Período">{PERIODS.map(([d, l]) => <button key={d} aria-pressed={days === d} className={days === d ? "on" : ""} onClick={() => { setDays(d); setDone(""); }}>{l}</button>)}</div>
        </div>
        {costed === 0
          ? <p className="gn-muted" style={{ fontSize: 15 }}>Vendiste {money(a.revenue)} en {days} días. Para saber cuánto te quedó, dinos cuánto te cuesta hacer cada plato. Empieza por los 5 que más vendes: toma dos minutos.</p>
          : <div className="gn-hero">
              <div>
                <strong>{money(a.profit)}</strong>
                <p className="gn-muted" style={{ marginTop: 8 }}>te dejaron tus platos en {days} días, después de IVA e ingredientes, de {money(a.revenue)} vendidos. Todavía faltan sueldos, arriendo y otros gastos.{a.coverage < 0.95 && a.revenue > 0 ? ` Calculado con el ${Math.round(a.coverage * 100)}% de tus ventas: a ${a.missing.length} ${a.missing.length === 1 ? "plato le" : "platos les"} falta el costo.` : ""}</p>
              </div>
              {a.opportunity > 0 && <div><strong className="up">+{money(approx(a.opportunity))}</strong><p className="gn-muted" style={{ marginTop: 8 }}>más al mes podrías ganar con los cambios de precio de abajo, si vendes lo mismo.</p></div>}
            </div>}
      </div>

      {done && <div role="status" className="panel" style={{ color: "var(--green)", fontWeight: 700 }}>{done}</div>}

      {tips.length > 0 && <div className="panel"><div className="panel-head"><h2>Qué hacer hoy</h2></div>
        {tips.map((d) => <Tip key={`${d.id}-${d.action}`} dish={d} state={state} money={money} onApplied={(m) => { setDone(m); load(); }} />)}
      </div>}
      {tips.length === 0 && costed > 0 && <div className="panel"><h2>Qué hacer hoy</h2><p className="gn-muted" style={{ marginTop: 8 }}>{a.dishes.some((d) => d.action === "star") ? "Nada urgente: tus platos costeados dejan una buena ganancia." : "Aún no hay ventas suficientes para darte un consejo serio. Vuelve cuando lleves al menos 10 platos vendidos por categoría."}</p></div>}

      {a.missing.length > 0 && <div className="panel"><div className="panel-head"><div><h2>¿Cuánto te cuesta hacerlo?</h2><p className="gn-muted" style={{ marginTop: 4 }}>Solo ingredientes, sin IVA, para una porción. Un valor aproximado sirve. Tus clientes y tu equipo no lo ven.</p></div></div>
        {a.missing.slice(0, 5).map((d) => <CostInput key={d.id} dish={d} onSave={saveCost} money={money} />)}
        {a.missing.length > 5 && <p className="gn-muted" style={{ paddingTop: 12 }}>Y {a.missing.length - 5} más, ordenados por lo que venden.</p>}
      </div>}

      {costed > 0 && <div className="panel"><div className="panel-head"><h2>Plato por plato</h2></div>
        <div className="gn-wrap"><table className="gn-table">
          <thead><tr><th>Plato</th><th>Ganancia</th><th>Vendidos</th><th>Precio</th><th>Costo</th><th>Te deja c/u</th></tr></thead>
          <tbody>{a.ranking.map((d) => <tr key={d.id}>
            <td>{d.name}{!d.available && <span className="gn-muted"> (no disponible)</span>}</td>
            <td><b style={{ color: d.profit < 0 ? "var(--red2)" : undefined }}>{money(Math.round(d.profit))}</b></td>
            <td>{d.sold}</td><td>{money(d.price)}</td>
            <td><button className="gn-link" aria-label={`Editar costo de ${d.name}`} onClick={() => setEditing(d.id)}>{money(d.cost)}</button></td>
            <td style={{ color: d.margin <= 0 ? "var(--red2)" : undefined }}>{money(Math.round(d.margin))}</td>
          </tr>)}</tbody>
        </table></div>
        {editing && a.ranking.some((d) => d.id === editing) && <div style={{ marginTop: 12 }}><CostInput key={editing} dish={a.ranking.find((d) => d.id === editing)} onSave={saveCost} onDone={() => setEditing(null)} money={money} /></div>}
        <p className="gn-muted" style={{ marginTop: 12 }}>Toca un costo para cambiarlo. Si un plato tiene receta en Inventario y no escribiste su costo, se calcula con el precio de los insumos.</p>
      </div>}
    </div>
  );
}

// Aviso corto en Resumen: solo aparece si hay plata concreta por ganar.
export function ProfitTeaser({ authToken, rpc, money, onOpen }) {
  const [gain, setGain] = useState(0);
  useEffect(() => {
    let off = false;
    rpc("dish_profit", { p_days: 30 }, authToken).then((r) => { if (!off) setGain(analyze(r, 30).opportunity); }).catch(() => {});
    return () => { off = true; };
  }, []);
  if (gain < 5000) return null;
  return (
    <div className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <div><b>Tu carta puede dejarte unos {money(approx(gain))} más al mes</b><p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>Hay platos que se venden mucho y te dejan poco.</p></div>
      <button className="btn primary" style={{ minHeight: 44 }} onClick={onOpen}>Ver cuáles</button>
    </div>
  );
}
