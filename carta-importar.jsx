import { useEffect, useRef, useState } from "react";
import { MAX_FOTOS, buildReview, knownCategories, photoToBase64, readMenuPhoto, toImport, validRow } from "./carta-foto.js";

// Cargar la carta: con fotos (las lee n8n → `menu-from-photo`) o pegando texto. Siempre se revisa antes de guardar.
const CSS = `
.ci-drop{display:grid;justify-items:center;gap:8px;text-align:center;padding:34px 18px;border:1.5px dashed var(--gold);border-radius:18px;cursor:pointer}
.ci-drop:hover,.ci-drop:focus-within{background:rgba(var(--surface-rgb),.05)}
.ci-drop:focus-within{outline:2px solid var(--gold2);outline-offset:2px}
.ci-drop b{font-size:19px}
.ci-muted{color:var(--muted);font-size:13.5px;line-height:1.5;margin:0}
.ci-file{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.ci-photos{display:grid;gap:8px;margin:14px 0 0;padding:0;list-style:none}
.ci-photos li{display:grid;grid-template-columns:52px 1fr auto;gap:12px;align-items:center;min-height:64px}
.ci-photos img,.ci-thumbs img{width:52px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line);display:block}
.ci-photos small{display:block;color:var(--muted);margin-top:2px}
.ci-photos .err{color:var(--red2)}.ci-photos .ok{color:var(--green)}
.ci-foot{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;align-items:center;margin-top:16px}
.ci-foot .btn,.ci-photos .btn{min-height:44px}
.ci-foot .grow{margin-right:auto}
.ci-link{background:none;border:0;color:inherit;font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:4px;cursor:pointer;min-height:44px;padding:0}
.ci-thumbs{display:flex;gap:8px;overflow-x:auto;padding:2px 0 12px}
.ci-cat{display:flex;align-items:center;gap:10px;margin:18px 0 4px}
.ci-cat .input{font-weight:800;font-size:17px;max-width:340px}
.ci-row{display:grid;grid-template-columns:auto minmax(0,1fr) 120px 150px;gap:8px 10px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.ci-row.off{opacity:.55}
.ci-row input[type=checkbox]{width:22px;height:22px;accent-color:var(--gold);margin:0 4px}
.ci-row .desc{grid-column:2/-1;font-size:13.5px}
.ci-row .note{grid-column:2/-1;margin:0;font-size:13px;color:var(--gold2)}
.ci-row .input,.ci-row .select{width:100%;min-width:0}
.ci-row .warn{border-color:var(--gold2)}
.ci-bar{position:sticky;bottom:-18px;margin:16px -18px -18px;padding:12px 18px 18px;background:var(--surface-solid);border-top:1px solid var(--line)}
.ci-bar .ci-foot{margin-top:0}
.ci-empty{display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap}
.ci-empty h2{margin:0 0 4px}
.ci-spin{display:inline-block;width:14px;height:14px;border:2px solid var(--line);border-top-color:var(--gold);border-radius:50%;animation:ci-s 1s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes ci-s{to{transform:rotate(1turn)}}
@media(prefers-reduced-motion:reduce){.ci-spin{animation-duration:4s}}
@media(max-width:640px){.ci-row{grid-template-columns:auto 112px minmax(0,1fr)}.ci-row .name{grid-column:2/-1}.ci-row .price{grid-column:2}.ci-bar{bottom:-14px;margin:16px -14px -14px;padding:12px 14px 14px}.ci-bar .btn.primary{flex:1 1 100%}.ci-foot .grow{margin-right:0}}
`;

export function MenuEmpty({ onStart, canPhoto }) {
  return <section className="panel ci-empty"><style>{CSS}</style>
    <div><h2>{canPhoto ? "Carga tu carta con una foto" : "Carga tu carta"}</h2><p className="ci-muted">{canPhoto ? "Fotografía tu carta de papel y nosotros anotamos platos y precios. Tú solo revisas." : "Pega tu menú como texto o desde Excel y agrega todos los platos de una vez."}</p></div>
    <button className="btn primary" onClick={onStart}>Cargar mi carta</button>
  </section>;
}

