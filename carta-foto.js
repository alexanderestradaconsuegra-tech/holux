// Carta con foto, parte sin pantalla: achicar la foto, pedir la lectura y armar la lista para revisar.
export const MAX_FOTOS = 10;
export const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Letra chica necesita más resolución que la foto de un plato: lado mayor 2400 px, siempre JPEG.
export async function photoToBase64(file, max = 2400, quality = 0.85) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("Tu navegador no pudo abrir esta foto. Prueba con una captura o en JPG."); }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * k)); canvas.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas.toDataURL("image/jpeg", quality).split(",")[1];
}

// Una página por pedido. Lanza Error con un mensaje para el dueño; `fatal` = no sirve seguir con las otras.
export async function readMenuPhoto({ url, token, data, categorias }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 300000);
  const stop = (msg, fatal) => Object.assign(new Error(msg), { fatal });
  let res, body;
  try {
    res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify({ access_token: token, image: { media_type: "image/jpeg", data }, categorias }),
    });
    body = await res.json().catch(() => null);
  } catch (e) {
    throw stop(e?.name === "AbortError" ? "La lectura tardó demasiado. Inténtalo de nuevo." : "No hubo conexión. Revisa tu internet e inténtalo de nuevo.", false);
  } finally { clearTimeout(timer); }
  if (!res.ok || !Array.isArray(body?.platos)) {
    throw stop(body?.error || "La lectura con foto no está disponible en este momento. Puedes pegar tu carta como texto.", [401, 403, 404, 429, 503].includes(res.status));
  }
  return body.platos;
}

// Categorías que ya conocemos, sin repetir; la última es la que venía de la página anterior.
export function knownCategories(menuItems, platos) {
  const out = new Map();
  for (const c of [...menuItems.map((m) => m.category), ...platos.map((p) => p.categoria)]) {
    const k = norm(c); if (!k) continue;
    const v = out.get(k) || c; out.delete(k); out.set(k, v);
  }
  return [...out.values()];
}

// Platos leídos (o pegados) → { cats, rows } editables. Marca lo que ya está en la carta y lo repetido entre fotos.
export function buildReview(platos, menuItems = []) {
  const enCarta = new Set(menuItems.map((m) => norm(m.dish)));
  const catNames = new Map(menuItems.map((m) => [norm(m.category), m.category]));
  const cats = [], byCat = new Map(), vistos = new Set();
  const rows = platos.map((p, i) => {
    const k = norm(p.categoria) || "general";
    if (!byCat.has(k)) { byCat.set(k, cats.length); cats.push({ id: cats.length, name: catNames.get(k) || p.categoria || "General" }); }
    const clave = `${norm(p.nombre)}|${p.precio ?? ""}`;
    const dup = enCarta.has(norm(p.nombre)) ? "Ya está en tu carta" : vistos.has(clave) ? "Repetido" : "";
    vistos.add(clave);
    return { id: i, cat: byCat.get(k), name: p.nombre, desc: p.descripcion || "", price: p.precio ? String(p.precio) : "", check: !!p.revisar, dup, on: !dup };
  });
  return { cats, rows };
}
export const validRow = (r) => !!r.name.trim() && Number(r.price) > 0;
export const toImport = ({ cats, rows }) => rows.filter((r) => r.on && validRow(r)).map((r) => ({
  name: r.name.trim(), description: r.desc.trim(), price: Math.round(Number(r.price)),
  category: (cats.find((c) => c.id === r.cat)?.name || "").trim() || "General",
}));