export function MenuImporter({ state, onClose, parseText, webhookUrl, getToken, canPhoto }) {
  const [step, setStep] = useState(canPhoto ? "fotos" : "texto"); // fotos | texto | revisar
  const [photos, setPhotos] = useState([]);   // { id, file, url, status: lista|leyendo|ok|error, platos, error }
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [review, setReview] = useState({ cats: [], rows: [] });
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const alive = useRef(true);
  const urls = useRef([]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; urls.current.forEach((u) => URL.revokeObjectURL(u)); }; }, []);

  const addPhotos = (e) => {
    const files = [...(e.target.files || [])]; e.target.value = "";
    const room = MAX_FOTOS - photos.length;
    setErr(files.length > room ? `Puedes cargar hasta ${MAX_FOTOS} fotos por vez. Las demás, en una segunda carga.` : "");
    const add = files.slice(0, room).map((file) => { const url = URL.createObjectURL(file); urls.current.push(url); return { id: url, file, url, status: "lista" }; });
    setPhotos((p) => [...p, ...add]);
  };

  // Volver a la revisión sin haber leído nada nuevo conserva las correcciones.
  const source = useRef(null);
  const openReview = (list) => {
    const same = source.current && source.current.length === list.length && source.current.every((p, i) => p === list[i]);
    source.current = list; setErr(""); setStep("revisar");
    if (same) return;
    setReview(buildReview(list, state.menuItems)); setOnlyCheck(false);
  };

  const readAll = async () => {
    setBusy(true); setErr("");
    let list = photos;
    const patch = (id, v) => { list = list.map((p) => p.id === id ? { ...p, ...v } : p); if (alive.current) setPhotos(list); };
    for (const ph of photos) {
      if (ph.status === "ok") continue;
      patch(ph.id, { status: "leyendo", error: "" });
      try {
        const data = await photoToBase64(ph.file);
        const antes = list.slice(0, list.findIndex((p) => p.id === ph.id)).flatMap((p) => p.platos || []);
        const platos = await readMenuPhoto({ url: webhookUrl, token: await getToken(state.authToken), data, categorias: knownCategories(state.menuItems, antes) });
        if (!alive.current) return;
        patch(ph.id, { status: "ok", platos });
      } catch (e) {
        if (!alive.current) return;
        patch(ph.id, { status: "error", error: e.message });
        if (e.fatal) break;
      }
    }
    setBusy(false);
    if (list.every((p) => p.status === "ok")) openReview(list.flatMap((p) => p.platos));
  };

  const readText = () => {
    const parsed = parseText(text);
    if (!parsed.length) return setErr("No se reconoció ningún plato. Cada plato necesita un precio al final de la línea.");
    openReview(parsed.map((r) => ({ categoria: r.category, nombre: r.name, precio: r.price })));
  };

  const setRow = (id, v) => setReview((r) => ({ ...r, rows: r.rows.map((x) => x.id === id ? { ...x, ...v } : x) }));
  const setCat = (id, name) => setReview((r) => ({ ...r, cats: r.cats.map((c) => c.id === id ? { ...c, name } : c) }));
  const ready = toImport(review);
  const missing = review.rows.filter((r) => r.on && !validRow(r)).length;
  const doubts = review.rows.filter((r) => r.on && (r.check || !validRow(r))).length;
  const readyPlatos = photos.flatMap((p) => p.platos || []);

  const save = async () => {
    setSaving(true); setErr("");
    try { await state.importMenuItems(ready); onClose(ready.length); }
    catch (e) { setErr(`No se pudo guardar: ${e.message.slice(0, 140)}`); setSaving(false); }
  };
  const close = () => {
    if ((busy || step === "revisar" || readyPlatos.length) && !window.confirm("¿Salir sin guardar? Se pierde lo que ya leímos.")) return;
    onClose(0);
  };

  const fotos = <>
    {photos.length === 0
      ? <label className="ci-drop">
          <input className="ci-file" type="file" accept="image/*" multiple onChange={addPhotos} />
          <b>Tomar o elegir fotos</b>
          <span className="ci-muted">Una foto por página, de frente, sin reflejos y con la letra legible.<br />También sirve la foto de una pizarra o una captura de tu carta.</span>
        </label>
      : <>
          <ul className="ci-photos" aria-live="polite">
            {photos.map((p, i) => <li key={p.id}>
              <img src={p.url} alt={`Página ${i + 1}`} />
              <div><b>Página {i + 1}</b>
                {p.status === "lista" && <small>{busy ? "En espera" : "Lista para leer"}</small>}
                {p.status === "leyendo" && <small><span className="ci-spin" aria-hidden="true" />Leyendo platos y precios. Puede tardar un minuto.</small>}
                {p.status === "ok" && <small className="ok">{p.platos.length} plato{p.platos.length === 1 ? "" : "s"}</small>}
                {p.status === "error" && <small className="err">{p.error}</small>}
              </div>
              {!busy && <button className="btn ghost" aria-label={`Quitar página ${i + 1}`} onClick={() => setPhotos((l) => l.filter((x) => x.id !== p.id))}>Quitar</button>}
            </li>)}
          </ul>
          {!busy && photos.length < MAX_FOTOS && <label className="ci-link" style={{ display: "inline-flex", alignItems: "center", marginTop: 6 }}>
            <input className="ci-file" type="file" accept="image/*" multiple onChange={addPhotos} />Agregar otra página</label>}
        </>}
    {err && <p role="alert" style={{ color: "var(--red2)", fontSize: 13 }}>{err}</p>}
    <div className="ci-foot">
      {!busy && <button className="ci-link grow" onClick={() => { setErr(""); setStep("texto"); }}>Prefiero pegar el texto</button>}
      {!busy && readyPlatos.length > 0 && <button className="btn ghost" onClick={() => openReview(readyPlatos)}>Revisar {readyPlatos.length} platos</button>}
      {photos.length > 0 && <button className="btn primary" onClick={readAll} disabled={busy || photos.every((p) => p.status === "ok")}>
        {busy ? "Leyendo..." : photos.some((p) => p.status === "error") ? "Reintentar" : photos.length === 1 ? "Leer mi carta" : `Leer ${photos.length} páginas`}</button>}
    </div>
  </>;

  const texto = <>
    <textarea className="textarea" aria-label="Texto de tu carta" style={{ minHeight: 240, fontFamily: "ui-monospace,SFMono-Regular,Menlo,monospace", fontSize: 13 }} value={text} onChange={(e) => setText(e.target.value)}
      placeholder={"ENTRADAS\nBurrata di Bufala   $14.500\nOlivas marinadas    $5.900\n\nPRINCIPALES\nPasta del día       $14.900\n\n— o en CSV —\nPasta del día;Principales;14900"} />
    <p className="ci-muted" style={{ marginTop: 8 }}>Una línea con precio es un plato. Una línea sin precio es el nombre de la categoría.</p>
    {err && <p role="alert" style={{ color: "var(--red2)", fontSize: 13 }}>{err}</p>}
    <div className="ci-foot">
      {canPhoto ? <button className="ci-link grow" onClick={() => { setErr(""); setStep("fotos"); }}>Mejor con fotos</button>
        : <span className="ci-muted grow">Con el plan Completo puedes cargarla con una foto.</span>}
      <button className="btn primary" onClick={readText} disabled={!text.trim()}>Analizar</button>
    </div>
  </>;

  const revisar = <>
    {photos.length > 0 && <div className="ci-thumbs">{photos.map((p, i) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" aria-label={`Ver la foto de la página ${i + 1}`}><img src={p.url} alt="" /></a>)}</div>}
    {doubts > 0 && <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, cursor: "pointer" }}>
      <input type="checkbox" checked={onlyCheck} onChange={(e) => setOnlyCheck(e.target.checked)} style={{ width: 20, height: 20, accentColor: "var(--gold)" }} />
      Ver solo los {doubts} por revisar</label>}
    {review.cats.map((c) => {
      const rows = review.rows.filter((r) => r.cat === c.id && (!onlyCheck || (r.on && (r.check || !validRow(r)))));
      if (!rows.length) return null;
      return <section key={c.id}>
        <div className="ci-cat"><input className="input" aria-label="Nombre de la categoría" value={c.name} onChange={(e) => setCat(c.id, e.target.value)} /><span className="ci-muted">{rows.length}</span></div>
        {rows.map((r) => <div key={r.id} className={`ci-row${r.on ? "" : " off"}`}>
          <input type="checkbox" aria-label={`Incluir ${r.name}`} checked={r.on} onChange={(e) => setRow(r.id, { on: e.target.checked })} />
          <input className={`input name${!r.name.trim() ? " warn" : ""}`} aria-label="Plato" value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} />
          <input className={`input price${Number(r.price) > 0 && !r.check ? "" : " warn"}`} aria-label={`Precio de ${r.name}`} type="number" inputMode="numeric" min="1" placeholder="Precio $" value={r.price} onChange={(e) => setRow(r.id, { price: e.target.value })} />
          <select className="select" aria-label={`Categoría de ${r.name}`} value={r.cat} onChange={(e) => setRow(r.id, { cat: Number(e.target.value) })}>{review.cats.map((k) => <option key={k.id} value={k.id}>{k.name || "Sin nombre"}</option>)}</select>
          {(r.desc || photos.length > 0) && <input className="input desc" aria-label={`Descripción de ${r.name}`} placeholder="Descripción (opcional)" value={r.desc} onChange={(e) => setRow(r.id, { desc: e.target.value })} />}
          {r.dup ? <p className="note">{r.dup}. Márcalo si igual quieres agregarlo.</p>
            : !(Number(r.price) > 0) ? <p className="note">Falta el precio.</p>
            : r.check ? <p className="note">No se leía bien. Compáralo con tu carta. <button className="ci-link" style={{ minHeight: 32, fontSize: 13 }} onClick={() => setRow(r.id, { check: false })}>Está bien</button></p> : null}
        </div>)}
      </section>;
    })}
    <div className="ci-bar">
      {err && <p role="alert" style={{ color: "var(--red2)", fontSize: 13, margin: "0 0 8px" }}>{err}</p>}
      <div className="ci-foot">
        <span className="ci-muted grow">{missing > 0 ? `${missing} sin precio no se agregará${missing === 1 ? "" : "n"}.` : "Quedan visibles para tus clientes al agregarlos."}</span>
        <button className="btn ghost" onClick={() => { setErr(""); setStep(photos.length ? "fotos" : "texto"); }} disabled={saving}>Volver</button>
        <button className="btn primary" onClick={save} disabled={saving || !ready.length}>{saving ? "Agregando..." : `Agregar ${ready.length} plato${ready.length === 1 ? "" : "s"}`}</button>
      </div>
    </div>
  </>;

  return <div className="modal-backdrop"><style>{CSS}</style><div className="modal" role="dialog" aria-modal="true" aria-label="Cargar carta">
    <div className="panel-head">
      <div><h2>{step === "revisar" ? "Revisa tu carta" : "Carga tu carta"}</h2>
        <p style={{ margin: "4px 0 0" }}>{step === "revisar" ? `${review.rows.length} platos leídos. Corrige lo que haga falta antes de agregarlos.` : step === "texto" ? "Pega tu menú tal como lo tienes, o un CSV exportado de Excel." : "Fotografía tu carta y anotamos los platos y precios por ti."}</p></div>
      <button className="btn ghost" onClick={close}>Cerrar</button>
    </div>
    {step === "fotos" ? fotos : step === "texto" ? texto : revisar}
  </div></div>;
}
