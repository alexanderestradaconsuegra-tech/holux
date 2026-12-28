import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { RealtimeClient } from "@supabase/realtime-js";
import { ProfitTeaser, ProfitView } from "./ganancias.jsx";

// ═══════════════════════════════════════════════════════════════════════════════
// HOLU ADMIN — ADMIN + CAMARERO
// Producción: admin -> n8n -> Supabase
// ═══════════════════════════════════════════════════════════════════════════════

const getEnv = (key, fallback = "") => {
  try {
    if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env[key] != null) return String(import.meta.env[key]);
  } catch {}
  try {
    if (typeof process !== "undefined" && process.env && process.env[key] != null) return String(process.env[key]);
  } catch {}
  try {
    if (typeof window !== "undefined" && window.__ENV__ && window.__ENV__[key] != null) return String(window.__ENV__[key]);
  } catch {}
  return fallback;
};

const N8N_WEBHOOK_BASE = getEnv("VITE_N8N_WEBHOOK_BASE", getEnv("N8N_WEBHOOK_BASE", "https://n8n-n8n.fa2cjf.easypanel.host"));
const buildWebhookUrl = (path) => {
  const base = String(N8N_WEBHOOK_BASE || "").replace(/\/+$/, "");
  const clean = String(path || "").replace(/^\/+/, "");
  return base ? `${base}/webhook/${clean}` : `/webhook/${clean}`;
};

// Electronic receipt (boleta) calls. Always resolves with an object carrying a
// `resultado`, never throws: a network blip or a non-JSON reply must read as a
// plain message, and must never look like the payment itself failed.
const DTE_TIMEOUT_MS = 25000;
const dteCall = async (token, action, extra = {}) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DTE_TIMEOUT_MS);
  try {
    const res = await fetch(buildWebhookUrl("holu-dte"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ access_token: await freshToken(token), action, ...extra }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => null);
    if (!data || typeof data.resultado !== "string") {
      return { resultado: "error", error: res.ok ? "Respuesta inesperada del servidor de boletas" : `El servidor de boletas respondió ${res.status}` };
    }
    return data;
  } catch (e) {
    return { resultado: "error", error: e && e.name === "AbortError" ? "El servidor de boletas tardó demasiado en responder" : "No se pudo conectar con el servidor de boletas" };
  } finally { clearTimeout(timer); }
};

// `win` is a tab opened synchronously inside the click handler: browsers block
// window.open once an await has passed, so the tab is claimed first and pointed
// at the PDF when it arrives.
const openPdfBase64 = (b64, win = null) => {
  const bin = atob(String(b64 || ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  if (win && !win.closed) win.location.href = url;
  else window.open(url, "_blank");
};

// Returns null on success or a readable error.
const viewBoletaPdf = async (token, ticketId) => {
  const win = window.open("", "_blank");
  const r = await dteCall(token, "pdf", { ticket_id: ticketId });
  if (r.resultado === "ok" && r.pdf) {
    try { openPdfBase64(r.pdf, win); return null; } catch { /* fall through */ }
  }
  if (win && !win.closed) win.close();
  return r.error || "No se pudo abrir el PDF de la boleta";
};

const SUPABASE_URL = getEnv("VITE_SUPABASE_URL", "https://nlwrkumlrudfgsdnhfhw.supabase.co");
const SUPABASE_ANON_KEY = getEnv("VITE_SUPABASE_ANON_KEY", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5sd3JrdW1scnVkZmdzZG5oZmh3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg1ODc1NTgsImV4cCI6MjA5NDE2MzU1OH0.Bi0v-temjfU-BDFVuyJTyc_19ZRx-T_we3MfeEkcsfg");
const MESA_URL = getEnv("VITE_MESA_URL", "https://mesa.holu.pro").replace(/\/+$/, "");
const GOOGLE_MAPS_API_KEY = getEnv("VITE_GOOGLE_MAPS_API_KEY", "");
const WHATSAPP_NUMBER = getEnv("VITE_WHATSAPP_NUMBER", "56912345678");
const LANDING_URL = getEnv("VITE_LANDING_URL", "https://holu.pro");

// ── Tenant ────────────────────────────────────────────────────────────────────
// Each restaurant gets its own admin deployment with VITE_RESTAURANT_ID set.
// After an admin signs in, the restaurant_id in their JWT overrides this and is
// the authoritative value (RLS enforces it server-side either way).
const DEFAULT_RESTAURANT_ID = getEnv("VITE_RESTAURANT_ID", "holu");
let CURRENT_RESTAURANT_ID = DEFAULT_RESTAURANT_ID;
try {
  const stored = sessionStorage.getItem("holu:restaurant");
  if (stored) CURRENT_RESTAURANT_ID = stored;
} catch {}
const getRestaurantId = () => CURRENT_RESTAURANT_ID;
const setRestaurantId = (id) => {
  if (!id) return;
  CURRENT_RESTAURANT_ID = id;
  try { sessionStorage.setItem("holu:restaurant", id); } catch {}
};

const supaRpc = (fn, args, token = null) =>
  supaFetch(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args || {}) }, token);

// Employee PIN login. The staff-login edge function checks the PIN with the
// service role and hands back a real Supabase session, so employees stop
// operating on the anon key and the per-restaurant RLS policies apply to them.
// Until that function is deployed we fall back to the staff_login RPC, which
// still keeps pin_hash inside the database but leaves the caller anonymous.
const staffPinLogin = async (restaurantId, pin) => {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/staff-login`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ restaurant_id: restaurantId, pin }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.staff?.id) return { staff: data.staff, session: data.session || null };
      return null;
    }
    if (res.status === 401) return null;
    if (res.status === 429) throw new Error("too_many_attempts");
    // 404/5xx: la función falló; PinGate avisa que hay que reintentar.
    console.warn("[holu auth] staff-login unavailable:", res.status);
  } catch (e) {
    if (e.message === "too_many_attempts") throw e;
    console.warn("[holu auth] staff-login error:", e.message);
  }

  // Sin respaldo a propósito: staff_login directo no tenía límite de intentos (se podía adivinar un PIN).
  throw new Error("staff_login_unavailable");
};

// ── Sesión ────────────────────────────────────────────────────────────────────
// El token de acceso de Supabase dura 1 hora. El panel guardaba el refresh_token pero
// nunca lo usaba: pasada la hora, todo lo que se escribía respondía 401 (abrir caja, crear
// mesas, cobrar...) y fallaba en silencio hasta recargar la página. Ahora el token se
// renueva antes de vencer, y si una petición recibe 401 se renueva una vez y se reintenta.
const jwtExpMs = (token) => {
  try { const p = JSON.parse(atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return p.exp ? p.exp * 1000 : 0; }
  catch { return 0; }
};
let LIVE_SESSION = null;                 // espejo de localStorage "holu:session"
let REFRESHING = null;                   // renovación en curso (una sola a la vez)
const TOKEN_REPLACED = new Map();        // token viejo -> token nuevo
const SESSION_HOOKS = { onRefreshed: null, onLost: null };
const latestToken = (t) => { let x = t; for (let i = 0; i < 6 && TOKEN_REPLACED.has(x); i++) x = TOKEN_REPLACED.get(x); return x; };
const setLiveSession = (sess) => { LIVE_SESSION = sess && sess.access_token ? sess : null; };
const readStoredSession = () => { try { return JSON.parse(localStorage.getItem("holu:session") || "null"); } catch { return null; } };
// Otra pestaña del mismo navegador pudo renovar ya: se adopta su sesión en vez de renovar de nuevo
// (el refresh_token rota y el viejo deja de servir).
const adoptStoredSession = () => {
  const stored = readStoredSession();
  if (!stored?.access_token || !LIVE_SESSION || stored.access_token === LIVE_SESSION.access_token) return null;
  if (jwtExpMs(stored.access_token) - Date.now() < 30_000) return null;
  TOKEN_REPLACED.set(LIVE_SESSION.access_token, stored.access_token);
  LIVE_SESSION = stored;
  SESSION_HOOKS.onRefreshed?.(stored);
  return stored.access_token;
};
const refreshSession = (staleToken) => {
  const newer = staleToken ? latestToken(staleToken) : null;
  if (staleToken && newer && newer !== staleToken) return Promise.resolve(newer);
  if (REFRESHING) return REFRESHING;
  const adopted = adoptStoredSession();
  if (adopted) return Promise.resolve(adopted);
  const cur = LIVE_SESSION;
  if (!cur?.refresh_token) return Promise.resolve(null);
  REFRESHING = (async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: cur.refresh_token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) {
        // Si la rotó otra pestaña, su sesión sirve; si no, la sesión se perdió de verdad.
        const again = adoptStoredSession();
        if (again) return again;
        if (res.status >= 400 && res.status < 500) SESSION_HOOKS.onLost?.();
        return null;
      }
      const next = {
        ...cur,
        access_token: data.access_token,
        refresh_token: data.refresh_token || cur.refresh_token,
        expires_at: jwtExpMs(data.access_token) || Date.now() + (data.expires_in || 3600) * 1000,
      };
      TOKEN_REPLACED.set(cur.access_token, next.access_token);
      LIVE_SESSION = next;
      try { localStorage.setItem("holu:session", JSON.stringify(next)); } catch {}
      SESSION_HOOKS.onRefreshed?.(next);
      return next.access_token;
    } catch { return null; }
    finally { REFRESHING = null; }
  })();
  return REFRESHING;
};
// El token que hay que usar ahora: el más nuevo y, si vence en menos de un minuto, renovado.
const freshToken = async (token) => {
  const t = token ? latestToken(token) : token;
  const exp = t ? jwtExpMs(t) : 0;
  if (t && exp && exp - Date.now() < 60_000) { const f = await refreshSession(t); if (f) return f; }
  return t;
};

const supaFetch = async (path, opts = {}, authToken = null) => {
  const send = (tok) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${tok}`,
      "Content-Type": "application/json",
      Prefer: opts.prefer || "return=representation",
    },
  });
  let tok = authToken ? await freshToken(authToken) : SUPABASE_ANON_KEY;
  let r = await send(tok);
  if (r.status === 401 && authToken) {
    const fresh = await refreshSession(tok);
    if (fresh && fresh !== tok) r = await send(fresh);
  }
  // Errors raised on purpose inside a database function ("La caja está
  // cerrada...") come back as JSON with a readable `message`; show that to
  // the cashier instead of a truncated blob.
  if (!r.ok) {
    const t = await r.text();
    let msg = "";
    try { msg = JSON.parse(t)?.message || ""; } catch {}
    throw new Error(msg || `Supabase ${r.status}: ${t.slice(0, 120)}`);
  }
  const ct = r.headers.get("content-type") || "";
  if (r.status === 204 || !ct.includes("json")) return null;
  return r.json();
};

// Live updates over a websocket instead of asking every few seconds. Polling
// stays as the fallback: a phone that sleeps, a tablet that loses wifi, or a
// dropped socket must not leave a kitchen looking at a frozen screen — it just
// backs off to a slow tick once the socket is confirmed healthy.
//
// Realtime evaluates each subscriber's RLS policy per row, and every table here
// is scoped by get_user_restaurant_id(), so a restaurant only receives its own.
const subscribeToService = (token, restaurantId, onChange, onStatus) => {
  if (!token || !restaurantId) return () => {};
  let client;
  try {
    client = new RealtimeClient(`${SUPABASE_URL.replace(/^http/, "ws")}/realtime/v1`, {
      params: { apikey: SUPABASE_ANON_KEY, eventsPerSecond: 20 },
    });
    // The socket authenticates as the signed-in user, which is what makes the
    // per-row policy check resolve to this restaurant.
    client.setAuth(token);
    client.connect();

    const channel = client.channel(`service:${restaurantId}`);
    ["orders", "order_items", "calls", "tables"].forEach((table) => {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
        onChange(table, payload);
      });
    });

    channel.subscribe((status) => onStatus?.(status));

    return () => {
      try { channel.unsubscribe(); } catch {}
      try { client.disconnect(); } catch {}
    };
  } catch (e) {
    console.warn("[holu realtime] no disponible, se mantiene el sondeo:", e.message);
    try { client?.disconnect(); } catch {}
    return () => {};
  }
};

const supaGet = (path, token = null) => supaFetch(path, {}, token);
const supaPatch = (path, body, token = null) =>
  supaFetch(path, { method: "PATCH", body: JSON.stringify(body) }, token);
const supaPost = (path, body, token = null) =>
  supaFetch(path, { method: "POST", body: JSON.stringify(body) }, token);
const DISH_PLACEHOLDER = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#2a211a"/><g fill="none" stroke="#8a7a68" stroke-width="6" stroke-linecap="round"><circle cx="100" cy="100" r="38"/><path d="M52 62v38M44 62v22a8 8 0 0 0 16 0V62M148 62v76M148 62c-14 6-14 36 0 42"/></g></svg>');
const ALERGENOS = ["Gluten", "Lácteos", "Huevo", "Pescado", "Mariscos", "Frutos secos", "Maní", "Soya", "Sésamo", "Sulfitos"];
const supaDelete = (path, token = null) =>
  supaFetch(path, { method: "DELETE" }, token);

// Una foto de celular pesa 4-8 MB y el bucket acepta 5 MB: se reduce en el navegador
// (lado mayor 1280 px, JPEG) antes de subirla. Si algo falla se sube la original.
const shrinkImage = async (file, max = 1280, quality = 0.82) => {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
    if (blob && blob.size < file.size) return blob;
  } catch {}
  return file;
};

// Cada restaurante sube solo a su carpeta (`<restaurant_id>/archivo`): las políticas
// de storage lo exigen para que nadie pueda tocar las fotos de otro restaurante.
const supaUploadImage = async (file, token, bucket = "menu-images") => {
  const folder = getRestaurantId();
  if (!folder) throw new Error("No se pudo identificar tu restaurante. Cierra sesión y vuelve a entrar.");
  const body = await shrinkImage(file);
  const accessToken = await freshToken(token);
  const type = body.type || file.type || "image/jpeg";
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const name = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${name}`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}`, "Content-Type": type },
    body,
  });
  if (!res.ok) {
    let detail = "";
    try { const j = await res.json(); detail = j.message || j.error || ""; } catch {}
    if (res.status === 413) throw new Error("La foto es muy pesada (máximo 5 MB).");
    throw new Error(`No se pudo subir (${res.status}) ${String(detail).slice(0, 100)}`.trim());
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${name}`;
};


const supaSignIn = async (email, password) => {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.message || "Credenciales incorrectas");
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    // app_metadata is written only by the server; user_metadata is editable by the user.
    restaurant_id: data.user?.app_metadata?.restaurant_id || null,
    email: data.user?.email,
    expires_at: Date.now() + (data.expires_in || 3600) * 1000,
  };
};

// ── Contraseñas ──────────────────────────────────────────────────────────────
// Estas reglas solo se aplican al CREAR o CAMBIAR una clave (no al entrar: hay cuentas con
// claves anteriores). Son ayuda de pantalla: el piso real lo pone Supabase Auth.
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72; // bcrypt ignora lo que pase de 72 bytes
const COMMON_PASSWORDS = new Set([
  "12345678", "123456789", "1234567890", "87654321", "11111111", "00000000", "12341234", "1q2w3e4r", "1q2w3e4r5t",
  "qwertyui", "qwerty123", "qwertyuiop", "asdfghjk", "asdf1234", "zxcvbnm1", "abcd1234", "abc12345", "abcdefgh",
  "password", "password1", "password12", "password123", "passw0rd", "contrasena", "contrasena1", "contrasena123",
  "contraseña", "contraseña1", "contraseña123", "admin123", "admin1234", "administrador", "bienvenido", "bienvenido1",
  "iloveyou1", "holu1234", "holu12345", "holu2026", "restaurante", "restaurante1", "restaurant1", "mirestaurante",
  "chile1234", "santiago1", "colocolo1", "123123123", "987654321", "123456abc", "a1234567", "a12345678",
]);
const COMMON_WORDS = ["password", "contrasena", "contraseña", "admin", "administrador", "qwerty", "restaurante", "holu", "chile", "santiago", "bienvenido", "usuario", "clave"];

const isSequential = (s) => {
  if (s.length < 4) return false;
  let up = true, down = true;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    if (d !== 1) up = false;
    if (d !== -1) down = false;
  }
  return up || down;
};

// Lista de lo que falta; vacía = clave aceptable.
const passwordIssues = (pw, email = "") => {
  const out = [];
  const lower = pw.toLowerCase();
  if (pw.length < PASSWORD_MIN) out.push(`Mínimo ${PASSWORD_MIN} caracteres`);
  if (pw.length > PASSWORD_MAX) out.push(`Máximo ${PASSWORD_MAX} caracteres`);
  if (!/[a-zA-ZñÑáéíóúÁÉÍÓÚ]/.test(pw) || !/\d/.test(pw)) out.push("Combina letras y números");
  if (pw.length >= PASSWORD_MIN) {
    const words = lower.replace(/[^a-zñáéíóú]+/g, "");
    const local = String(email).split("@")[0].toLowerCase();
    if (COMMON_PASSWORDS.has(lower) || COMMON_WORDS.includes(words)) out.push("Es una clave muy común");
    else if (new Set(lower).size < 4 || /^(.)\1+$/.test(lower) || isSequential(lower) || /^(.{1,3})\1{2,}$/.test(lower)) out.push("Evita repeticiones o secuencias (1111, abcd, 1234)");
    else if (local.length >= 4 && lower.includes(local)) out.push("No uses tu correo dentro de la clave");
  }
  return out;
};

// 0 a 4 para la barrita. Solo cuenta si ya cumple las reglas.
const passwordStrength = (pw, email = "") => {
  if (!pw || passwordIssues(pw, email).length) return pw ? 1 : 0;
  let s = 2;
  if (pw.length >= 11) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw) && (/[^a-zA-Z0-9]/.test(pw) || pw.length >= 14)) s++;
  return Math.min(4, s);
};

const authHeaders = (token) => ({ apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) });

// "Olvidé mi contraseña": Supabase manda un correo con un enlace de un solo uso que vuelve a este
// panel con el token en el hash (#access_token=…&type=recovery). Nunca revela si el correo existe.
const supaRecover = async (email) => {
  const redirect = encodeURIComponent(`${window.location.origin}/`);
  const res = await fetch(`${SUPABASE_URL}/auth/v1/recover?redirect_to=${redirect}`, {
    method: "POST", headers: authHeaders(), body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
  if (res.status === 429) throw new Error("Pediste varios enlaces seguidos. Espera un minuto e inténtalo de nuevo.");
  if (res.status >= 500) throw new Error("No pudimos enviar el correo ahora. Inténtalo en unos minutos.");
};

const supaUpdatePassword = async (token, password) => {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { method: "PUT", headers: authHeaders(token), body: JSON.stringify({ password }) });
  if (res.ok) return;
  const data = await res.json().catch(() => ({}));
  const code = data.error_code || data.code || "";
  if (code === "same_password") throw new Error("Elige una contraseña distinta a la actual.");
  if (code === "weak_password") throw new Error("Esa contraseña es muy débil. Usa una más larga y menos común.");
  if (res.status === 401 || code === "session_not_found" || code === "bad_jwt") throw new Error("El enlace venció o ya se usó. Pide uno nuevo.");
  throw new Error(data.msg || data.message || "No se pudo cambiar la contraseña.");
};

// Se lee UNA vez al cargar la página y se limpia el hash, para que el token no quede en la barra
// de direcciones ni en el historial.
const readRecoveryHash = () => {
  try {
    if (typeof window === "undefined" || !window.location.hash.includes("type=recovery") && !window.location.hash.includes("error_code=")) return null;
    const p = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (p.get("type") === "recovery" && p.get("access_token")) return { token: p.get("access_token") };
    if (p.get("error")) return { error: true };
  } catch {}
  return null;
};
const INITIAL_RECOVERY = readRecoveryHash();
// Aviso que sobrevive a una recarga ("contraseña actualizada") o enlace de correo vencido. Se lee una
// sola vez, a nivel de módulo: dentro del componente, React en desarrollo corre el inicializador dos veces.
const readFlash = () => {
  try { const f = sessionStorage.getItem("holu:flash"); if (f) { sessionStorage.removeItem("holu:flash"); return f; } } catch {}
  return "";
};
const INITIAL_NOTICE = readFlash() || (INITIAL_RECOVERY?.error ? "El enlace venció o ya se usó. Entra a «Administrador» y pide uno nuevo con «¿Olvidaste tu contraseña?»." : "");

const STATUS_UI = { received: "Recibido", prep: "Preparando", preparing: "Preparando", plating: "Listo para servir", ready: "Listo para servir", served: "Servido", pending: "Pendiente" };
const STATUS_DB = { "Recibido": "received", "Preparando": "prep", "Listo para servir": "plating", "Servido": "served" };

const timeAgo = (iso) => {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  return diff < 1 ? "Ahora" : diff === 1 ? "1 min" : `${diff} min`;
};

const dbOrderToUI = (o) => ({
  id: o.id,
  table: o.table_id,
  waiterId: o.waiter_id || null,
  status: STATUS_UI[o.status] || o.status || "Recibido",
  priority: o.priority || "Normal",
  eta: o.eta_minutes || o.eta || 0,
  channel: o.channel || "QR Mesa",
  items: (o.order_items || []).map((i) => ({
    dish: i.dish_name,
    qty: i.qty,
    status: STATUS_UI[i.status] || i.status || "Recibido",
    price: i.unit_price,
  })),
  notes: o.notes || "",
});

const dbCallToUI = (c) => ({
  id: c.id,
  source: c.call_type === "Confirmar plato" ? "cocina" : "mesa",
  table: c.table_id,
  waiterId: c.waiter_id || null,
  type: c.call_type || "Llamado",
  priority: c.priority || "Normal",
  status: c.status || "Pendiente",
  age: c.created_at ? timeAgo(c.created_at) : "Ahora",
  text: c.message || "",
});

const dbTableToUI = (t) => ({
  id: t.id,
  zone: t.zone || "",
  status: t.status || "Libre",
  guests: t.guests || 0,
  waiterId: t.waiter_id || null,
  bill: t.bill_total || 0,
  tipAccepted: t.tip_accepted || false,
  tipAmount: t.tip_amount || 0,
  qrToken: t.qr_token || "",
  tableNumber: t.table_number,
  label: t.label || `Mesa ${t.table_number}`,
  lastMessage: "",
});

const dbMenuItemToUI = (m) => ({
  id: m.id,
  dish: m.name,
  category: m.category,
  description: m.subtitle || "",
  detail: m.description || "",
  price: m.price,
  avgPrep: m.avg_prep_minutes || 15,
  stock: m.stock_status || "OK",
  available: m.available !== false,
  visibleClient: m.visible_client !== false,
  tags: (m.tags || []).join(","),
  imageUrl: m.image_url || "",
  allergens: m.allergens || [],
  sortOrder: m.sort_order || 0,
});

const money = (n) => {
  const v = Number(n || 0);
  return `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("es-CL")}`;
};

// Legal identity printed on customer receipts and cash-closing reports. It
// starts blank and is filled from the restaurants row: these fields used to
// carry a demo RUT and address, which any real restaurant would then have
// printed on its boletas, and would have saved over its own data the first
// time it opened Configuración.
const RESTAURANT = {
  name: "",
  legalName: "",
  rut: "",
  address: "",
  phone: "",
  website: "",
  location: "",
  service: "",
  googleReviewUrl: "",
};

let LIVE_RESTAURANT = { ...RESTAURANT };
const setLiveRestaurant = (r) => { LIVE_RESTAURANT = { ...RESTAURANT, ...(r || {}) }; };
const getRestaurantInfo = () => LIVE_RESTAURANT;

const RECEIPT_CONFIG = {
  title: "PRE-CUENTA",
  footer: "Gracias por visitar HOLU · Vuelve pronto",
  taxLabel: "IVA incluido",
  showWaiter: true,
  showQr: true,
  printer: "Epson TM-T20III · 80mm",
  printerIp: "192.168.1.44",
  paperWidth: "80mm",
  printMode: "Ticket térmico nítido",
};

// Empty till. The real shift, if one is open, is loaded from cash_sessions.
const CASH_SESSION_INITIAL = {
  id: null,
  status: "cerrada",
  openedAt: "—",
  closedAt: null,
  openedBy: null,
  currentUser: null,
  activeTurn: "Noche",
  openingCash: 0,
  cash: 0,
  card: 0,
  transfer: 0,
  tips: 0,
  expenses: 0,
  expected: 0,
  counted: 0,
  difference: 0,
  history: [],
};

const KITCHEN_COLUMNS = {
  received: "Recibido",
  preparing: "Preparando",
  ready: "Listo para servir",
  delivered: "Servido",
};

const RECEIPT_ITEMS = [
  { name: "Tagliatelle al Ragù", qty: 1, price: 21500 },
  { name: "Spritz Aperol", qty: 2, price: 9800 },
  { name: "Tiramisù Classico", qty: 1, price: 9500 },
];

const QR_TOKENS = [
  { table: 1, token: "T1K90", zone: "Terraza", active: true, scans: 12, lastScan: "19:15" },
  { table: 2, token: "B2M18", zone: "Salón", active: true, scans: 31, lastScan: "20:28" },
  { table: 7, token: "A7K92", zone: "Salón", active: true, scans: 44, lastScan: "20:43" },
  { table: 9, token: "VIP09", zone: "VIP", active: true, scans: 18, lastScan: "20:35" },
];

const LOCAL_WEBHOOKS = {
  orderCreate: buildWebhookUrl("order-create"),
  camareroCall: buildWebhookUrl("camarero-call"),
  kitchenCall: buildWebhookUrl("kitchen-call"),
  billRequest: buildWebhookUrl("bill-request"),
  receiptPrint: buildWebhookUrl("receipt-print"),
  feedback: buildWebhookUrl("feedback"),
  cashClose: buildWebhookUrl("cash-close"),
};

const PERMISSIONS = [
  { module: "Mesas", admin: true, camarero: true, cocina: false, caja: true },
  { module: "Pedidos", admin: true, camarero: true, cocina: true, caja: false },
  { module: "Ventas", admin: true, camarero: false, cocina: false, caja: true },
  { module: "Carta", admin: true, camarero: false, cocina: false, caja: false },
  { module: "Inventario", admin: true, camarero: false, cocina: true, caja: false },
  { module: "Caja", admin: true, camarero: false, cocina: false, caja: true },
  { module: "Usuarios", admin: true, camarero: false, cocina: false, caja: false },
];

const icons = {
  dashboard: <svg viewBox="0 0 24 24"><path d="M4 13h7V4H4Zm9 7h7V4h-7ZM4 20h7v-5H4Z" /></svg>,
  table: <svg viewBox="0 0 24 24"><path d="M4 10h16M6 10v10M18 10v10M8 4h8l2 6H6Z" /></svg>,
  order: <svg viewBox="0 0 24 24"><path d="M7 4h10l1 18-6-3-6 3Z" /></svg>,
  bell: <svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 21h4" /></svg>,
  kitchen: <svg viewBox="0 0 24 24"><path d="M6 14h12v7H6zM7 14c-2-1-3-3-2-5 1-2 3-2 4-1 1-3 6-3 7 0 2-1 4 0 5 2 1 3-2 5-4 4" /></svg>,
  chat: <svg viewBox="0 0 24 24"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" /></svg>,
  profit: <svg viewBox="0 0 24 24"><path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>,
  sales: <svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h18M8 16V9M13 16V4M18 16v-6" /></svg>,
  users: <svg viewBox="0 0 24 24"><path d="M16 21a6 6 0 0 0-12 0M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21a6 6 0 0 0-5-5.9M17 3.3a4 4 0 0 1 0 7.4" /></svg>,
  menu: <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16" /></svg>,
  star: <svg viewBox="0 0 24 24"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1Z" /></svg>,
  settings: <svg viewBox="0 0 24 24"><path d="M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5Z" /><path d="M19.4 15a1.8 1.8 0 0 0 .4 2l.1.1-2 3.5-.2-.1a1.8 1.8 0 0 0-2.1.2 1.8 1.8 0 0 0-.6 1.9H9a1.8 1.8 0 0 0-.6-1.9 1.8 1.8 0 0 0-2.1-.2l-.2.1-2-3.5.1-.1a1.8 1.8 0 0 0 .4-2A1.8 1.8 0 0 0 3 13.5v-4A1.8 1.8 0 0 0 4.6 8a1.8 1.8 0 0 0-.4-2l-.1-.1 2-3.5.2.1a1.8 1.8 0 0 0 2.1-.2A1.8 1.8 0 0 0 9 .4h6a1.8 1.8 0 0 0 .6 1.9 1.8 1.8 0 0 0 2.1.2l.2-.1 2 3.5-.1.1a1.8 1.8 0 0 0-.4 2A1.8 1.8 0 0 0 21 9.5v4a1.8 1.8 0 0 0-1.6 1.5Z" /></svg>,
};

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800&family=Manrope:wght@400;500;600;700;800&display=swap');
:root{--bg:#070604;--panel:#14110e;--panel2:#1f1a15;--card:#18130f;--line:rgba(var(--surface-rgb),.09);--text:#fff7ed;--muted:#bcae9f;--dim:#948577;--gold:#d9a441;--gold2:#f7d37b;--red:#ef4444;--red2:#fca5a5;--green:#34d399;--blue:#60a5fa;--purple:#a78bfa;--shadow:0 24px 80px rgba(0,0,0,.45);--sidebar-bg:rgba(10,8,6,.86);--surface-solid:#100d0a;--kitchen-ticket-bg:#18130f;--mobile-top-bg:rgba(7,6,4,.9);--body-glow-1:rgba(217,164,65,.22);--body-glow-2:rgba(96,165,250,.12);--surface-rgb:255,255,255}
:root[data-theme="light"]{--bg:#ffffff;--panel:#f6f1e8;--panel2:#efe6d6;--card:#fbf8f3;--line:rgba(28,20,12,.10);--text:#201708;--muted:#5c4f3f;--dim:#7d6e5c;--gold:#c98f2c;--gold2:#8a5a12;--red:#dc2626;--red2:#b91c1c;--green:#0a8f5b;--blue:#2563eb;--purple:#7c3aed;--shadow:0 20px 60px rgba(28,20,12,.10);--sidebar-bg:rgba(255,255,255,.88);--surface-solid:#ffffff;--kitchen-ticket-bg:#fbf8f3;--mobile-top-bg:rgba(255,255,255,.92);--body-glow-1:rgba(201,143,44,.10);--body-glow-2:rgba(37,99,235,.06);--surface-rgb:20,15,10}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 10% 0,var(--body-glow-1),transparent 28%),radial-gradient(circle at 110% 20%,var(--body-glow-2),transparent 34%),var(--bg);color:var(--text);font-family:Manrope,system-ui,sans-serif}.app{min-height:100dvh;display:grid;grid-template-columns:286px 1fr;background:linear-gradient(180deg,rgba(var(--surface-rgb),.02),transparent)}svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.sidebar{position:sticky;top:0;height:100dvh;padding:18px;border-right:1px solid var(--line);background:var(--sidebar-bg);backdrop-filter:blur(22px);display:flex;flex-direction:column}.brand{font-family:'Playfair Display',serif;letter-spacing:.14em;color:var(--gold2);font-size:31px;line-height:.9}.brand small{display:block;font-family:Manrope;font-size:10px;letter-spacing:.2em;color:var(--muted);margin-top:8px}.role-card{margin:18px 0;padding:14px;border-radius:20px;background:linear-gradient(145deg,rgba(var(--surface-rgb),.075),rgba(var(--surface-rgb),.025));border:1px solid var(--line)}.role-switch{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}.role-switch button,.nav button,.chip,.btn{border:0;cursor:pointer}.role-switch button{border-radius:14px;padding:11px 8px;background:rgba(var(--surface-rgb),.06);color:var(--muted);font-weight:900}.role-switch .on,.tab .on{background:linear-gradient(135deg,var(--gold),var(--gold2));color:#171006}.nav{display:grid;gap:7px;margin-top:8px}.nav button{display:flex;align-items:center;gap:11px;text-align:left;border-radius:16px;padding:13px 12px;background:transparent;color:var(--muted);font-weight:800}.nav button.on{background:rgba(247,211,123,.12);color:var(--gold2)}.nav button.locked{opacity:.35;cursor:not-allowed}.side-footer{margin-top:auto;color:var(--dim);font-size:12px;line-height:1.5}.main{padding:22px;min-width:0}.topbar{display:flex;justify-content:space-between;gap:14px;align-items:flex-start;margin-bottom:18px}.title h1{font-family:'Playfair Display',serif;font-size:42px;line-height:.96;margin:0;letter-spacing:-.05em}.title p{margin:8px 0 0;color:var(--muted)}.operator{display:flex;gap:10px;align-items:center;padding:11px 13px;border-radius:18px;border:1px solid var(--line);background:rgba(var(--surface-rgb),.045)}.avatar{width:42px;height:42px;border-radius:16px;display:grid;place-items:center;background:linear-gradient(135deg,var(--gold),var(--gold2));color:#171006;font-weight:900;object-fit:cover}.avatar.img{background:#111;border:1px solid var(--line)}.staff-photo{width:76px;height:76px;border-radius:22px;object-fit:cover;border:1px solid var(--line);box-shadow:0 12px 28px rgba(0,0,0,.28)}.select{background:rgba(var(--surface-rgb),.06);border:1px solid var(--line);color:var(--text);border-radius:14px;padding:10px;outline:none}.input,.textarea{width:100%;background:rgba(var(--surface-rgb),.06);border:1px solid var(--line);color:var(--text);border-radius:14px;padding:12px;outline:none;font:inherit}.textarea{min-height:82px;resize:vertical}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.field label{display:block;color:var(--muted);font-size:12px;font-weight:800;margin-bottom:6px}.modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.62);display:grid;place-items:center;z-index:80;padding:18px}.modal{width:min(760px,100%);max-height:90dvh;overflow:auto;border-radius:26px;background:var(--surface-solid);border:1px solid var(--line);box-shadow:var(--shadow);padding:18px}.preview-phone{border-radius:24px;border:1px solid var(--line);background:rgba(var(--surface-rgb),.035);padding:14px}.client-dish{border-radius:18px;background:rgba(var(--surface-rgb),.055);border:1px solid var(--line);padding:12px;margin-bottom:8px}.dish-thumb{width:74px;height:74px;border-radius:16px;object-fit:cover;background:rgba(var(--surface-rgb),.08);border:1px solid var(--line);flex-shrink:0}.dish-thumb.big{width:100%;height:180px;border-radius:20px;margin-bottom:12px}.image-upload{border:1px dashed rgba(247,211,123,.35);border-radius:18px;padding:14px;background:rgba(247,211,123,.05);display:grid;gap:10px}.image-actions{display:flex;gap:8px;flex-wrap:wrap}.client-dish h4{margin:0 0 4px}.client-dish p{margin:0;color:var(--muted);font-size:12px}.toggle{display:inline-flex;align-items:center;gap:8px;color:var(--muted);font-weight:800}.toggle input{accent-color:#d9a441}.grid{display:grid;gap:14px}.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.kpi,.panel,.table-card,.message-card{border-radius:22px;background:linear-gradient(145deg,rgba(var(--surface-rgb),.07),rgba(var(--surface-rgb),.025));border:1px solid var(--line);box-shadow:var(--shadow)}.kpi{padding:16px;min-height:112px}.kpi span{color:var(--muted);font-size:12px;font-weight:700}.kpi strong{display:block;font-size:30px;margin:8px 0 4px}.kpi small{color:var(--dim)}.two{display:grid;grid-template-columns:1.1fr .9fr;gap:14px}.three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.panel{padding:16px;min-width:0}.panel-head{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:12px}.panel h2{font-family:'Playfair Display',serif;font-size:27px;margin:0;letter-spacing:-.04em}.panel p{color:var(--muted)}.list{display:grid;gap:10px}.row{display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center;padding:13px;border-radius:17px;background:rgba(var(--surface-rgb),.045);border:1px solid rgba(var(--surface-rgb),.065)}.row-main b{display:block}.row-main small{display:block;color:var(--muted);margin-top:4px;line-height:1.35}.badge{display:inline-flex;align-items:center;justify-content:center;border-radius:999px;padding:7px 10px;font-size:11px;font-weight:900;background:rgba(247,211,123,.12);color:var(--gold2);white-space:nowrap}.badge.red{background:rgba(239,68,68,.12);color:var(--red2)}.badge.green{background:rgba(52,211,153,.12);color:var(--green)}.badge.blue{background:rgba(96,165,250,.12);color:#93c5fd}.badge.purple{background:rgba(167,139,250,.12);color:#c4b5fd}.btn{border-radius:14px;padding:11px 13px;font-weight:900}.btn.primary{background:linear-gradient(135deg,var(--gold),var(--gold2));color:#171006}.btn.ghost{background:rgba(var(--surface-rgb),.06);border:1px solid var(--line);color:var(--text)}.btn.danger{background:rgba(239,68,68,.16);color:var(--red2);border:1px solid rgba(239,68,68,.24)}.tab{display:flex;gap:8px;overflow:auto;margin-bottom:14px}.tab button{white-space:nowrap;border:1px solid var(--line);background:rgba(var(--surface-rgb),.045);color:var(--muted);border-radius:999px;padding:10px 13px;font-weight:900}.table-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.table-card{padding:14px;min-height:158px}.table-card h3{margin:0;font-size:20px}.table-card .meta{display:flex;justify-content:space-between;align-items:center;margin-top:10px;color:var(--muted);font-size:12px}.table-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:13px}.progress{height:8px;border-radius:999px;background:rgba(var(--surface-rgb),.08);overflow:hidden;margin:9px 0}.progress span{display:block;height:100%;background:linear-gradient(90deg,var(--gold),var(--gold2));border-radius:999px}.dish-lines{display:grid;gap:7px;margin-top:10px}.dish-line{display:flex;justify-content:space-between;gap:10px;font-size:13px;color:var(--muted)}.chart{display:grid;gap:10px}.bar{display:grid;grid-template-columns:160px 1fr 90px;gap:10px;align-items:center}.bar-track{height:11px;border-radius:999px;background:rgba(var(--surface-rgb),.08);overflow:hidden}.bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,var(--gold),var(--gold2))}.message-card{padding:14px}.message-card.urgent{border-color:rgba(239,68,68,.35);background:linear-gradient(145deg,rgba(239,68,68,.10),rgba(var(--surface-rgb),.025))}.message-top{display:flex;justify-content:space-between;gap:10px}.message-card blockquote{margin:10px 0 0;color:#eadfd4;line-height:1.45;background:rgba(var(--surface-rgb),.05);border-radius:14px;padding:10px 12px}.timeline{display:grid;gap:12px}.timeline-item{display:grid;grid-template-columns:20px 1fr;gap:12px}.dot{width:12px;height:12px;border-radius:50%;background:var(--gold2);margin-top:5px;box-shadow:0 0 0 5px rgba(247,211,123,.1)}.audit{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#cbd5e1;font-size:12px;background:rgba(0,0,0,.22);border-radius:16px;padding:14px;overflow:auto}.receipt-wrap{display:grid;place-items:center}.receipt{width:320px;background:#fff;color:#111;border-radius:10px;padding:18px 18px 24px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;box-shadow:0 26px 70px rgba(0,0,0,.42)}.receipt h3{font-family:Manrope,system-ui,sans-serif;text-align:center;margin:0;font-size:22px;letter-spacing:.12em}.receipt .center{text-align:center}.receipt .muted2{color:#555;font-size:11px}.receipt .dash{border-top:1px dashed #111;margin:12px 0}.receipt-row{display:flex;justify-content:space-between;gap:8px;font-size:12px;margin:7px 0}.receipt-total{font-size:16px;font-weight:900}.print-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}.config-card{border-radius:20px;background:rgba(var(--surface-rgb),.045);border:1px solid var(--line);padding:14px}.config-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.print-preview-note{color:var(--muted);font-size:12px;line-height:1.45}.drawer-lite{position:fixed;right:22px;top:22px;width:min(440px,calc(100vw - 44px));max-height:calc(100dvh - 44px);overflow:auto;z-index:60;border-radius:26px;background:var(--surface-solid);border:1px solid var(--line);box-shadow:var(--shadow);padding:18px}.drawer-lite h2{font-family:'Playfair Display',serif;font-size:30px;margin:0}.tip-box{border-radius:18px;background:rgba(247,211,123,.08);border:1px solid rgba(247,211,123,.18);padding:14px}.tip-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.printer-card{border:1px solid rgba(96,165,250,.24);background:rgba(96,165,250,.08);border-radius:20px;padding:14px;margin-top:12px}.period-switch{display:flex;gap:8px;flex-wrap:wrap}.period-switch button{border:1px solid var(--line);background:rgba(var(--surface-rgb),.045);color:var(--muted);border-radius:999px;padding:10px 13px;font-weight:900}.period-switch button.on{background:linear-gradient(135deg,var(--gold),var(--gold2));color:#171006}.sales-split{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.sales-mini{border-radius:18px;background:rgba(var(--surface-rgb),.045);border:1px solid var(--line);padding:14px}.sales-mini span{color:var(--muted);font-size:12px}.sales-mini strong{display:block;font-size:22px;margin-top:6px}.kitchen-board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.kitchen-col{border-radius:22px;background:rgba(var(--surface-rgb),.04);border:1px solid var(--line);padding:14px}.kitchen-ticket{border-radius:18px;background:var(--kitchen-ticket-bg);border:1px solid var(--line);padding:12px;margin-top:10px}.kitchen-ticket h4{margin:0 0 6px}.kitchen-ticket p{margin:0;color:var(--muted);font-size:12px}.cash-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}.cash-card{border-radius:20px;padding:16px;background:rgba(var(--surface-rgb),.045);border:1px solid var(--line)}.cash-card span{display:block;color:var(--muted);font-size:12px}.cash-card strong{display:block;font-size:24px;margin-top:8px}.shift-banner{border-radius:22px;padding:16px;background:linear-gradient(135deg,rgba(217,164,65,.14),rgba(var(--surface-rgb),.04));border:1px solid rgba(247,211,123,.22);display:grid;grid-template-columns:1fr auto;gap:12px;align-items:center}.shift-actions{display:flex;gap:8px;flex-wrap:wrap}.close-report{width:min(760px,100%);background:#fff;color:#111;border-radius:14px;padding:24px;font-family:Manrope,system-ui,sans-serif}.close-report h2{font-family:Manrope,system-ui,sans-serif;margin:0 0 6px;color:#111}.close-report .muted2{color:#555}.report-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 0}.report-box{border:1px solid #ddd;border-radius:10px;padding:12px}.report-box span{font-size:12px;color:#555}.report-box b{display:block;font-size:20px;margin-top:4px}.signature-line{border-top:1px solid #111;margin-top:34px;padding-top:8px;text-align:center}.whatsapp-card{border:1px solid rgba(52,211,153,.24);background:rgba(52,211,153,.08);border-radius:20px;padding:14px;margin-top:12px}.qr-card-admin{border-radius:20px;background:rgba(var(--surface-rgb),.045);border:1px solid var(--line);padding:14px}.permission-table{width:100%;border-collapse:collapse}.permission-table th,.permission-table td{border-bottom:1px solid var(--line);padding:12px;text-align:left}.permission-table th{color:var(--gold2);font-size:12px}.permission-ok{color:var(--green);font-weight:900}.permission-no{color:var(--red2);font-weight:900}.inventory-low{border-color:rgba(239,68,68,.32)!important;background:linear-gradient(145deg,rgba(239,68,68,.09),rgba(var(--surface-rgb),.025))!important}.integration-log{max-height:260px;overflow:auto;display:grid;gap:8px}.log-row{border-radius:14px;background:rgba(0,0,0,.22);border:1px solid var(--line);padding:10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#dbeafe}.log-row b{color:var(--gold2)}.status-dot{width:10px;height:10px;border-radius:50%;display:inline-block;margin-right:7px;background:var(--green);box-shadow:0 0 0 4px rgba(52,211,153,.12)}.status-dot.off{background:var(--red);box-shadow:0 0 0 4px rgba(239,68,68,.12)}.endpoint-grid{display:grid;grid-template-columns:1fr;gap:10px}.endpoint-row{display:grid;grid-template-columns:150px 1fr auto;gap:10px;align-items:center}.demo-banner{border:1px solid rgba(96,165,250,.22);background:rgba(96,165,250,.08);border-radius:20px;padding:14px}.demo-banner b{color:#bfdbfe}@media print{body{background:#fff}.app,.sidebar,.mobile-top,.topbar,.panel:not(.print-target){display:none!important}.print-target{display:block!important;box-shadow:none!important;border:0!important}.receipt{box-shadow:none;border-radius:0;width:80mm}.main{padding:0}.receipt-wrap{display:block}}.mobile-top{display:none}@media(max-width:1050px){.app{grid-template-columns:1fr}.sidebar{display:none}.mobile-top{display:flex;position:sticky;top:0;z-index:20;background:var(--mobile-top-bg);backdrop-filter:blur(18px);border-bottom:1px solid var(--line);padding:12px;gap:8px;overflow:auto}.mobile-top button{white-space:nowrap}.main{padding:14px}.kpis,.two,.three,.table-grid{grid-template-columns:1fr}.topbar{display:block}.operator{margin-top:12px}.title h1{font-size:34px}.row{grid-template-columns:1fr}.bar{grid-template-columns:1fr}.table-actions{grid-template-columns:1fr 1fr}}@media(max-width:1050px){.kitchen-board,.sales-split{grid-template-columns:repeat(2,1fr)}.cash-grid{grid-template-columns:repeat(3,1fr)}.form-grid,.config-grid{grid-template-columns:1fr}}@media(max-width:640px){.kitchen-board,.cash-grid,.sales-split,.form-grid,.config-grid{grid-template-columns:1fr}}
/* Tablet: two usable columns instead of collapsing everything to one. */
@media(min-width:641px) and (max-width:1050px){.kpis,.three,.table-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.two{grid-template-columns:1fr}.kitchen-board{grid-template-columns:repeat(2,minmax(0,1fr))}.cash-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.form-grid,.config-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.main{padding:18px}}
/* Touch targets and no horizontal overflow on phones. */
@media(max-width:640px){.btn{padding:13px 14px;min-height:44px}.input,.select{min-height:44px;font-size:16px}.mobile-top button{min-height:42px}.panel,.kpi,.table-card{border-radius:18px}.title h1{font-size:28px}.panel h2{font-size:22px}.receipt{width:100%}.modal{padding:14px;border-radius:20px}.drawer-lite{right:0;left:0;top:0;width:100%;max-height:100dvh;border-radius:0;padding:16px}}
.main,.panel,.grid{min-width:0}
.permission-table{display:block;overflow-x:auto}
.audit,.integration-log{overflow-x:auto}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--gold2);outline-offset:2px;border-radius:6px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
/* ── Tema "glass" (solo oscuro): foto de restaurante + paneles de vidrio ─────────────────────────
   Estilo guardado en autix-core/design/glass-ui (STYLE-GUIDE.md). El tema claro y la vista de
   cocina NO cambian. Todo es CSS: no toca lógica, permisos ni datos.
   Ojo: el vidrio de .main va en un pseudo-elemento porque un backdrop-filter en el propio .main
   lo convertiría en el ancla de los modales (position:fixed) y quedarían atrapados dentro. */
:root[data-theme="dark"] .app{
  --gd-rim:rgb(255 236 212 / 31%);--gd-edge-light:rgb(255 242 225 / 49%);--gd-edge-shade:rgb(11 6 5 / 30%);--gd-gloss:rgb(255 237 213 / 13%);
  --gd-frame:rgb(42 31 29 / 52%);--gd-rail:rgb(45 32 30 / 59%);--gd-card:rgb(47 36 34 / 53%);--gd-card-light:rgb(106 88 81 / 30%);
  --gd-raised:rgb(80 67 61 / 82%);--gd-inner:rgb(78 61 56 / 49%);--gd-surface:#3b302c;
  --gd-primary:#f3ddca;--gd-primary-ink:#231a16;--gd-pick:#f9eee0;--gd-pick-ink:#241b17;--gd-focus:#f9bf9b;--gd-shadow:10 4 3;
  --line:rgb(243 221 198 / 19%);--text:#fff6e9;--muted:#e5d5c7;--dim:#cdbfb1;
  --gold:#e8b14a;--gold2:#f1be58;--red:#ff9177;--red2:#ffb4a2;--green:#75dac0;--blue:#8db3ff;
  --surface-solid:#3b302c;--sidebar-bg:rgb(45 32 30 / 59%);--mobile-top-bg:rgb(45 32 30 / 78%);
  --shadow:0 6px 18px rgb(10 4 3 / 9%);
  position:relative;isolation:isolate;gap:22px;padding:24px;background:none;font-variant-numeric:tabular-nums;
}
:root[data-theme="dark"] .app::before{
  content:"";position:fixed;inset:0;z-index:-2;pointer-events:none;
  background:
    linear-gradient(116deg,rgb(73 48 37 / 35%),transparent 43%,rgb(162 101 63 / 24%) 76%,transparent 100%),
    linear-gradient(0deg,rgb(53 33 25 / 34%),transparent 58%),
    #40322b url(/fondo-restaurante.webp) center 60% / cover no-repeat;
}
/* Barra lateral: riel de vidrio flotante */
:root[data-theme="dark"] .sidebar{
  top:24px;height:calc(100dvh - 48px);padding:16px;overflow:auto;border:1px solid var(--gd-rim);border-radius:34px;
  background:linear-gradient(148deg,var(--gd-gloss),transparent 19% 77%,color-mix(in srgb,var(--gd-gloss) 48%,transparent)),var(--gd-frame);
  box-shadow:inset 1px 1px 1px var(--gd-edge-light),inset -1px -1px 1px var(--gd-edge-shade),inset 0 0 7px var(--gd-gloss),0 1px 3px rgb(var(--gd-shadow) / 17%),0 22px 72px rgb(var(--gd-shadow) / 22%);
  backdrop-filter:blur(12px) saturate(1.24);-webkit-backdrop-filter:blur(12px) saturate(1.24);
}
:root[data-theme="dark"] .role-card{border-radius:20px;border:1px solid var(--line);background:var(--gd-inner);box-shadow:inset 0 1px 0 var(--gd-gloss)}
:root[data-theme="dark"] .nav button{min-height:44px;padding:0 14px;border-radius:999px;color:var(--text);font-size:12.5px;font-weight:800}
:root[data-theme="dark"] .nav button:hover:not(.on):not(.locked){background:var(--gd-inner)}
:root[data-theme="dark"] .nav button.on{background:var(--gd-pick);color:var(--gd-pick-ink);box-shadow:inset 0 1px 0 #fff,0 2px 7px rgb(var(--gd-shadow) / 16%)}
:root[data-theme="dark"] .side-footer{color:var(--muted)}
/* Escenario principal: el vidrio vive en ::before (ver nota arriba) */
:root[data-theme="dark"] .main{position:relative;padding:clamp(20px,2.4vw,34px);min-height:calc(100dvh - 48px);border-radius:34px;color:var(--text)}
:root[data-theme="dark"] .main::before{
  content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;border:1px solid var(--gd-rim);border-radius:34px;
  background:linear-gradient(148deg,var(--gd-gloss),transparent 19% 77%,color-mix(in srgb,var(--gd-gloss) 48%,transparent)),var(--gd-frame);
  box-shadow:inset 1px 1px 1px var(--gd-edge-light),inset -1px -1px 1px var(--gd-edge-shade),inset 0 0 7px var(--gd-gloss),0 1px 3px rgb(var(--gd-shadow) / 17%),0 22px 72px rgb(var(--gd-shadow) / 22%);
  backdrop-filter:blur(12px) saturate(1.24);-webkit-backdrop-filter:blur(12px) saturate(1.24);
}
:root[data-theme="dark"] .title h1{font-family:Manrope,system-ui,sans-serif;font-size:clamp(29px,3.2vw,46px);font-weight:800;line-height:1.03;letter-spacing:-.062em}
:root[data-theme="dark"] .title p{font-size:13px;color:var(--muted)}
:root[data-theme="dark"] .operator{padding:6px 14px 6px 8px;border-radius:999px;border:1px solid var(--line);background:var(--gd-inner);box-shadow:inset 0 1px 0 var(--gd-gloss)}
/* Paneles, KPIs y tarjetas: vidrio interior (sin blur propio: es translúcido sobre el escenario) */
:root[data-theme="dark"] .kpi,:root[data-theme="dark"] .panel,:root[data-theme="dark"] .table-card,:root[data-theme="dark"] .message-card{
  border:1px solid var(--gd-rim);border-radius:20px;
  background:linear-gradient(144deg,var(--gd-card-light),transparent 66%),var(--gd-card);
  box-shadow:inset 0 1px 1px var(--gd-edge-light),inset 0 -1px 1px var(--gd-edge-shade),0 6px 18px rgb(var(--gd-shadow) / 9%);
}
:root[data-theme="dark"] .panel h2{font-family:Manrope,system-ui,sans-serif;font-size:15px;font-weight:800;letter-spacing:-.024em}
:root[data-theme="dark"] .kpi span{font-size:11px;font-weight:740;color:var(--muted)}
:root[data-theme="dark"] .kpi strong{font-size:clamp(24px,2.4vw,34px);font-weight:820;letter-spacing:-.052em;line-height:1.05}
:root[data-theme="dark"] .kpi small{font-size:10.5px;color:var(--muted)}
/* Botones, campos, insignias y modales */
/* Pantallas fuera del panel (login, bloqueo, verificación) también usan .btn: sin estos valores quedaban sin color */
:root[data-theme="dark"]{--gd-primary:#f3ddca;--gd-primary-ink:#231a16;--gd-raised:rgb(80 67 61 / 82%);--gd-rim:rgb(255 236 212 / 31%)}
:root[data-theme="dark"] .btn{border-radius:999px;min-height:40px;font-size:12px;font-weight:790}
:root[data-theme="dark"] .btn.primary{background:var(--gd-primary);color:var(--gd-primary-ink)}
:root[data-theme="dark"] .btn.primary:hover{filter:brightness(1.1)}
:root[data-theme="dark"] .btn.ghost{background:var(--gd-raised);border:1px solid var(--gd-rim);color:var(--text)}
:root[data-theme="dark"] .btn.danger{background:rgb(255 145 119 / 16%);color:var(--red2);border:1px solid rgb(255 145 119 / 30%)}
:root[data-theme="dark"] .input,:root[data-theme="dark"] .select,:root[data-theme="dark"] .textarea{background:var(--gd-inner);border:1px solid var(--line);border-radius:12px}
:root[data-theme="dark"] .badge{background:rgb(241 190 88 / 14%);color:var(--gold2)}
:root[data-theme="dark"] .modal-backdrop{background:rgb(30 21 17 / 43%);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px)}
:root[data-theme="dark"] .modal{background:var(--gd-surface);border:1px solid var(--gd-rim);border-radius:23px;box-shadow:0 20px 80px rgb(10 4 3 / 38%)}
:root[data-theme="dark"] .mobile-top{margin:12px 12px 0;border:1px solid var(--gd-rim);border-radius:999px;background:var(--mobile-top-bg);backdrop-filter:blur(15px) saturate(1.35);-webkit-backdrop-filter:blur(15px) saturate(1.35)}
/* Tablet y móvil: sin barra lateral (el admin ya la oculta en ≤1050px) */
@media(max-width:1050px){
  :root[data-theme="dark"] .app{grid-template-columns:1fr;gap:12px;padding:0 0 12px}
  :root[data-theme="dark"] .main{margin:0 12px;min-height:0;border-radius:23px;padding:clamp(16px,3vw,24px)}
  :root[data-theme="dark"] .main::before{border-radius:23px}
}
/* Accesibilidad: sin transparencia o con alto contraste, superficies sólidas */
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active){
  :root[data-theme="dark"] .sidebar,:root[data-theme="dark"] .main::before,:root[data-theme="dark"] .mobile-top{background:var(--gd-surface);backdrop-filter:none;-webkit-backdrop-filter:none}
  :root[data-theme="dark"] .kpi,:root[data-theme="dark"] .panel,:root[data-theme="dark"] .table-card,:root[data-theme="dark"] .message-card{background:var(--gd-surface)}
}
@media print{:root[data-theme="dark"] .app::before,:root[data-theme="dark"] .main::before{display:none!important}}
`;

// One source of truth for what each role can reach — the sidebar nav, the
// route guard and the login redirect all read the same table, so a role can
// no longer end up wired into the nav but rejected by the guard (or the
// reverse: caja used to fall through to the waiter's tab list, which has no
// Caja tab at all, leaving that role with no way to open or close a register).
const ADMIN_TABS = [
  ["dashboard", "Resumen", icons.dashboard],
  ["tables", "Mesas", icons.table],
  ["kitchen", "Cocina", icons.kitchen],
  ["sales", "Caja", icons.sales],
  ["revenue", "Ventas", icons.sales],
  ["profit", "Ganancias", icons.profit],
  ["menu", "Carta", icons.menu],
  ["staff", "Camareros", icons.users],
  ["inventory", "Inventario", icons.kitchen],
  ["delivery", "Delivery", icons.order],
  ["reviews", "Reseñas", icons.star],
  ["settings", "Configuración", icons.settings],
];
const WAITER_TABS = [
  ["dashboard", "Mi turno", icons.dashboard],
  ["tables", "Mis mesas", icons.table],
  ["kitchen", "Cocina", icons.kitchen],
  ["calls", "Llamados", icons.bell],
];
const CAJA_TABS = [
  ["tables", "Mesas", icons.table],
  ["sales", "Caja", icons.sales],
  ["revenue", "Ventas", icons.sales],
  ["delivery", "Delivery", icons.order],
];
const ROLE_TABS = { admin: ADMIN_TABS, camarero: WAITER_TABS, caja: CAJA_TABS };
const ROLE_HOME = { admin: "dashboard", camarero: "dashboard", caja: "sales", cocina: "kitchen" };
const ROLE_DISPLAY = { admin: "Administrador", camarero: "Camarero", caja: "Caja", cocina: "Cocina" };

// A call nobody hears is a table left waiting, which is the exact problem this
// product claims to solve — yet nothing made a sound. Synthesised rather than
// shipped as an audio file so it needs no asset, no network, and no licence.
//
// Browsers refuse to play audio until the user has interacted with the page, so
// this stays silent until the operator turns it on with a click, which doubles
// as the consent that unlocks playback.
// Dark is the look this app shipped with and stays the default; light is an
// opt-in read from localStorage and applied to <html> before first paint so
// a light-mode user never sees a flash of the dark theme on reload.
const THEME_KEY = "holu:theme";
const getTheme = () => {
  try { return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; } catch { return "dark"; }
};
const setTheme = (t) => {
  try { localStorage.setItem(THEME_KEY, t); } catch {}
  document.documentElement.dataset.theme = t;
};
try { document.documentElement.dataset.theme = getTheme(); } catch {}

function ThemeToggle() {
  const [theme, setThemeState] = useState(getTheme);
  const toggle = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    setThemeState(next);
  };
  return <button
    className="btn ghost"
    onClick={toggle}
    title={theme === "light" ? "Cambiar a modo oscuro" : "Cambiar a modo claro"}
    aria-pressed={theme === "light"}
    style={{ fontSize: 12, whiteSpace: "nowrap" }}>
    {theme === "light" ? "🌙 Oscuro" : "☀️ Claro"}
  </button>;
}

// Loaded once, on demand, by whichever screen actually needs a real address
// (the origin point here, the customer's address in delivery.jsx). A missing
// or bad key just means the promise never resolves — the input stays a plain
// text field instead of the page breaking.
let GOOGLE_MAPS_PROMISE = null;
function loadGoogleMaps() {
  if (!GOOGLE_MAPS_API_KEY) return Promise.reject(new Error("no api key"));
  if (GOOGLE_MAPS_PROMISE) return GOOGLE_MAPS_PROMISE;
  GOOGLE_MAPS_PROMISE = new Promise((resolve, reject) => {
    if (window.google?.maps?.places) return resolve(window.google);
    const existing = document.getElementById("google-maps-script");
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google));
      existing.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.id = "google-maps-script";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&libraries=places&language=es&region=CL`;
    script.async = true;
    script.onload = () => resolve(window.google);
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return GOOGLE_MAPS_PROMISE;
}

// A text input that becomes a real address picker once Google Maps loads.
// onPlace only fires when a suggestion is actually selected — free typing
// alone never produces coordinates, which is what makes a radius check
// downstream trustworthy instead of decorative.
function AddressAutocomplete({ value, onChange, onPlace, placeholder, className = "input" }) {
  const inputRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps().then(() => { if (!cancelled) setReady(true); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!ready || !inputRef.current || !window.google) return;
    const ac = new window.google.maps.places.Autocomplete(inputRef.current, {
      componentRestrictions: { country: "cl" },
      fields: ["formatted_address", "geometry"],
    });
    const listener = ac.addListener("place_changed", () => {
      const place = ac.getPlace();
      const loc = place.geometry?.location;
      if (!loc) return;
      onPlace({ address: place.formatted_address || inputRef.current.value, lat: loc.lat(), lng: loc.lng() });
    });
    return () => { window.google.maps.event.removeListener(listener); };
  }, [ready]);

  return <input ref={inputRef} className={className} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" />;
}

let AUDIO_CTX = null;
const alertsEnabled = () => {
  try { return localStorage.getItem("holu:alerts") === "on"; } catch { return false; }
};
const setAlertsEnabled = (on) => {
  try { localStorage.setItem("holu:alerts", on ? "on" : "off"); } catch {}
};

const playAlert = (urgent = false) => {
  if (!alertsEnabled()) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    AUDIO_CTX = AUDIO_CTX || new Ctx();
    if (AUDIO_CTX.state === "suspended") AUDIO_CTX.resume();

    // Two rising notes for a normal call; three sharper, higher ones for a
    // critical one, so the kind of alert is audible from across the room
    // without anyone having to look at a screen.
    const notes = urgent ? [880, 1175, 1480] : [660, 880];
    notes.forEach((freq, i) => {
      const t0 = AUDIO_CTX.currentTime + i * (urgent ? 0.14 : 0.18);
      const osc = AUDIO_CTX.createOscillator();
      const gain = AUDIO_CTX.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(urgent ? 0.35 : 0.22, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      osc.connect(gain).connect(AUDIO_CTX.destination);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  } catch {}
  // Phones in an apron pocket are the real target; desktops just ignore this.
  try { navigator.vibrate?.(urgent ? [90, 60, 90, 60, 90] : [70, 50, 70]); } catch {}
};

// Populated from Supabase by useBackofficeState; falls back to the seed list so
// the UI still renders before the first poll returns.
let LIVE_STAFF = [];
const setLiveStaff = (rows) => { LIVE_STAFF = Array.isArray(rows) ? rows : []; };

const UNASSIGNED = { name: "Sin asignar", avatar: "—", role: "", photoUrl: "" };

// Only ever resolves against staff loaded from the database. There used to be a
// demo roster behind this, which meant a restaurant with no employees yet still
// saw invented names like "Marco" in the topbar and on its receipts.
function getStaff(id) {
  if (!id) return UNASSIGNED;
  return LIVE_STAFF.find((s) => s.id === id) || UNASSIGNED;
}

function BrandMark({ size = 40, label, sub }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: label ? "flex-start" : "center" }}>
      <img src="/holu-logo-128.png" alt="HOLU" style={{ height: size, width: "auto", display: "block", flexShrink: 0 }} />
      {(label || sub) && (
        <div style={{ textAlign: "left" }}>
          {label && <div style={{ fontFamily: "'Playfair Display',serif", fontSize: Math.round(size * 0.6), letterSpacing: ".06em", color: "#f7d37b", lineHeight: 1 }}>{label}</div>}
          {sub && <div style={{ color: "var(--muted)", fontSize: 11, letterSpacing: ".22em", marginTop: 6 }}>{sub}</div>}
        </div>
      )}
    </div>
  );
}

function StaffAvatar({ staff, className = "avatar" }) {
  if (staff?.photoUrl) return <img className={`${className} img`} src={staff.photoUrl} alt={staff.name} />;
  return <div className={className}>{staff?.avatar || "—"}</div>;
}

function statusBadge(status) {
  const s = String(status).toLowerCase();
  if (s.includes("crítica") || s.includes("alta") || s.includes("cobro") || s.includes("cocina")) return "red";
  if (s.includes("listo") || s.includes("servido") || s.includes("activo")) return "green";
  if (s.includes("preparando") || s.includes("esperando")) return "blue";
  return "";
}

function useBackofficeState(authToken = null) {
  const [orders, setOrders] = useState([]);
  const [calls, setCalls] = useState([]);
  const [messages, setMessages] = useState([]);
  // Menu and tables are owned by the restaurant: whatever is in Supabase is the
  // truth, including "nothing yet". No demo rows are injected here.
  const [menuItems, setMenuItems] = useState([]);
  const [tables, setTables] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [cashSession, setCashSession] = useState(CASH_SESSION_INITIAL);
  const [inventory, setInventory] = useState([]);
  const [qrTokens, setQrTokens] = useState(QR_TOKENS);
  const [expenses, setExpenses] = useState([]);

  // Track locally-changed order IDs so the poll doesn't overwrite them right away
  const localOrderUpdates = useRef({});
  // Which calls have already been announced. Starts null so the first poll of
  // a shift primes it silently instead of firing an alarm for every call that
  // was already open when the screen was switched on.
  const announcedCalls = useRef(null);
  const announcedOrders = useRef(null);
  // Id of the cash_sessions row currently open, if any.
  const cashSessionId = useRef(null);

  // Recover the open shift (if there is one) so a reload does not lose the till.
  // Named so a payment can pull the till back in sync after the database moves
  // the totals, instead of the screen holding a stale figure.
  const refreshCashSession = async () => {
      try {
        const rows = await supaGet(`cash_sessions?restaurant_id=eq.${getRestaurantId()}&status=eq.open&order=opened_at.desc&limit=1`, authToken);
        const open = Array.isArray(rows) ? rows[0] : null;
        if (!open) {
          setCashSession((s) => ({ ...s, status: "cerrada", history: [] }));
          return;
        }
        cashSessionId.current = open.id;
        const [moves, spend, expectedCash] = await Promise.all([
          supaGet(`cash_movements?session_id=eq.${encodeURIComponent(open.id)}&order=created_at.desc&limit=40`, authToken),
          supaGet(`expenses?cash_session_id=eq.${encodeURIComponent(open.id)}&order=created_at.desc&limit=40`, authToken),
          supaRpc("cash_session_expected", { p_session_id: open.id }, authToken),
        ]);
        if (Array.isArray(spend)) setExpenses(spend.map((e) => ({
          id: e.id, type: e.expense_type, detail: e.detail, amount: e.amount, userId: e.staff_id,
          time: new Date(e.created_at).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
        })));
        setCashSession((s) => ({
          ...s,
          id: open.id,
          status: "abierta",
          openedAt: new Date(open.opened_at).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
          closedAt: null,
          openedBy: open.opened_by,
          currentUser: open.opened_by,
          activeTurn: open.turn || "Noche",
          openingCash: open.opening_cash || 0,
          cash: open.cash_total || 0,
          card: open.card_total || 0,
          transfer: open.transfer_total || 0,
          tips: open.tips_total || 0,
          expenses: open.expenses_total || 0,
          // Cash only, computed by the database: card and transfer never pass
          // through the drawer, so adding them made every count look short.
          expected: Number(expectedCash) || 0,
          history: Array.isArray(moves) ? moves.map((m) => ({
            time: new Date(m.created_at).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" }),
            userId: m.staff_id, action: m.action, detail: m.detail || "",
          })) : [],
        }));
      } catch (e) { console.error("[holu caja] cargar turno:", e.message); }
  };

  useEffect(() => { refreshCashSession(); }, [authToken]);

  useEffect(() => {
    const poll = async () => {
      try {
        const since = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
        const [rawOrders, rawCalls, rawTables, rawMenu, rawStaff] = await Promise.all([
          supaGet(`orders?restaurant_id=eq.${getRestaurantId()}&status=neq.served&created_at=gte.${since}&select=*,order_items(*)&order=created_at.desc&limit=50`, authToken),
          supaGet(`calls?restaurant_id=eq.${getRestaurantId()}&status=neq.Resuelto&created_at=gte.${since}&select=*&order=created_at.desc`, authToken),
          supaGet(`tables?restaurant_id=eq.${getRestaurantId()}&active=eq.true&order=table_number.asc`, authToken),
          supaGet(`menu_items?restaurant_id=eq.${getRestaurantId()}&order=sort_order.asc,name.asc`, authToken),
          supaGet(`staff?restaurant_id=eq.${getRestaurantId()}&select=id,name,role,shift,status,avatar_url&order=name.asc`, authToken),
        ]);
        if (Array.isArray(rawOrders)) {
          const now = Date.now();

          // Same priming rule as calls: the first poll of a shift is silent.
          const incomingIds = rawOrders.map((o) => o.id);
          if (announcedOrders.current === null) {
            announcedOrders.current = new Set(incomingIds);
          } else {
            const fresh = incomingIds.filter((id) => !announcedOrders.current.has(id));
            if (fresh.length) playAlert(false);
            announcedOrders.current = new Set(incomingIds);
          }

          setOrders((prev) => {
            const incoming = rawOrders.map(dbOrderToUI);
            // Keep local state for orders touched in the last 20s
            return incoming.map((o) => {
              const lockedUntil = localOrderUpdates.current[o.id];
              if (lockedUntil && now < lockedUntil) {
                return prev.find((p) => p.id === o.id) || o;
              }
              return o;
            });
          });
        }
        if (Array.isArray(rawCalls)) {
          const uiCalls = rawCalls.map(dbCallToUI);

          const pending = uiCalls.filter((c) => c.status === "Pendiente");
          if (announcedCalls.current === null) {
            announcedCalls.current = new Set(pending.map((c) => c.id));
          } else {
            const fresh = pending.filter((c) => !announcedCalls.current.has(c.id));
            if (fresh.length) {
              playAlert(fresh.some((c) => c.priority === "Crítica"));
              fresh.forEach((c) => announcedCalls.current.add(c.id));
            }
            // Forget resolved calls so the same table calling again is heard.
            const stillPending = new Set(pending.map((c) => c.id));
            announcedCalls.current.forEach((id) => { if (!stillPending.has(id)) announcedCalls.current.delete(id); });
          }

          setCalls(uiCalls);
          setMessages(uiCalls
            .filter((c) => c.text && c.source === "mesa")
            .map((c) => ({
              id: c.id, table: c.table, waiterId: c.waiterId,
              from: "Cliente", type: c.type, text: c.text,
              time: c.age, status: c.status === "Pendiente" ? "pendiente" : "resuelto",
            }))
          );
        }
        if (Array.isArray(rawTables)) setTables(rawTables.map(dbTableToUI));
        if (Array.isArray(rawMenu)) setMenuItems(rawMenu.map(dbMenuItemToUI));
        if (Array.isArray(rawStaff)) {
          const mapped = rawStaff.map((s) => ({
            id: s.id, name: s.name, role: s.role, shift: s.shift || "",
            status: s.status, avatar: (s.name || "?")[0].toUpperCase(), photoUrl: s.avatar_url || "",
          }));
          setLiveStaff(mapped);
          setStaffList(mapped);
        }
      } catch (err) {
        console.error("[holu admin] Supabase poll:", err.message);
      }
    };
    poll();

    // Live socket drives the refresh; the timer becomes a safety net that
    // slows right down once the socket proves it is working, so a dropped
    // connection still recovers on its own instead of freezing the screen.
    let interval = setInterval(poll, 8000);
    const retime = (ms) => { clearInterval(interval); interval = setInterval(poll, ms); };

    const stop = subscribeToService(
      authToken,
      getRestaurantId(),
      () => { poll(); },
      (status) => { retime(status === "SUBSCRIBED" ? 60000 : 8000); }
    );

    return () => { clearInterval(interval); stop(); };
  }, [authToken]);

  const attendCall = async (id, actor) => {
    setCalls((rows) => rows.filter((c) => c.id !== id));
    try { await supaPatch(`calls?id=eq.${encodeURIComponent(id)}`, { status: "Resuelto", resolved_at: new Date().toISOString() }, authToken); }
    catch (e) { console.error("[holu admin] attendCall:", e.message); }
  };
  // A message is a table call with text, so resolving one has to close the call
  // in the database. This only changed local state before: the message came
  // straight back on the next poll, and the waiter kept seeing a request they
  // had already handled.
  const resolveMessage = async (id, actor) => {
    setMessages((rows) => rows.map((m) => m.id === id ? { ...m, status: `resuelto por ${actor}` } : m));
    setCalls((rows) => rows.filter((c) => c.id !== id));
    try { await supaPatch(`calls?id=eq.${encodeURIComponent(id)}`, { status: "Resuelto", resolved_at: new Date().toISOString() }, authToken); }
    catch (e) { console.error("[holu admin] resolveMessage:", e.message); }
  };
  const isStaffUuid = (id) => typeof id === "string" && id.length === 36 && id.includes("-");
  const updateOrderStatus = async (id, uiStatus) => {
    localOrderUpdates.current[id] = Date.now() + 20000;
    setOrders((rows) => rows.map((o) => o.id === id ? { ...o, status: uiStatus, eta: uiStatus === "Servido" ? 0 : o.eta } : o));
    if (uiStatus === "Servido") setOrders((rows) => rows.filter((o) => o.id !== id));
    if (STATUS_DB[uiStatus]) {
      try { await supaPatch(`orders?id=eq.${encodeURIComponent(id)}`, { status: STATUS_DB[uiStatus] }, authToken); }
      catch (e) { console.error("[holu admin] updateOrderStatus:", e.message); }
    }
  };
  // Goes through cancel_order() rather than patching the status directly: the
  // function stamps who voided it and why, and flipping the status is what
  // fires the triggers that return the stock and recompute the table's bill.
  // A direct PATCH would skip the audit trail entirely.
  const cancelOrder = async (id, reason, byStaffId) => {
    const result = await supaRpc("cancel_order", {
      p_order_id: id,
      p_reason: reason,
      p_staff_id: isStaffUuid(byStaffId) ? byStaffId : null,
    }, authToken);
    const outcome = Array.isArray(result) ? result[0] : result;
    if (outcome === "forbidden") throw new Error("No tienes permiso para anular este pedido");
    if (outcome === "not_found") throw new Error("El pedido ya no existe");
    if (outcome === "already_paid") throw new Error("Este pedido ya está cobrado y no se puede anular");
    setOrders((rows) => rows.filter((o) => o.id !== id));
    return outcome;
  };
  const saveMenuItem = async (item) => {
    const isNew = !menuItems.some((r) => r.id === item.id);
    const newId = item.id || `dish-${Date.now()}`;
    const dbItem = {
      id: newId,
      restaurant_id: getRestaurantId(),
      name: item.dish,
      category: item.category,
      subtitle: item.description || null,
      description: item.detail || null,
      allergens: Array.isArray(item.allergens) ? item.allergens : [],
      price: Number(item.price) || 0,
      avg_prep_minutes: Number(item.avgPrep) || 15,
      stock_status: item.stock || "OK",
      available: item.available !== false,
      visible_client: item.visibleClient !== false,
      tags: item.tags ? String(item.tags).split(",").map((t) => t.trim()).filter(Boolean) : [],
      image_url: item.imageUrl || null,
    };
    const before = menuItems;
    setMenuItems((rows) => {
      if (!isNew) return rows.map((r) => r.id === item.id ? { ...item, id: newId } : r);
      return [{ ...item, id: newId }, ...rows];
    });
    try {
      if (isNew) await supaPost(`menu_items`, dbItem, authToken);
      else await supaPatch(`menu_items?id=eq.${encodeURIComponent(item.id)}`, dbItem, authToken);
    } catch (e) {
      // Showing the dish in the list while the write failed is worse than not
      // saving at all: the kitchen would be cooking from a menu that only
      // exists in this browser tab. Put the list back and let the editor say so.
      console.error("[holu admin] saveMenuItem:", e.message);
      setMenuItems(before);
      throw e;
    }
  };
  const toggleMenuAvailability = async (id) => {
    const item = menuItems.find((r) => r.id === id);
    if (!item) return;
    const newAvailable = !item.available;
    setMenuItems((rows) => rows.map((r) => r.id === id ? { ...r, available: newAvailable, visibleClient: newAvailable ? r.visibleClient : false } : r));
    try { await supaPatch(`menu_items?id=eq.${encodeURIComponent(id)}`, { available: newAvailable, visible_client: newAvailable ? item.visibleClient : false }, authToken); }
    catch (e) { console.error("[holu admin] toggleMenu:", e.message); }
  };
  const deleteMenuItem = async (id) => {
    setMenuItems((rows) => rows.filter((r) => r.id !== id));
    try { await supaDelete(`menu_items?id=eq.${encodeURIComponent(id)}`, authToken); }
    catch (e) { console.error("[holu admin] deleteMenuItem:", e.message); }
  };
  // One request for the whole carta: a per-dish loop would leave the menu half
  // imported if it failed partway, and PostgREST takes the array as one insert.
  const importMenuItems = async (rows) => {
    const stamp = Date.now();
    const payload = rows.map((r, idx) => ({
      id: `dish-${stamp}-${idx}`,
      restaurant_id: getRestaurantId(),
      name: String(r.name).trim(),
      category: String(r.category || "General").trim(),
      price: Math.round(Number(r.price)) || 0,
      avg_prep_minutes: 15,
      stock_status: "OK",
      available: true,
      visible_client: true,
      tags: [],
      sort_order: idx,
    }));
    const created = await supaPost(`menu_items`, payload, authToken);
    if (Array.isArray(created)) setMenuItems((prev) => [...created.map(dbMenuItemToUI), ...prev]);
    return created;
  };
  const setTableTip = async (tableId, accepted) => {
    const table = tables.find((t) => t.id === tableId);
    const tipAmt = accepted && table ? Math.round(table.bill * 0.1) : 0;
    setTables((rows) => rows.map((t) => t.id === tableId ? { ...t, tipAccepted: accepted, tipAmount: tipAmt } : t));
    try { await supaPatch(`tables?id=eq.${tableId}`, { tip_accepted: accepted, tip_amount: tipAmt }, authToken); }
    catch (e) { console.error("[holu admin] setTableTip:", e.message); }
  };
  // ── Caja ────────────────────────────────────────────────────────────────────
  // A shift lives in cash_sessions; every movement is appended to cash_movements
  // so the running totals and the audit trail survive a reload or a device swap.

  const logMovement = async (userId, action, detail, amount = 0) => {
    const time = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
    setCashSession((s) => ({ ...s, history: [{ time, userId, action, detail }, ...(s.history || [])] }));
    if (!cashSessionId.current) return;
    try {
      await supaPost(`cash_movements`, {
        restaurant_id: getRestaurantId(),
        session_id: cashSessionId.current,
        staff_id: isStaffUuid(userId) ? userId : null,
        action, detail, amount: Number(amount) || 0,
      }, authToken);
    } catch (e) { console.error("[holu caja] movimiento:", e.message); }
  };
  const addCashHistory = logMovement;

  const openCash = async (userId, openingCash = 0, turn = "Noche") => {
    const now = new Date();
    const openedAt = now.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
    try {
      const rows = await supaPost(`cash_sessions`, {
        restaurant_id: getRestaurantId(),
        opened_by: isStaffUuid(userId) ? userId : null,
        turn,
        status: "open",
        opening_cash: Number(openingCash) || 0,
      }, authToken);
      const created = Array.isArray(rows) ? rows[0] : rows;
      if (created?.id) cashSessionId.current = created.id;
      setCashSession((s) => ({
        ...s, id: created?.id || s.id, status: "abierta", openedAt, closedAt: null,
        openedBy: userId, currentUser: userId, activeTurn: turn,
        openingCash: Number(openingCash) || 0,
        cash: 0, card: 0, transfer: 0, tips: 0, expenses: 0,
        expected: Number(openingCash) || 0, counted: 0, difference: 0, history: [],
      }));
      await logMovement(userId, "Abrió caja", `Fondo inicial ${money(openingCash)} · Turno ${turn}`, Number(openingCash) || 0);
    } catch (e) { console.error("[holu caja] abrir:", e.message); throw e; }
  };

  // The database works out the expected cash and stores the count and the
  // difference. The totals themselves are never written from here: only a
  // payment moves them, so a stale screen can't wipe out a charge taken on
  // another device.
  const closeCash = async (userId, counted) => {
    const rows = await supaRpc("close_cash_session", {
      p_counted: Math.round(Number(counted)),
      p_staff_id: isStaffUuid(userId) ? userId : null,
    }, authToken);
    const r = Array.isArray(rows) ? rows[0] : rows;
    const closedAt = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
    setCashSession((s) => ({
      ...s, status: "cerrada", closedAt, currentUser: userId,
      expected: r?.expected ?? s.expected,
      counted: r?.counted ?? Math.round(Number(counted)),
      difference: r?.difference ?? 0,
      history: [{ time: closedAt, userId, action: "Cerró caja", detail: `Contado ${money(r?.counted ?? counted)} · diferencia ${money(r?.difference ?? 0)}` }, ...(s.history || [])],
    }));
    cashSessionId.current = null;
    return r;
  };

  const changeTurn = async (userId, turn) => {
    setCashSession((s) => ({ ...s, activeTurn: turn, currentUser: userId }));
    await logMovement(userId, "Cambio turno", `Nuevo turno activo: ${turn}`);
    if (!cashSessionId.current) return;
    try { await supaPatch(`cash_sessions?id=eq.${encodeURIComponent(cashSessionId.current)}`, { turn }, authToken); }
    catch (e) { console.error("[holu caja] turno:", e.message); }
  };

  const closeTurn = (userId) => logMovement(userId, "Cerró turno", `Responsable: ${getStaff(userId).name}`);

  // One database call records the expense, adds it to the shift's total and
  // logs the movement, then the till is reloaded so the expected cash drops.
  const addExpense = async (expense) => {
    await supaRpc("add_cash_expense", {
      p_type: expense.type || "Caja",
      p_detail: expense.detail,
      p_amount: Math.round(Number(expense.amount) || 0),
      p_staff_id: isStaffUuid(expense.userId) ? expense.userId : null,
    }, authToken);
    await refreshCashSession();
  };

  const updateInventoryStock = async (id, stock) => {
    setInventory((rows) => rows.map((r) => r.id === id ? { ...r, stock: Number(stock), status: Number(stock) <= (r.min_stock ?? r.min ?? 0) ? "Bajo" : "OK" } : r));
    try { await supaPatch(`inventory?id=eq.${encodeURIComponent(id)}`, { stock: Number(stock) }, authToken); }
    catch (e) { console.error("[holu inventario] stock:", e.message); }
  };
  const toggleQr = (table) => setQrTokens((rows) => rows.map((q) => q.table === table ? { ...q, active: !q.active } : q));
  const regenerateQr = (table) => setQrTokens((rows) => rows.map((q) => q.table === table ? { ...q, token: `QR${table}${Math.floor(1000 + Math.random() * 8999)}`, scans: 0, lastScan: "—" } : q));
  const assignWaiter = async (tableId, waiterId) => {
    setTables((rows) => rows.map((t) => t.id === tableId ? { ...t, waiterId } : t));
    addCashHistory(waiterId, "Mesa reasignada", `Mesa ${tableId} asignada a ${getStaff(waiterId).name}`);
    try { await supaPatch(`tables?id=eq.${tableId}`, { waiter_id: waiterId || null }, authToken); }
    catch (e) { console.error("[holu admin] assignWaiter:", e.message); }
  };
  // One payment against a table, which may be a share of it. The database
  // decides when the table is settled — taking the money, closing the orders
  // and freeing the table have to happen together, or a half-paid table could
  // be released to the next diners.
  const payVia = async (rpc, tableId, params, authT) => {
    const rows = await supaRpc(rpc, params, authT);
    const r = Array.isArray(rows) ? rows[0] : rows;
    if (r?.settled) {
      setTables((rows2) => rows2.map((t) => t.id === tableId
        ? { ...t, status: "Libre", bill: 0, tipAccepted: false, tipAmount: 0, guests: 0, waiterId: null } : t));
      setCalls((rows2) => rows2.filter((c) => c.table !== tableId));
    }
    // Cash totals moved inside the database; pull the session back in sync.
    refreshCashSession();
    return r || { paid: 0, remaining: 0, settled: false };
  };
  const payTablePart = (tableId, amount, tipAmt, method, staffUserId) => payVia("pay_table_part", tableId, {
    p_table_id: tableId,
    p_amount: Math.round(amount),
    p_tip: Math.round(tipAmt || 0),
    p_method: method,
    p_staff_id: isStaffUuid(staffUserId) ? staffUserId : null,
  }, authToken);
  // Dividir por plato: viaja QUÉ platos se cobran; el monto lo calcula la base.
  const payTableItems = (tableId, items, tipAmt, method, staffUserId) => payVia("pay_table_items", tableId, {
    p_table_id: tableId,
    p_items: items.map((i) => ({ id: i.id, qty: i.qty })),
    p_tip: Math.round(tipAmt || 0),
    p_method: method,
    p_staff_id: isStaffUuid(staffUserId) ? staffUserId : null,
  }, authToken);

  // Pedido tomado por el personal (mesa o mostrador). El servidor arma el precio y el
  // restaurante; aquí solo viajan platos, cantidades y notas.
  const createStaffOrder = async (tableId, items, notes) => {
    const r = await supaRpc("staff_create_order", {
      p_table_id: tableId,
      p_items: items.map((i) => ({ menu_item_id: i.id, qty: i.qty, note: i.note || undefined })),
      p_notes: notes || null,
    }, authToken);
    const res = Array.isArray(r) ? r[0] : r;
    // La mesa (y el mostrador, que puede ser nuevo) aparece al instante, sin esperar al sondeo.
    try {
      const rows = await supaGet(`tables?id=eq.${res.table_id}&select=*`, authToken);
      if (Array.isArray(rows) && rows[0]) {
        const ui = dbTableToUI(rows[0]);
        setTables((prev) => prev.some((t) => t.id === ui.id) ? prev.map((t) => t.id === ui.id ? ui : t) : [...prev, ui]);
      }
    } catch {}
    return res;
  };

  return { orders, calls, messages, menuItems, tables, createStaffOrder, payTableItems, staffList, cashSession, inventory, qrTokens, expenses, authToken, attendCall, resolveMessage, updateOrderStatus, cancelOrder, payTablePart, saveMenuItem, toggleMenuAvailability, deleteMenuItem, importMenuItems, setTableTip, openCash, closeCash, changeTurn, closeTurn, addExpense, updateInventoryStock, toggleQr, regenerateQr, assignWaiter };
}

function Layout({ role, staffId, tab, setTab, onLogout, children, authed, restaurantName, deliveryEnabled }) {
  const found = getStaff(staffId);
  const currentStaff = (found && found.name !== "Sin asignar") ? found : (authed || found);

  if (role === "cocina") return (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", display: "flex", flexDirection: "column" }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 22px", borderBottom: "1px solid rgba(var(--surface-rgb),.09)", background: "var(--sidebar-bg)", position: "sticky", top: 0, zIndex: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <img src="/holu-logo-128.png" alt="HOLU" style={{ height: 28, width: "auto" }} />
          <div style={{ fontFamily: "'Playfair Display',serif", color: "#f7d37b", fontSize: 24, letterSpacing: ".1em" }}>{restaurantName || "HOLU"} · <span style={{ fontFamily: "Manrope,sans-serif", fontSize: 14, color: "#bfae9d", letterSpacing: 0 }}>Pantalla Cocina</span></div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <ThemeToggle />
          <AlertToggle />
          <button className="btn ghost" style={{ fontSize: 12 }} onClick={onLogout}>Salir</button>
        </div>
      </div>
      <div style={{ flex: 1, padding: "18px" }}>{children}</div>
    </div>
  );

  // Delivery is an "a medida" extra, not the base plan — hide the tab for
  // restaurants that never configured it in Ajustes.
  const tabs = (ROLE_TABS[role] || WAITER_TABS).filter(([id]) => id !== "delivery" || deliveryEnabled);
  return <div className="app">
    <style>{CSS}</style>
    <aside className="sidebar">
      <div className="brand"><BrandMark size={38} label={restaurantName || getRestaurantInfo().name || "HOLU"} sub="BACKOFFICE" /></div>
      <div className="role-card">
        <div style={{display:"flex", gap:10, alignItems:"center"}}><StaffAvatar staff={currentStaff} /><div><b>{currentStaff.name}</b><small style={{display:"block", color:"var(--muted)", marginTop:3}}>{ROLE_DISPLAY[role] || "Camarero"}</small></div></div>
      </div>
      <nav className="nav">{tabs.map(([id, label, ic]) => <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{ic}<span>{label}</span></button>)}</nav>
      <div className="side-footer"><div style={{ opacity: .55, fontSize: 10, marginBottom: 6 }} title="Si acabas de hacer deploy y no ves los cambios, compara esta hora">Versión {typeof __HOLU_BUILD__ !== "undefined" ? __HOLU_BUILD__ : "local"}</div>Conectado a QR de mesas, cocina y panel de cliente. El rol Camarero no accede a ventas ni configuración financiera.</div>
      {onLogout && <button className="btn ghost" style={{width:"100%",marginTop:10,fontSize:12}} onClick={onLogout}>Cerrar sesión</button>}
    </aside>
    <div className="mobile-top">{tabs.map(([id, label]) => <button className={`btn ${tab === id ? "primary" : "ghost"}`} key={id} onClick={() => setTab(id)}>{label}</button>)}</div>
    <main className="main">{children}</main>
  </div>;
}

// Turning alerts on is what unlocks audio in the browser, so this has to be a
// real click by the operator — it cannot be defaulted on.
function AlertToggle() {
  const [on, setOn] = useState(alertsEnabled);
  const toggle = () => {
    const next = !on;
    setAlertsEnabled(next);
    setOn(next);
    if (next) playAlert(false); // confirms out loud that it works
  };
  return <button
    className={`btn ${on ? "primary" : "ghost"}`}
    onClick={toggle}
    title={on ? "Avisos sonoros activados" : "Activar avisos sonoros"}
    aria-pressed={on}
    style={{ fontSize: 12, whiteSpace: "nowrap" }}>
    {on ? "🔔 Avisos on" : "🔕 Avisos off"}
  </button>;
}

function Topbar({ role, staffId, authed, restaurantName }) {
  const found = getStaff(staffId);
  const current = (found && found.name !== "Sin asignar") ? found : (authed || found);
  const name = restaurantName || getRestaurantInfo().name || "HOLU";
  return <div className="topbar">
    <div className="title"><h1>{name}</h1><p>{role === "admin" ? "Administrador · Control total" : `${ROLE_DISPLAY[role] || "Camarero"} · Operación de turno`}</p></div>
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <ThemeToggle />
      <AlertToggle />
      <div className="operator"><StaffAvatar staff={current} /><div><b>{current.name}</b><small style={{display:"block", color:"var(--muted)"}}>{ROLE_DISPLAY[role] || "Camarero"} · {current.shift}</small></div></div>
    </div>
  </div>;
}

function Dashboard({ role, staffId, state, onGoToCaja, onGoToProfit }) {
  const isAdmin = role === "admin";
  const staffTables = state.tables.filter((t) => isAdmin || t.waiterId === staffId);
  const staffOrders = state.orders.filter((o) => isAdmin || o.waiterId === staffId);
  const staffCalls = state.calls.filter((c) => isAdmin || c.waiterId === staffId);
  const pendingMessages = state.messages.filter((m) => isAdmin || m.waiterId === staffId).filter((m) => String(m.status).includes("pendiente") || String(m.status).includes("urgente"));
  const session = state.cashSession;
  const cajaAbierta = session.status === "abierta";
  return <div className="grid">
    {isAdmin && !cajaAbierta && (
      <div style={{ background: "linear-gradient(135deg,rgba(239,68,68,.14),rgba(var(--surface-rgb),.03))", border: "1px solid rgba(239,68,68,.3)", borderRadius: 18, padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div><b style={{ color: "#fca5a5" }}>Caja cerrada</b><div style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>Abre la caja antes de iniciar el servicio</div></div>
        <button className="btn primary" onClick={onGoToCaja}>Abrir caja</button>
      </div>
    )}
    {isAdmin && cajaAbierta && (
      <div style={{ background: "linear-gradient(135deg,rgba(52,211,153,.10),rgba(var(--surface-rgb),.03))", border: "1px solid rgba(52,211,153,.25)", borderRadius: 18, padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div><b style={{ color: "#34d399" }}>Caja abierta · Turno {session.activeTurn}</b><div style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>Desde las {session.openedAt} · Efectivo {money(session.cash)} · Tarjeta {money(session.card)}</div></div>
        <button className="btn ghost" style={{ fontSize: 12 }} onClick={onGoToCaja}>Ver caja</button>
      </div>
    )}
    {isAdmin && <ProfitTeaser authToken={state.authToken} rpc={supaRpc} money={money} onOpen={onGoToProfit} />}
    <div className="kpis">
      <div className="kpi"><span>{isAdmin ? "Mesas activas" : "Mis mesas"}</span><strong>{staffTables.filter((t)=>t.status !== "Libre").length}</strong><small>de {staffTables.length} en total</small></div>
      <div className="kpi"><span>Pedidos en curso</span><strong>{staffOrders.length}</strong><small>Cocina + QR</small></div>
      <div className="kpi"><span>Llamados</span><strong>{staffCalls.filter((c)=>c.status === "Pendiente").length}</strong><small>Por atender</small></div>
      <div className="kpi"><span>{isAdmin ? "Ventas turno" : "Mensajes"}</span><strong>{isAdmin ? money(session.cash + session.card + session.transfer) : pendingMessages.length}</strong><small>{isAdmin ? `Propinas: ${money(session.tips)}` : "Sin leer"}</small></div>
    </div>
    <div className="two">
      <div className="panel"><div className="panel-head"><h2>Llamados urgentes</h2><span className="badge red">Live</span></div><div className="list">{staffCalls.slice(0,4).map((c)=><CallRow key={c.id} call={c} state={state} actor={getStaff(staffId).name} staffId={staffId} />)}{staffCalls.length === 0 && <p style={{ color: "var(--dim)", textAlign: "center", padding: "14px 0" }}>Sin llamados pendientes</p>}</div></div>
      <div className="panel"><div className="panel-head"><h2>Mensajes del cliente</h2><span className="badge">QR</span></div><div className="list">{pendingMessages.slice(0,4).map((m)=><MessageCard key={m.id} msg={m} state={state} actor={getStaff(staffId).name} compact />)}{pendingMessages.length === 0 && <p style={{ color: "var(--dim)", textAlign: "center", padding: "14px 0" }}>Sin mensajes pendientes</p>}</div></div>
    </div>
    <div className="panel"><div className="panel-head"><h2>Estado de platos</h2><span className="badge blue">Cocina</span></div><div className="list">{staffOrders.map((o)=><OrderRow key={o.id} order={o} state={state} />)}{staffOrders.length === 0 && <p style={{ color: "var(--dim)", textAlign: "center", padding: "14px 0" }}>Sin pedidos activos</p>}</div></div>
  </div>;
}

// Every charge goes through pay_table_part, whether it settles the whole table
// at once or one share of a split. The database owns the numbers — what the
// table owes, what was already paid in this sitting and whether the tip was
// already charged — so closing this window halfway through a split and opening
// it again picks up exactly where it was.
function CobrarModal({ table, state, staffId, onClose }) {
  const [method, setMethod] = useState("Efectivo");
  const [tip, setTip] = useState(!!table.tipAccepted);
  const [split, setSplit] = useState(false);
  const [parts, setParts] = useState(2);
  const [custom, setCustom] = useState("");
  const [status, setStatus] = useState(null);
  const [lines, setLines] = useState([]);
  // Dividir por plato: lo que queda por cobrar de cada línea y lo que se va marcando para este pago.
  const [itemRows, setItemRows] = useState([]);
  const [pick, setPick] = useState({});
  const [mode, setMode] = useState("equal");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  // Receipt state, separate from the charge: the money is already in by the
  // time this starts, so nothing here may make the payment look failed.
  // null = nothing to show · {status:"emitiendo"} · {status:"emitida",folio}
  // · {status:"error",error}
  const [boleta, setBoleta] = useState(null);
  const [boletaTicket, setBoletaTicket] = useState(null);
  const [pdfErr, setPdfErr] = useState("");
  const authToken = state.authToken;
  const cajaAbierta = state.cashSession.status === "abierta";
  const title = table.label || `Mesa ${table.tableNumber ?? table.id}`;

  const load = async () => {
    try {
      const [rows, orders, byItem] = await Promise.all([
        supaRpc("table_bill_status", { p_table_id: table.id }, authToken),
        supaGet(`orders?restaurant_id=eq.${getRestaurantId()}&table_id=eq.${table.id}&paid_at=is.null&status=neq.cancelled&select=id,order_items(dish_name,qty,unit_price)&order=created_at.asc`, authToken),
        // Si esta función falla, el cobro normal y por partes iguales siguen funcionando.
        supaRpc("table_items_status", { p_table_id: table.id }, authToken).catch(() => []),
      ]);
      setItemRows(Array.isArray(byItem) ? byItem : []);
      const s = Array.isArray(rows) ? rows[0] : rows;
      setStatus({ bill: s?.bill || 0, paid: s?.paid || 0, remaining: s?.remaining || 0, tipPaid: s?.tip_paid || 0 });
      if (Array.isArray(orders)) {
        setLines(orders.flatMap((o) => (o.order_items || []).map((i, idx) => ({
          key: `${o.id}-${idx}`, dish: i.dish_name, qty: i.qty, price: i.unit_price || 0,
        }))));
      }
    } catch (e) {
      setErr(e.message.slice(0, 160));
      setStatus((prev) => prev || { bill: 0, paid: 0, remaining: 0, tipPaid: 0 });
    }
  };
  useEffect(() => { load(); }, [table.id]);

  if (done) return (
    <div className="modal-backdrop">
      <div className="modal" style={{ textAlign: "center", padding: "40px 24px" }}>
        <div style={{ fontSize: 52, marginBottom: 12 }}>✓</div>
        <h2 style={{ margin: "0 0 8px" }}>{title} cobrada</h2>
        <p style={{ color: "var(--muted)", margin: 0 }}>{money(done.amount)} · {done.method}</p>
        {boleta?.status === "emitiendo" && (
          <p style={{ color: "var(--muted)", margin: "16px 0 0", fontSize: 14 }}>Emitiendo boleta…</p>
        )}
        {boleta?.status === "emitida" && (
          <div style={{ margin: "16px 0 0" }}>
            <p style={{ margin: "0 0 10px", fontWeight: 700 }}>Boleta N° {boleta.folio ?? "—"}</p>
            <button className="btn ghost" onClick={async () => { setPdfErr(""); const e = await viewBoletaPdf(authToken, boletaTicket); if (e) setPdfErr(e); }}>Ver boleta</button>
            {pdfErr && <p style={{ color: "var(--red2)", fontSize: 13, margin: "10px 0 0" }}>{pdfErr}</p>}
          </div>
        )}
        {boleta?.status === "error" && (
          <p style={{ color: "var(--red2)", fontSize: 13, lineHeight: 1.5, margin: "16px 0 0" }}>
            No se pudo emitir la boleta: {boleta.error}. La puedes reintentar desde Caja → Boletas del día.
          </p>
        )}
        {boleta && (
          <button className="btn primary" style={{ marginTop: 18, minWidth: 140 }} onClick={onClose}>Listo</button>
        )}
      </div>
    </div>
  );

  if (!status) return (
    <div className="modal-backdrop">
      <div className="modal" style={{ textAlign: "center", padding: "40px 24px" }}>
        <p style={{ color: "var(--muted)", margin: 0 }}>Cargando cuenta...</p>
      </div>
    </div>
  );

  const { bill, paid, remaining, tipPaid } = status;
  // The tip is charged once per table, on the first payment — never per share,
  // or a four-way split would collect it four times.
  const tipAlready = tipPaid > 0;
  const tipAmt = Math.round(bill * 0.1);
  const tipNow = tip && !tipAlready ? tipAmt : 0;
  // Shares are sized from the whole bill rather than from what's left, so the
  // third payment of a three-way split is still a third. The last share takes
  // whatever remains, which absorbs the rounding.
  const share = Math.floor(bill / Math.max(1, parts));
  const suggested = remaining < share * 2 ? remaining : share;
  // Por plato: lo ya cobrado por plato, y si se puede (no se mezcla con pagos por monto).
  const itemPaid = itemRows.reduce((a, r) => a + (r.paid_qty || 0) * (r.unit_price || 0), 0);
  const canItems = itemRows.length > 0 && paid <= itemPaid;
  const canEqual = itemPaid === 0;
  const effMode = !canItems ? "equal" : !canEqual ? "items" : mode;
  const pickedUnits = itemRows.reduce((a, r) => a + (pick[r.order_item_id] || 0), 0);
  const leftUnits = itemRows.reduce((a, r) => a + (r.left_qty || 0), 0);
  const pickedSum = itemRows.reduce((a, r) => a + (pick[r.order_item_id] || 0) * (r.unit_price || 0), 0);
  // Igual que la base: si se marca todo lo que queda, este pago salda el resto de la cuenta.
  const pickedAmount = pickedUnits > 0 && pickedUnits >= leftUnits ? remaining : Math.min(pickedSum, remaining);
  const byItemMode = split && effMode === "items";
  const amount = byItemMode ? pickedAmount : split ? (custom !== "" ? Math.round(Number(custom)) || 0 : suggested) : remaining;
  const chargeNow = amount + tipNow;
  const canCharge = cajaAbierta && remaining > 0 && !busy && (!byItemMode || pickedUnits > 0);

  const handleCharge = async () => {
    if (byItemMode && pickedUnits <= 0) return setErr("Marca al menos un plato");
    if (!amount || amount <= 0) return setErr("Monto inválido");
    if (amount > remaining) return setErr(`No puede superar lo que falta (${money(remaining)})`);
    setBusy(true); setErr("");
    try {
      const r = byItemMode
        ? await state.payTableItems(table.id, itemRows.filter((x) => pick[x.order_item_id] > 0).map((x) => ({ id: x.order_item_id, qty: pick[x.order_item_id] })), tipNow, method, staffId)
        : await state.payTablePart(table.id, amount, tipNow, method, staffId);
      setCustom(""); setPick({});
      if (r.settled) {
        setDone({ amount: chargeNow, method });
        if (r.ticket_id) {
          // Outside the critical path: the charge is done and shown as done;
          // the receipt follows, and only a result worth reading keeps the
          // window open.
          setBoletaTicket(r.ticket_id);
          setBoleta({ status: "emitiendo" });
          const d = await dteCall(authToken, "emitir", { ticket_id: r.ticket_id });
          if (d.resultado === "emitida" || d.resultado === "ya_emitida") setBoleta({ status: "emitida", folio: d.folio });
          else if (d.resultado === "omitida") { setBoleta(null); setTimeout(onClose, 1800); }
          else setBoleta({ status: "error", error: d.error || "error desconocido" });
        } else {
          setTimeout(onClose, 1800);
        }
      } else {
        await load();
      }
    } catch (e) { setErr(e.message.slice(0, 160)); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="panel-head">
          <div><h2>Cobrar {title}</h2><p style={{ margin: "4px 0 0", color: "var(--muted)" }}>{table.zone} · {table.guests || 0} clientes</p></div>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
        </div>

        {!cajaAbierta && (
          <div style={{ background: "rgba(239,68,68,.12)", border: "1px solid rgba(239,68,68,.3)", borderRadius: 12, padding: "10px 14px", margin: "12px 0 0", fontSize: 13 }}>
            La caja está cerrada. Ábrela en la pestaña <b>Caja</b> antes de cobrar.
          </div>
        )}

        {lines.length > 0 ? (
          <div style={{ margin: "12px 0" }}>
            {lines.map((item) => (
              <div key={item.key} className="receipt-row"><span>{item.qty}× {item.dish}</span><span>{money(item.price * item.qty)}</span></div>
            ))}
          </div>
        ) : bill > 0 ? (
          <div className="receipt-row" style={{ margin: "12px 0" }}><span>Consumo mesa</span><span>{money(bill)}</span></div>
        ) : (
          <p style={{ color: "var(--muted)", margin: "12px 0" }}>Esta mesa no tiene nada pendiente por cobrar.</p>
        )}
        <div className="dash" />

        <div style={{ margin: "14px 0" }}>
          <b style={{ fontSize: 13, color: "var(--muted)" }}>PROPINA</b>
          {tipAlready ? (
            <div className="receipt-row" style={{ marginTop: 8 }}><span>Ya cobrada en un pago anterior</span><b>{money(tipPaid)}</b></div>
          ) : (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className={`btn ${tip ? "primary" : "ghost"}`} onClick={() => setTip(true)}>+ {money(tipAmt)} (10%)</button>
              <button className={`btn ${!tip ? "primary" : "ghost"}`} onClick={() => setTip(false)}>Sin propina</button>
            </div>
          )}
        </div>

        <div style={{ margin: "14px 0" }}>
          <b style={{ fontSize: 13, color: "var(--muted)" }}>MÉTODO DE PAGO</b>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            {["Efectivo", "Tarjeta", "Transferencia"].map((m) => (
              <button key={m} className={`btn ${method === m ? "primary" : "ghost"}`} onClick={() => setMethod(m)}>{m}</button>
            ))}
          </div>
        </div>
        <div className="dash" />

        <div className="receipt-row receipt-total" style={{ fontSize: 20, margin: "14px 0" }}>
          <span>Total</span><b>{money(bill + (tipAlready ? tipPaid : tipNow))}</b>
        </div>

        {paid > 0 && (
          <div style={{ background: "rgba(52,211,153,.10)", border: "1px solid rgba(52,211,153,.28)", borderRadius: 14, padding: "12px 14px", margin: "0 0 12px" }}>
            <div className="receipt-row" style={{ color: "var(--text)", margin: 0 }}><span>Pagado</span><b style={{ color: "var(--green)" }}>{money(paid)}</b></div>
            <div className="receipt-row receipt-total" style={{ color: "var(--text)", margin: "6px 0 0" }}><span>Falta</span><b>{money(remaining)}</b></div>
          </div>
        )}

        <button className="btn ghost" style={{ width: "100%", marginBottom: 10 }} onClick={() => { setSplit(!split); setCustom(""); setErr(""); }}>
          {split ? "Cobrar todo junto" : "Dividir la cuenta"}
        </button>

        {split && (
          <div className="config-card" style={{ marginBottom: 12 }}>
            {canItems && (
              <div role="tablist" aria-label="Cómo dividir" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                <button role="tab" aria-selected={effMode === "equal"} disabled={!canEqual} className={`btn ${effMode === "equal" ? "primary" : "ghost"}`} style={{ flex: 1, minHeight: 44, opacity: canEqual ? 1 : .45 }} onClick={() => { setMode("equal"); setErr(""); }}>Partes iguales</button>
                <button role="tab" aria-selected={effMode === "items"} className={`btn ${effMode === "items" ? "primary" : "ghost"}`} style={{ flex: 1, minHeight: 44 }} onClick={() => { setMode("items"); setErr(""); }}>Por plato</button>
              </div>
            )}
            {effMode === "items" ? (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <b style={{ fontSize: 13, color: "var(--muted)" }}>MARCA LO QUE PAGA ESTA PERSONA</b>
                  {leftUnits > 0 && <button className="btn ghost" style={{ fontSize: 12, padding: "6px 10px" }} onClick={() => setPick(Object.fromEntries(itemRows.filter((r) => r.left_qty > 0).map((r) => [r.order_item_id, r.left_qty])))}>Todo lo que queda</button>}
                </div>
                <div style={{ marginTop: 8 }}>
                  {itemRows.map((r) => {
                    const n = pick[r.order_item_id] || 0;
                    const gone = r.left_qty <= 0;
                    const set = (v) => { setErr(""); setPick((p0) => ({ ...p0, [r.order_item_id]: Math.max(0, Math.min(r.left_qty, v)) })); };
                    return (
                      <div key={r.order_item_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--line)", opacity: gone ? .45 : 1 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>{r.dish_name}</div>
                          <div style={{ color: "var(--muted)", fontSize: 12 }}>
                            {money(r.unit_price)} c/u{r.paid_qty > 0 ? ` · ${gone ? "pagado" : `quedan ${r.left_qty} de ${r.qty}`}` : r.qty > 1 ? ` · ${r.qty} unidades` : ""}
                          </div>
                        </div>
                        {gone ? <span style={{ color: "var(--green)", fontSize: 13, fontWeight: 700 }}>✓ Pagado</span> : (
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <button className="btn ghost" aria-label={`Quitar uno de ${r.dish_name}`} disabled={n <= 0} style={{ width: 44, height: 44, padding: 0, fontSize: 20 }} onClick={() => set(n - 1)}>−</button>
                            <b aria-live="polite" style={{ minWidth: 22, textAlign: "center", fontSize: 16 }}>{n}</b>
                            <button className="btn ghost" aria-label={`Agregar uno de ${r.dish_name}`} disabled={n >= r.left_qty} style={{ width: 44, height: 44, padding: 0, fontSize: 20 }} onClick={() => set(n + 1)}>+</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="receipt-row receipt-total" style={{ margin: "12px 0 0" }}><span>Esta persona paga</span><b>{money(pickedAmount)}</b></div>
                <p style={{ color: "var(--dim)", fontSize: 12, lineHeight: 1.5, margin: "10px 0 0" }}>
                  Para un plato que comparten varios, usa «Partes iguales» o cobra un monto. Cada persona paga con su método; la propina se cobra una sola vez, en el primer pago. Se emite una sola boleta por mesa, al pagar la última parte.
                </p>
              </div>
            ) : (
              <>
                <b style={{ fontSize: 13, color: "var(--muted)" }}>DIVIDIR EN</b>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  {[2, 3, 4, 5].map((n) => (
                    <button key={n} className={`btn ${parts === n ? "primary" : "ghost"}`} onClick={() => { setParts(n); setCustom(""); }}>{n}</button>
                  ))}
                </div>
                <div className="field" style={{ marginTop: 12 }}>
                  <label>Monto de este pago {custom === "" && <span style={{ color: "var(--dim)", fontWeight: 400 }}>(sugerido {money(suggested)})</span>}</label>
                  <input className="input" type="number" min="1" max={remaining} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={String(suggested)} />
                </div>
                <p style={{ color: "var(--dim)", fontSize: 12, lineHeight: 1.5, margin: "10px 0 0" }}>
                  Cada pago se registra por separado con su método. La propina se cobra una sola vez, en el primer pago. La mesa se libera sola cuando esté todo pagado.
                </p>
              </>
            )}
          </div>
        )}

        {err && <p style={{ color: "var(--red2)", fontSize: 13, margin: "0 0 10px" }}>{err}</p>}

        {/* Fijo al borde inferior del cuadro: con una lista larga de platos el botón no queda escondido. */}
        <div style={{ position: "sticky", bottom: -18, margin: "0 -18px -18px", padding: "10px 18px 18px", background: "var(--surface-solid)", borderTop: "1px solid var(--line)", borderRadius: "0 0 26px 26px" }}>
          <button className="btn primary" style={{ width: "100%", padding: "15px 0", fontSize: 16 }} onClick={handleCharge} disabled={!canCharge}>
            {busy ? "Cobrando..." : `Cobrar ${money(chargeNow)} · ${method}`}
          </button>
          {tipNow > 0 && <p style={{ color: "var(--dim)", fontSize: 12, textAlign: "center", margin: "8px 0 0" }}>Incluye {money(tipNow)} de propina</p>}
        </div>
      </div>
    </div>
  );
}

function TablesView({ role, staffId, state, onGoToQr }) {
  const isAdmin = role === "admin";
  // Caja isn't assigned to tables the way a waiter is — their job is charging
  // whichever table asks, so they need the same full floor view as admin,
  // not just the ones nobody has claimed yet.
  const seesAllTables = isAdmin || role === "caja";
  const canClaimTables = role === "camarero";
  const [selectedTable, setSelectedTable] = useState(null);
  // undefined = cerrado, null = mostrador (sin mesa), objeto = esa mesa
  const [orderFor, setOrderFor] = useState(undefined);
  const [chargeTable, setChargeTable] = useState(null);
  // A waiter sees the tables they already hold plus any table nobody has claimed,
  // so they can pick one up from their phone the moment a call comes in.
  const mine = state.tables.filter((t) => t.waiterId === staffId);
  const free = state.tables.filter((t) => !t.waiterId);
  const visible = seesAllTables ? state.tables : [...mine, ...free];
  const waiters = state.staffList.filter((s) => s.role === "camarero");

  if (state.tables.length === 0) return <div className="grid"><div className="panel">
    <div className="panel-head"><h2>{seesAllTables ? "Mapa de mesas" : "Mesas"}</h2>{isAdmin && onGoToQr && <button className="btn primary" onClick={onGoToQr}>+ Agregar mesas y QR</button>}</div>
    <p style={{ color: "var(--muted)", textAlign: "center", padding: "28px 0", lineHeight: 1.6 }}>
      Aún no hay mesas configuradas.<br />
      {isAdmin ? 'Usa el botón "Agregar mesas y QR" para crear mesas y descargar sus códigos QR.' : "Pide al administrador que configure las mesas."}
    </p>
  </div></div>;

  return <div className="grid"><div className="panel">
    <div className="panel-head">
      <h2>{seesAllTables ? "Mapa de mesas" : "Mesas"}</h2>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span className="badge">{seesAllTables ? `${visible.length} mesas` : `${mine.length} mías · ${free.length} libres`}</span>
        {seesAllTables && <button className="btn primary" style={{ fontSize: 12, padding: "7px 12px" }} onClick={() => setOrderFor(null)}>Venta de mostrador</button>}
        {isAdmin && onGoToQr && <button className="btn ghost" style={{ fontSize: 12, padding: "7px 12px" }} onClick={onGoToQr}>QR</button>}
      </div>
    </div>
    <div className="table-grid">{visible.map((t) => {
      const isMine = t.waiterId === staffId;
      const unclaimed = !t.waiterId;
      return <div className="table-card" key={t.id} style={isMine ? { borderColor: "rgba(247,211,123,.4)" } : {}}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
          <h3>{t.label}</h3>
          <span className={`badge ${statusBadge(t.status)}`}>{t.status}</span>
        </div>
        <div className="meta"><span>{t.zone}</span><span>{t.guests} pax</span></div>
        <div className="meta"><span>Camarero</span><b>{t.waiterId ? getStaff(t.waiterId).name : "Sin asignar"}</b></div>
        {seesAllTables && <div className="meta"><span>Cuenta</span><b>{money(t.bill)}</b></div>}
        <div className="tip-box" style={{ marginTop: 10 }}>
          <small style={{ color: "var(--muted)" }}>Propina 10%</small>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
            <b>{t.tipAccepted ? "Aceptada" : "No agregada"}</b><span>{money(t.tipAmount)}</span>
          </div>
        </div>
        {isAdmin && <div className="field" style={{ marginTop: 10 }}>
          <label>Asignar camarero</label>
          <select className="input" value={t.waiterId || ""} onChange={(e) => state.assignWaiter(t.id, e.target.value)}>
            <option value="">Sin asignar</option>
            {waiters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>}
        <div className="table-actions">
          {canClaimTables && unclaimed
            ? <button className="btn primary" onClick={() => state.assignWaiter(t.id, staffId)}>Tomar mesa</button>
            : <button className="btn primary" onClick={() => setSelectedTable(t)}>Atender</button>}
          {canClaimTables && isMine
            ? <button className="btn ghost" onClick={() => state.assignWaiter(t.id, null)}>Soltar</button>
            : <button className="btn ghost" onClick={() => setSelectedTable(t)}>Ver ficha</button>}
          <button className="btn ghost" style={{ gridColumn: "1/-1" }} onClick={() => setOrderFor(t)}>Tomar pedido</button>
        </div>
      </div>;
    })}</div>
  </div>
  {selectedTable && <TableDrawer table={selectedTable} role={role} staffId={staffId} state={state} onClose={() => setSelectedTable(null)} />}
  {orderFor !== undefined && <TakeOrderModal table={orderFor} state={state} onClose={() => setOrderFor(undefined)} onCharge={seesAllTables ? (id) => { const t = state.tables.find((x) => x.id === id); if (t) { setOrderFor(undefined); setChargeTable(t); } } : null} />}
  {chargeTable && <CobrarModal table={state.tables.find((x) => x.id === chargeTable.id) || chargeTable} state={state} staffId={staffId} onClose={() => setChargeTable(null)} />}
  </div>;
}

// The review QR used to be a CSS stripe pattern — it looked like a QR on
// screen and scanned as nothing at all on paper. This renders the real thing
// from the restaurant's Google link, and renders nothing when there is no link
// to encode rather than printing a square that leads nowhere.
function ReviewQr({ url, size = 78 }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    if (!canvasRef.current || !url) return;
    QRCode.toCanvas(canvasRef.current, url, {
      width: size * 2, margin: 1,
      color: { dark: "#000000", light: "#ffffff" },
    }).catch(() => {});
  }, [url, size]);
  if (!url) return null;
  return <>
    <canvas ref={canvasRef} style={{ width: size, height: size, display: "block", margin: "12px auto 4px", background: "#fff" }} />
    <div className="center muted2">Escanea para reseña Google</div>
  </>;
}

// Any identity line the restaurant has not filled in is left off the receipt
// rather than printed as a placeholder.
function ReceiptIdentity({ info }) {
  const contact = [info.phone, info.website].filter(Boolean).join(" · ");
  return <div className="center muted2">
    {info.legalName && <>{info.legalName}<br /></>}
    {info.rut && <>RUT {info.rut}<br /></>}
    {info.address && <>{info.address}<br /></>}
    {contact}
  </div>;
}

function TableReceipt({ table, waiter }) {
  const info = getRestaurantInfo();
  const subtotal = table.bill;
  const tip = table.tipAmount || 0;
  const total = subtotal + tip;
  return <div className="receipt-wrap"><div className="receipt"><h3>{info.name || "—"}</h3><ReceiptIdentity info={info} /><div className="dash" /><div className="center"><b>PRE-CUENTA MESA {table.id}</b><br /><span className="muted2">{new Date().toLocaleString("es-CL", { hour:"2-digit", minute:"2-digit", day:"2-digit", month:"2-digit", year:"numeric" })}</span></div><div className="dash" /><div className="receipt-row"><span>Consumo mesa</span><b>{money(subtotal)}</b></div><div className="receipt-row"><span>Propina 10%</span><b>{tip ? money(tip) : "No agregada"}</b></div><div className="receipt-row"><span>Documento no tributario</span><b>No es boleta</b></div><div className="dash" /><div className="receipt-row receipt-total"><span>TOTAL</span><b>{money(total)}</b></div><div className="receipt-row"><span>Atendió</span><b>{waiter.name}</b></div><ReviewQr url={info.googleReviewUrl} /><div className="dash" /><div className="center muted2">Gracias por visitar HOLU · Vuelve pronto</div></div></div>;
}

function TakeOrderModal({ table, state, onClose, onCharge }) {
  const isCounter = !table;
  const dishes = state.menuItems.filter((d) => d.available !== false);
  const cats = ["Todos", ...Array.from(new Set(dishes.map((d) => d.category).filter(Boolean)))];
  const [cat, setCat] = useState("Todos");
  const [q, setQ] = useState("");
  const [cart, setCart] = useState({});
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const needle = q.trim().toLowerCase();
  const list = dishes.filter((d) => (cat === "Todos" || d.category === cat) && `${d.dish} ${d.description || ""}`.toLowerCase().includes(needle));
  const lines = Object.values(cart);
  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const count = lines.reduce((sum, l) => sum + l.qty, 0);
  const add = (d) => setCart((c) => ({ ...c, [d.id]: { id: d.id, dish: d.dish, price: d.price, qty: Math.min(50, (c[d.id]?.qty || 0) + 1), note: c[d.id]?.note || "" } }));
  const sub = (id) => setCart((c) => { const n = { ...c }; if (!n[id]) return n; if (n[id].qty <= 1) delete n[id]; else n[id] = { ...n[id], qty: n[id].qty - 1 }; return n; });
  const setNote = (id, v) => setCart((c) => ({ ...c, [id]: { ...c[id], note: v } }));
  const send = async () => {
    if (!lines.length || sending) return;
    setSending(true); setErr("");
    try { setDone(await state.createStaffOrder(table ? table.id : null, lines, notes.trim())); }
    catch (e) { setErr(`No se pudo enviar el pedido: ${String(e.message).slice(0, 140)}`); }
    finally { setSending(false); }
  };
  const reset = () => { setCart({}); setNotes(""); setDone(null); setErr(""); };
  const title = isCounter ? "Venta de mostrador" : `Nuevo pedido · ${table.label}`;

  return <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ width: "min(820px,100%)", display: "flex", flexDirection: "column", overflow: "hidden", maxHeight: "92dvh", paddingBottom: 0 }}>
    <div className="panel-head">
      <div><h2>{title}</h2><p style={{ margin: "4px 0 0" }}>{isCounter ? "Cliente sin mesa: arma el pedido, envíalo a cocina y cóbralo." : "Para clientes que no usan el QR. El precio lo calcula el sistema."}</p></div>
      <button className="btn ghost" onClick={onClose}>Cerrar</button>
    </div>
    {done ? <div style={{ textAlign: "center", padding: "26px 8px" }}>
      <div style={{ fontSize: 44, color: "var(--green)" }}>✓</div>
      <h3 style={{ margin: "6px 0" }}>Pedido enviado a cocina</h3>
      <p style={{ color: "var(--muted)", margin: 0 }}>{done.order_id} · {done.table_label} · {money(done.total)}</p>
      <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 18 }}>
        {isCounter && onCharge && <button className="btn primary" onClick={() => onCharge(done.table_id)}>Cobrar ahora</button>}
        <button className={`btn ${isCounter && onCharge ? "ghost" : "primary"}`} onClick={reset}>Tomar otro pedido</button>
        <button className="btn ghost" onClick={onClose}>Listo</button>
      </div>
    </div> : <>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 2 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "4px 0 10px" }}>
        <input className="input" style={{ flex: "1 1 180px" }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar plato…" aria-label="Buscar plato" />
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {cats.map((c) => <button key={c} className={`btn ${cat === c ? "primary" : "ghost"}`} style={{ padding: "7px 12px", fontSize: 12 }} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="list" style={{ maxHeight: "30dvh", overflowY: "auto" }}>
        {dishes.length === 0 && <p style={{ color: "var(--muted)", textAlign: "center", padding: 18 }}>La carta está vacía. Agrega platos en la pestaña Carta.</p>}
        {dishes.length > 0 && list.length === 0 && <p style={{ color: "var(--muted)", textAlign: "center", padding: 18 }}>Ningún plato coincide.</p>}
        {list.map((d) => <div className="row" key={d.id} style={{ gridTemplateColumns: "1fr auto" }}>
          <div className="row-main"><b>{d.dish}{d.stock === "Agotado" && <span className="badge red" style={{ marginLeft: 8 }}>Agotado</span>}</b><small>{money(d.price)}{d.category ? ` · ${d.category}` : ""}</small></div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {cart[d.id] && <><button className="btn ghost" aria-label={`Quitar uno de ${d.dish}`} style={{ padding: "8px 14px" }} onClick={() => sub(d.id)}>−</button><b style={{ minWidth: 18, textAlign: "center" }}>{cart[d.id].qty}</b></>}
            <button className="btn primary" aria-label={`Agregar ${d.dish}`} style={{ padding: "8px 14px" }} onClick={() => add(d)}>+</button>
          </div>
        </div>)}
      </div>
      <div className="panel" style={{ boxShadow: "none", marginTop: 12 }}>
        <h2 style={{ margin: "0 0 8px" }}>Pedido</h2>
        {lines.length === 0 ? <p style={{ color: "var(--muted)", margin: 0 }}>Aún no hay platos. Toca + para agregarlos.</p> : <div className="list">
          {lines.map((l) => <div className="row" key={l.id} style={{ gridTemplateColumns: "1fr auto" }}>
            <div className="row-main"><b>{l.qty} × {l.dish}</b>
              <input className="input" style={{ marginTop: 6 }} maxLength={120} value={l.note} onChange={(e) => setNote(l.id, e.target.value)} placeholder="Nota para cocina: sin cebolla, punto de la carne…" aria-label={`Nota para ${l.dish}`} /></div>
            <strong>{money(l.price * l.qty)}</strong>
          </div>)}
        </div>}
        <div className="field" style={{ marginTop: 10 }}><label>Nota general (opcional)</label><input className="input" maxLength={200} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej: traer todo junto, cliente con apuro…" /></div>
      </div>
      </div>
      <div style={{ flex: "none", padding: "12px 0 16px", borderTop: "1px solid var(--line)", background: "var(--surface-solid)" }}>
        {err && <p style={{ color: "var(--red2)", margin: "0 0 10px", fontSize: 13, lineHeight: 1.5 }}>{err}</p>}
        <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ fontSize: 18 }}>Total {money(total)}</strong>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn ghost" onClick={onClose}>Cancelar</button>
            <button className="btn primary" disabled={!lines.length || sending} onClick={send}>{sending ? "Enviando…" : `Enviar a cocina${count ? ` · ${count}` : ""}`}</button>
          </div>
        </div>
      </div>
    </>}
  </div></div>;
}

function TableDrawer({ table, role, state, staffId, onClose }) {
  const liveTable = state.tables.find((t) => t.id === table.id) || table;
  const [showReceipt, setShowReceipt] = useState(false);
  const [cobrarOpen, setCobrarOpen] = useState(false);
  const waiter = getStaff(liveTable.waiterId);
  const tableOrders = state.orders.filter((o)=>o.table === liveTable.id);
  const tableMessages = state.messages.filter((m)=>m.table === liveTable.id);
  const suggestedTip = Math.round(liveTable.bill * 0.1);
  const total = liveTable.bill + liveTable.tipAmount;
  const generateReceipt = () => setShowReceipt(true);
  return <aside className="drawer-lite"><div className="panel-head"><div><h2>Ficha Mesa {liveTable.id}</h2><p style={{margin:"4px 0 0"}}>Token QR {liveTable.qrToken} · {liveTable.zone}</p></div><button className="btn ghost" onClick={onClose}>Cerrar</button></div><div className="list"><div className="row"><span className={`badge ${statusBadge(liveTable.status)}`}>{liveTable.status}</span><div className="row-main"><b>{liveTable.guests} clientes</b><small>Camarero: {waiter.name}</small></div><strong>{money(liveTable.bill)}</strong></div><div className="tip-box"><b>Propina sugerida 10%</b><p style={{margin:"6px 0",color:"var(--muted)"}}>El cliente decide si desea agregarla. Debe quedar registrado para cierre diario/semanal/mensual.</p><div className="receipt-row" style={{color:"var(--text)"}}><span>Subtotal mesa</span><b>{money(liveTable.bill)}</b></div><div className="receipt-row" style={{color:"var(--text)"}}><span>Propina 10%</span><b>{liveTable.tipAccepted ? money(liveTable.tipAmount) : `${money(suggestedTip)} sugerida`}</b></div><div className="receipt-row receipt-total" style={{color:"var(--text)"}}><span>Total cobro</span><b>{money(total)}</b></div><div className="tip-actions"><button className="btn primary" onClick={()=>state.setTableTip(liveTable.id, true)}>Agregar 10%</button><button className="btn ghost" onClick={()=>state.setTableTip(liveTable.id, false)}>Sin propina</button></div><small style={{display:"block",color:"var(--muted)",marginTop:10}}>Estado: {liveTable.tipAccepted ? "propina aceptada y registrada" : "sin propina registrada"}</small></div><div className="panel" style={{boxShadow:"none"}}><h2>Pedidos</h2>{tableOrders.map((o)=><p key={o.id} style={{color:"var(--muted)"}}><b>{o.id}</b> · {o.status} · {o.items.map(i=>`${i.qty}× ${i.dish}`).join(", ")}</p>)}</div><div className="panel" style={{boxShadow:"none"}}><h2>Mensajes del cliente</h2>{tableMessages.map((m)=><blockquote key={m.id} style={{background:"rgba(var(--surface-rgb),.05)",borderRadius:14,padding:"10px 12px",color:"#eadfd4"}}>{m.text}</blockquote>)}</div>{liveTable.bill > 0 && <button className="btn primary" style={{width:"100%",padding:"14px 0",fontSize:15,background:"linear-gradient(135deg,var(--gold),var(--gold2))",color:"#160f02",marginBottom:8}} onClick={()=>setCobrarOpen(true)}>Cobrar mesa · {money(total)}</button>}{(role === "admin" || role === "caja") && <button className="btn ghost" style={{width:"100%"}} onClick={generateReceipt}>Imprimir pre-cuenta</button>}{showReceipt && <div className="modal-backdrop"><div className="modal"><div className="panel-head"><div><h2>Boleta generada</h2><p style={{margin:"4px 0 0"}}>Mesa {liveTable.id} · Total {money(total)}</p></div><button className="btn ghost" onClick={()=>setShowReceipt(false)}>Cerrar</button></div><TableReceipt table={liveTable} waiter={waiter} /><div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:14}}><button className="btn ghost" onClick={()=>setShowReceipt(false)}>Volver</button><button className="btn primary" onClick={()=>window.print()}>Imprimir boleta</button></div></div></div>}{cobrarOpen && <CobrarModal table={liveTable} state={state} staffId={staffId} onClose={()=>setCobrarOpen(false)} />}</div></aside>;
}

function OrdersView({ role, staffId, state }) {
  const visible = state.orders.filter((o) => role === "admin" || o.waiterId === staffId);
  return <div className="grid"><div className="panel"><div className="panel-head"><h2>Estado de platos y pedidos</h2><span className="badge blue">{visible.length} activos</span></div><div className="list">{visible.map((o)=><OrderDetail key={o.id} order={o} state={state} role={role} staffId={staffId} />)}</div></div></div>;
}

function OrderRow({ order, state }) {
  return <div className="row"><span className={`badge ${statusBadge(order.status)}`}>Mesa {order.table}</span><div className="row-main"><b>{order.id} · {order.status}</b><small>{order.items.map((i)=>`${i.qty}× ${i.dish}`).join(" · ")} · Camarero: {getStaff(order.waiterId).name}</small></div><button className="btn ghost" onClick={()=>state.updateOrderStatus(order.id, "Servido")}>Marcar servido</button></div>;
}

// Voiding needs a reason on the record, so it asks for one instead of a plain
// confirm. The quick options cover what actually happens on a floor; anything
// else can be typed.
function CancelOrderModal({ order, state, staffId, onClose }) {
  const REASONS = ["Cliente se arrepintió", "Error al tomar el pedido", "Plato sin stock", "Demora excesiva", "Otro"];
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const confirm = async () => {
    const finalReason = reason === "Otro" ? detail.trim() : reason;
    if (!finalReason) return setErr("Escribe el motivo");
    setSaving(true); setErr("");
    try {
      await state.cancelOrder(order.id, finalReason, staffId);
      onClose();
    } catch (e) {
      setErr(e.message.slice(0, 160));
      setSaving(false);
    }
  };

  return <div className="modal-backdrop"><div className="modal" style={{ width: "min(460px,100%)" }}>
    <div className="panel-head">
      <div><h2>Anular pedido</h2><p style={{ margin: "4px 0 0" }}>{order.id} · Mesa {order.table} · {money(order.items.reduce((s, i) => s + i.price * i.qty, 0))}</p></div>
      <button className="btn ghost" onClick={onClose}>Cerrar</button>
    </div>
    <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.6, margin: "0 0 14px" }}>
      Se descuenta de la cuenta de la mesa y los insumos vuelven al inventario. Queda registrado quién anuló y por qué.
    </p>
    <div className="field"><label>Motivo</label>
      <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
        {REASONS.map((r) => <option key={r}>{r}</option>)}
      </select>
    </div>
    {reason === "Otro" && <div className="field" style={{ marginTop: 10 }}><label>Detalle</label>
      <input className="input" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Describe el motivo" autoFocus />
    </div>}
    {err && <p style={{ color: "var(--red2)", fontSize: 13, margin: "10px 0 0" }}>{err}</p>}
    <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 16 }}>
      <button className="btn ghost" onClick={onClose}>Volver</button>
      <button className="btn danger" onClick={confirm} disabled={saving}>{saving ? "Anulando..." : "Anular pedido"}</button>
    </div>
  </div></div>;
}

function OrderDetail({ order, state, role, staffId }) {
  const [cancelling, setCancelling] = useState(false);
  const progress = order.status.includes("Recibido") ? 25 : order.status.includes("Preparando") ? 55 : order.status.includes("Listo") ? 90 : order.status.includes("Servido") ? 100 : 40;
  return <div className="panel" style={{boxShadow:"none"}}><div className="panel-head"><div><h2 style={{fontSize:24}}>{order.id} · Mesa {order.table}</h2><p style={{margin:"5px 0 0"}}>Canal: {order.channel} · Camarero: {getStaff(order.waiterId).name}</p></div><span className={`badge ${statusBadge(order.priority)}`}>{order.priority}</span></div><div className="progress"><span style={{width:`${progress}%`}} /></div><div className="dish-lines">{order.items.map((item, idx)=><div className="dish-line" key={`${order.id}-${idx}`}><span>{item.qty}× {item.dish}</span><b>{item.status}</b></div>)}</div><p>{order.notes}</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn ghost" onClick={()=>state.updateOrderStatus(order.id,"Preparando")}>Preparando</button><button className="btn ghost" onClick={()=>state.updateOrderStatus(order.id,"Listo para servir")}>Listo</button><button className="btn primary" onClick={()=>state.updateOrderStatus(order.id,"Servido")}>Servido</button>{(role === "admin" || role === "caja") && <button className="btn danger" onClick={()=>setCancelling(true)}>Anular</button>}</div>{cancelling && <CancelOrderModal order={order} state={state} staffId={staffId} onClose={()=>setCancelling(false)} />}</div>;
}

function CallsView({ role, staffId, state }) {
  const visible = state.calls.filter((c) => role === "admin" || c.waiterId === staffId);
  const cobro = visible.filter((c) => c.type === "Cuenta" || c.type === "Solicita cobro");
  const mesa = visible.filter((c) => c.source === "mesa" && c.type !== "Cuenta" && c.type !== "Solicita cobro");
  const cocina = visible.filter((c) => c.source === "cocina");
  const actor = getStaff(staffId).name;
  return <div className="grid">
    {cobro.length > 0 && <div className="panel" style={{border:"1px solid rgba(247,211,123,.35)",background:"linear-gradient(145deg,rgba(247,211,123,.10),rgba(var(--surface-rgb),.025))"}}><div className="panel-head"><h2>Solicitudes de cobro</h2><span className="badge" style={{background:"linear-gradient(135deg,var(--gold),var(--gold2))",color:"#171006"}}>{cobro.length}</span></div><div className="list">{cobro.map((c)=><CallRow key={c.id} call={c} state={state} actor={actor} staffId={staffId}/>)}</div></div>}
    <div className="two">
      <div className="panel"><div className="panel-head"><h2>Llamados de mesa</h2><span className="badge">Cliente QR</span></div><div className="list">{mesa.length ? mesa.map((c)=><CallRow key={c.id} call={c} state={state} actor={actor}/>) : <div style={{color:"var(--dim)",fontSize:13,padding:"8px 0"}}>Sin llamados activos.</div>}</div></div>
      <div className="panel"><div className="panel-head"><h2>Llamados de cocina</h2><span className="badge red">Cocina</span></div><div className="list">{cocina.length ? cocina.map((c)=><CallRow key={c.id} call={c} state={state} actor={actor}/>) : <div style={{color:"var(--dim)",fontSize:13,padding:"8px 0"}}>Sin llamados activos.</div>}</div></div>
    </div>
  </div>;
}

function CallRow({ call, state, actor, staffId }) {
  const [cobrarOpen, setCobrarOpen] = useState(false);
  const [attended, setAttended] = useState(false);
  const isCobro = call.type === "Cuenta" || call.type === "Solicita cobro";
  const table = isCobro ? state.tables.find((t) => t.id === call.table) : null;
  const isResuelto = attended || call.status === "Resuelto";

  const handleAtender = async () => {
    setAttended(true);
    await state.attendCall(call.id, actor);
  };

  return (
    <>
      <div className="row">
        <span className={`badge ${statusBadge(call.priority)}`}>Mesa {call.table}</span>
        <div className="row-main">
          <b>{call.type}</b>
          <small>{call.text} · {call.age} · {getStaff(call.waiterId).name}</small>
          <small style={{ color: isResuelto ? "var(--green, #4caf50)" : "var(--muted)" }}>
            {isResuelto ? "✓ Resuelto" : call.status}
          </small>
        </div>
        {!isResuelto && (
          isCobro && table
            ? <button className="btn primary" style={{ background: "linear-gradient(135deg,var(--gold),var(--gold2))", color: "#160f02" }} onClick={() => setCobrarOpen(true)}>Cobrar</button>
            : <button className="btn primary" onClick={handleAtender}>Atender</button>
        )}
      </div>
      {cobrarOpen && table && (
        <CobrarModal table={table} state={state} staffId={staffId} onClose={() => setCobrarOpen(false)} />
      )}
    </>
  );
}

function MessagesView({ role, staffId, state }) {
  const visible = state.messages.filter((m) => role === "admin" || m.waiterId === staffId);
  const actor = getStaff(staffId).name;
  return <div className="grid"><div className="panel"><div className="panel-head"><h2>Lo que el cliente escribe o pide</h2><span className="badge purple">Colaboración</span></div><p>Admin puede colaborar cuando un camarero está ocupado. Cada resolución queda asociada al usuario que la atiende.</p><div className="three">{visible.map((m)=><MessageCard key={m.id} msg={m} state={state} actor={actor} />)}</div></div></div>;
}

function MessageCard({ msg, state, actor, compact = false }) {
  return <article className={`message-card ${msg.status === "urgente" ? "urgent" : ""}`}><div className="message-top"><div><b>Mesa {msg.table}</b><small style={{display:"block",color:"var(--muted)",marginTop:4}}>{msg.type} · {msg.time} · {getStaff(msg.waiterId).name}</small></div><span className={`badge ${msg.status === "urgente" ? "red" : msg.status === "resuelto" ? "green" : ""}`}>{msg.status}</span></div><blockquote>{msg.text}</blockquote>{!compact && <div style={{display:"flex",gap:8,marginTop:12}}><button className="btn primary" onClick={()=>state.resolveMessage(msg.id, actor)}>Responder/Resolver</button><button className="btn ghost">Asignar</button></div>}</article>;
}

// Kitchen reads and writes the same shared order state as the table app, the
// cashier and the waiters, so a status change is visible everywhere at once.
function KitchenView({ state }) {
  const orders = state.orders;
  const advance = (id, nextUiStatus) => state.updateOrderStatus(id, nextUiStatus);

  const columns = {
    received: orders.filter((o) => o.status.includes("Recibido")),
    preparing: orders.filter((o) => o.status.includes("Preparando") || o.status.includes("Cocina")),
    ready: orders.filter((o) => o.status.includes("Listo")),
    delivered: orders.filter((o) => o.status.includes("Servido")),
  };
  const nextStatus = { received: "Preparando", preparing: "Listo para servir", ready: "Servido" };
  const readyCount = columns.ready.length;

  return (
    <div className="grid">
      {readyCount > 0 && (
        <div style={{ background: "linear-gradient(135deg,rgba(52,211,153,.18),rgba(52,211,153,.06))", border: "1px solid rgba(52,211,153,.35)", borderRadius: 18, padding: "14px 18px", marginBottom: 14, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 26 }}>🔔</span>
          <div><b style={{ color: "#34d399", fontSize: 16 }}>{readyCount} plato{readyCount > 1 ? "s" : ""} listo{readyCount > 1 ? "s" : ""} para servir</b><div style={{ color: "#bfae9d", fontSize: 13, marginTop: 2 }}>Avisar al camarero para llevar a la mesa</div></div>
        </div>
      )}
      <div className="panel">
        <div className="panel-head"><div><h2>Pantalla cocina</h2><p style={{ margin: "4px 0 0" }}>Mismo flujo que ven mesa, caja y camareros</p></div><span className="badge red">LIVE</span></div>
        <div className="kitchen-board">
          {Object.entries(KITCHEN_COLUMNS).map(([key, label]) => (
            <div className="kitchen-col" key={key}>
              <div className="panel-head"><h2 style={{ fontSize: 22 }}>{label}</h2><span className={`badge ${key === "ready" && columns[key].length ? "green" : ""}`}>{columns[key].length}</span></div>
              {columns[key].length === 0 && <div style={{ color: "var(--dim)", fontSize: 13, marginTop: 8, textAlign: "center" }}>Sin pedidos</div>}
              {columns[key].map((o) => (
                <div className="kitchen-ticket" key={o.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <h4>{o.id}</h4>
                    <span style={{ color: "var(--gold2)", fontWeight: 900, fontSize: 18 }}>Mesa {o.table}</span>
                  </div>
                  <div className="dish-lines" style={{ margin: "8px 0" }}>
                    {o.items.map((i, idx) => <div className="dish-line" key={idx}><span>{i.qty}× {i.dish}</span></div>)}
                  </div>
                  {o.notes && <p style={{ color: "var(--gold2)", fontSize: 12, margin: "6px 0", background: "rgba(217,164,65,.1)", borderRadius: 8, padding: "4px 8px" }}>📝 {o.notes}</p>}
                  {nextStatus[key] && (
                    <button className="btn primary" style={{ width: "100%", marginTop: 10 }} onClick={() => advance(o.id, nextStatus[key])}>
                      {nextStatus[key]}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CashCloseReport({ session, userId }) {
  const user = getStaff(userId || session.currentUser);
  return <div className="close-report"><h2>Cierre de caja</h2><div className="muted2">{[getRestaurantInfo().legalName, getRestaurantInfo().rut && `RUT ${getRestaurantInfo().rut}`].filter(Boolean).join(" · ")}<br />Turno {session.activeTurn} · Responsable {user.name}<br />Apertura {session.openedAt} · Cierre {session.closedAt || "pendiente"}</div><div className="report-grid"><div className="report-box"><span>Fondo inicial</span><b>{money(session.openingCash)}</b></div><div className="report-box"><span>Efectivo</span><b>{money(session.cash)}</b></div><div className="report-box"><span>Tarjeta</span><b>{money(session.card)}</b></div><div className="report-box"><span>Transferencia</span><b>{money(session.transfer)}</b></div><div className="report-box"><span>Propinas</span><b>{money(session.tips)}</b></div><div className="report-box"><span>Gastos</span><b>{money(session.expenses)}</b></div><div className="report-box"><span>Efectivo esperado</span><b>{money(session.expected)}</b></div><div className="report-box"><span>Efectivo contado</span><b>{money(session.counted)}</b></div><div className="report-box"><span>Diferencia</span><b>{money(session.difference)}</b></div></div><h3>Historial del turno</h3>{session.history.slice(0,6).map((h,idx)=><div className="receipt-row" key={idx}><span>{h.time} · {getStaff(h.userId).name}</span><b>{h.action}</b></div>)}<div className="signature-line">Firma responsable: {user.name}</div></div>;
}

function CashClosingView({ state, staffId, role }) {
  const [reportOpen, setReportOpen] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [turn, setTurn] = useState(state.cashSession.activeTurn);
  const [openErr, setOpenErr] = useState("");
  const [openingCash, setOpeningCash] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const session = state.cashSession;
  const diffOk = session.difference === 0;
  // The count only means something once the drawer was actually counted at
  // closing time; before that there is nothing to call "cuadrado".
  const counted = session.status === "cerrada" && !!session.closedAt;
  const closeShift = async () => {
    if (countedCash === "" || Number(countedCash) < 0) {
      alert("Cuenta el efectivo del cajón e ingrésalo antes de cerrar la caja.");
      return;
    }
    if (!window.confirm(`¿Cerrar la caja con ${money(Number(countedCash))} de efectivo contado?`)) return;
    try {
      await state.closeCash(staffId, Number(countedCash));
      setCountedCash("");
    } catch (e) { alert(e.message); }
  };
  const responsible = getStaff(session.currentUser);
  const whatsappText = encodeURIComponent(`Cierre de caja ${getRestaurantInfo().name}
Turno: ${session.activeTurn}
Responsable: ${responsible.name}
Efectivo: ${money(session.cash)}
Tarjeta: ${money(session.card)}
Transferencia: ${money(session.transfer)}
Propinas: ${money(session.tips)}
Efectivo esperado: ${money(session.expected)}
Efectivo contado: ${money(session.counted)}
Diferencia: ${money(session.difference)}`);
  const whatsappUrl = `https://wa.me/?text=${whatsappText}`;
  const downloadReport = () => {
    const text = `CIERRE DE CAJA - ${getRestaurantInfo().name}
Turno: ${session.activeTurn}
Responsable: ${responsible.name}
Estado: ${session.status}
Efectivo: ${money(session.cash)}
Tarjeta: ${money(session.card)}
Transferencia: ${money(session.transfer)}
Propinas: ${money(session.tips)}
Gastos: ${money(session.expenses)}
Efectivo esperado: ${money(session.expected)}
Efectivo contado: ${money(session.counted)}
Diferencia: ${money(session.difference)}`;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cierre-caja-${session.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return <div className="grid"><div className="shift-banner"><div><h2 style={{margin:0,fontFamily:"Playfair Display",fontSize:30}}>Caja {session.status}</h2><p style={{margin:"6px 0 0",color:"var(--muted)"}}>Turno {session.activeTurn} · Responsable actual: {responsible.name} · Apertura {session.openedAt}</p></div><div className="shift-actions">{session.status !== "abierta"
      ? <><input className="input" style={{width:150}} type="number" min="0" placeholder="Fondo inicial" value={openingCash} onChange={(e)=>setOpeningCash(e.target.value)} /><button className="btn primary" onClick={async()=>{ setOpenErr(""); try { await state.openCash(staffId, Number(openingCash)||0, turn); } catch (e) { setOpenErr(`No se pudo abrir la caja: ${String(e.message).slice(0,120)}`); } }}>Abrir caja</button>{openErr && <small style={{color:"var(--red2)",flexBasis:"100%"}}>{openErr}</small>}</>
      : <><button className="btn ghost" onClick={()=>state.closeTurn(staffId)}>Cerrar turno</button><input className="input" style={{width:150}} type="number" min="0" placeholder="Efectivo contado" value={countedCash} onChange={(e)=>setCountedCash(e.target.value)} /><button className="btn danger" onClick={closeShift}>Cerrar caja</button></>}</div></div><div className="panel"><div className="panel-head"><div><h2>Cambio de turno</h2><p style={{margin:"4px 0 0"}}>Cada acción queda asociada al usuario responsable.</p></div><span className={`badge ${session.status === "abierta" ? "green" : "red"}`}>{session.status}</span></div><div className="form-grid"><div className="field"><label>Turno activo</label><select className="input" value={turn} onChange={(e)=>setTurn(e.target.value)}><option>Día</option><option>Noche</option><option>Full</option></select></div><div className="field"><label>Responsable</label><select className="input" value={staffId} disabled><option>{getStaff(staffId).name}</option></select></div></div><button className="btn primary" style={{marginTop:12}} onClick={()=>state.changeTurn(staffId, turn)}>Cambiar turno</button></div><ExpenseRegister state={state} staffId={staffId} /><div className="panel"><div className="panel-head"><div><h2>Cierre de caja</h2><p style={{margin:"4px 0 0"}}>Control diario de ventas, propinas y diferencias de caja.</p></div><span className={`badge ${!counted ? "blue" : diffOk ? "green" : "red"}`}>{!counted ? "Turno en curso" : diffOk ? "Cuadrado" : "Diferencia"}</span></div><div className="cash-grid"><div className="cash-card"><span>Efectivo</span><strong>{money(session.cash)}</strong></div><div className="cash-card"><span>Tarjeta</span><strong>{money(session.card)}</strong></div><div className="cash-card"><span>Transferencia</span><strong>{money(session.transfer)}</strong></div><div className="cash-card"><span>Propinas</span><strong>{money(session.tips)}</strong></div><div className="cash-card"><span>Gastos</span><strong>{money(session.expenses)}</strong></div></div></div><div className="two"><div className="panel"><div className="panel-head"><h2>Resumen final</h2><span className="badge blue">Caja</span></div><div className="list"><div className="row"><span className="badge">Esperado</span><div className="row-main"><b>Efectivo esperado</b><small>Fondo inicial + cobros y propinas en efectivo − gastos. Tarjeta y transferencia no pasan por el cajón.</small></div><strong>{money(session.expected)}</strong></div><div className="row"><span className="badge green">Contado</span><div className="row-main"><b>Efectivo contado</b><small>Conteo físico del cajón al cerrar</small></div><strong>{money(session.counted)}</strong></div><div className="row"><span className={`badge ${diffOk ? "green" : "red"}`}>Diferencia</span><div className="row-main"><b>Ajuste</b><small>Debe ser 0 para cierre correcto</small></div><strong>{money(session.difference)}</strong></div></div><div style={{display:"flex",gap:10,marginTop:14,flexWrap:"wrap"}}><button className="btn primary" onClick={()=>setReportOpen(true)}>Ver cierre</button><button className="btn ghost" onClick={()=>window.print()}>Imprimir</button><button className="btn ghost" onClick={downloadReport}>Descargar</button><button className="btn ghost" onClick={()=>setWhatsappOpen(true)}>WhatsApp</button></div></div><div className="panel"><div className="panel-head"><h2>Propinas registradas</h2><span className="badge">10%</span></div><div className="list">{state.tables.filter((t)=>t.bill > 0).map((t)=><div className="row" key={t.id}><span className={`badge ${t.tipAccepted ? "green" : "red"}`}>Mesa {t.id}</span><div className="row-main"><b>{getStaff(t.waiterId).name}</b><small>{t.tipAccepted ? "Cliente aceptó propina" : "Cliente rechazó propina"}</small></div><strong>{money(t.tipAmount)}</strong></div>)}</div></div></div><BoletasDelDia authToken={state.authToken} isAdmin={role === "admin"} /><div className="panel"><div className="panel-head"><h2>Historial de caja/turno</h2><span className="badge purple">Auditoría</span></div><div className="list">{session.history.map((h,idx)=><div className="row" key={idx}><span className="badge">{h.time}</span><div className="row-main"><b>{h.action}</b><small>{h.detail}</small></div><strong>{getStaff(h.userId).name}</strong></div>)}</div></div>{reportOpen && <div className="modal-backdrop"><div className="modal"><div className="panel-head"><h2>Reporte de cierre</h2><button className="btn ghost" onClick={()=>setReportOpen(false)}>Cerrar</button></div><CashCloseReport session={session} userId={staffId} /><div style={{display:"flex",gap:10,justifyContent:"flex-end",marginTop:14}}><button className="btn ghost" onClick={downloadReport}>Descargar</button><button className="btn ghost" onClick={()=>setWhatsappOpen(true)}>WhatsApp</button><button className="btn primary" onClick={()=>window.print()}>Imprimir</button></div></div></div>}{whatsappOpen && <div className="modal-backdrop"><div className="modal"><div className="panel-head"><h2>Enviar cierre por WhatsApp</h2><button className="btn ghost" onClick={()=>setWhatsappOpen(false)}>Cerrar</button></div><div className="whatsapp-card"><b>Mensaje listo para enviar</b><p style={{color:"var(--muted)",lineHeight:1.5}}>Se enviará resumen del cierre, responsable, métodos de pago, propinas y diferencia.</p><a className="btn primary" style={{display:"inline-block",textDecoration:"none"}} href={whatsappUrl} target="_blank" rel="noreferrer">Abrir WhatsApp</a></div></div></div>}</div>;
}

function ExpenseRegister({ state, staffId }) {
  const [form, setForm] = useState({ type: "Caja", detail: "", amount: "", userId: staffId });
  const submit = async () => {
    if (!form.detail.trim() || !Number(form.amount)) return alert("Detalle y monto son requeridos");
    try {
      await state.addExpense({ ...form, amount: Number(form.amount), userId: staffId });
      setForm({ type: "Caja", detail: "", amount: "", userId: staffId });
    } catch (e) { alert(e.message); }
  };
  return <div className="panel"><div className="panel-head"><div><h2>Gastos del turno</h2><p style={{margin:"4px 0 0"}}>Todo gasto queda asociado al usuario responsable y afecta cierre de caja.</p></div><span className="badge red">Egresos</span></div><div className="form-grid"><div className="field"><label>Tipo</label><select className="input" value={form.type} onChange={(e)=>setForm({...form,type:e.target.value})}><option>Caja</option><option>Proveedor</option><option>Emergencia</option><option>Operativo</option></select></div><div className="field"><label>Monto</label><input className="input" type="number" value={form.amount} onChange={(e)=>setForm({...form,amount:e.target.value})} /></div><div className="field" style={{gridColumn:"1/-1"}}><label>Detalle</label><input className="input" value={form.detail} onChange={(e)=>setForm({...form,detail:e.target.value})} placeholder="Ej: compra hielo, reposición pan..." /></div></div><button className="btn primary" style={{marginTop:12}} onClick={submit}>Registrar gasto</button><div className="list" style={{marginTop:14}}>{state.expenses.map((e)=><div className="row" key={e.id}><span className="badge red">{e.type}</span><div className="row-main"><b>{e.detail}</b><small>{e.time} · {getStaff(e.userId).name}</small></div><strong>{money(e.amount)}</strong></div>)}</div></div>;
}

const PERIOD_LABELS = { day: "Día", month: "Mes", year: "Año" };
const EMPTY_SUMMARY = { sales: 0, tips: 0, tickets: 0, avgTicket: 0 };

function SalesView({ authToken }) {
  const [period, setPeriod] = useState("day");
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [dishes, setDishes] = useState([]);
  const [voided, setVoided] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  // Voids are the reason the audit columns exist; the owner has to be able to
  // actually see them, otherwise recording who voided what changes nothing.
  useEffect(() => {
    let cancelled = false;
    const since = period === "year" ? "365" : period === "month" ? "30" : "1";
    const from = new Date(Date.now() - Number(since) * 86400000).toISOString();
    supaGet(`orders?restaurant_id=eq.${getRestaurantId()}&status=eq.cancelled&cancelled_at=gte.${from}&select=id,table_id,total,cancel_reason,cancelled_at,cancelled_by&order=cancelled_at.desc&limit=50`, authToken)
      .then((rows) => { if (!cancelled && Array.isArray(rows)) setVoided(rows); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [period, authToken]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr("");
    Promise.all([
      supaRpc("sales_summary", { p_period: period }, authToken),
      supaRpc("dish_sales", { p_period: period }, authToken),
    ])
      .then(([summaryRows, dishRows]) => {
        if (cancelled) return;
        const s = Array.isArray(summaryRows) ? summaryRows[0] : summaryRows;
        setSummary(s ? { sales: s.sales || 0, tips: s.tips || 0, tickets: s.tickets || 0, avgTicket: s.avg_ticket || 0 } : EMPTY_SUMMARY);
        setDishes(Array.isArray(dishRows) ? dishRows : []);
      })
      .catch((e) => { if (!cancelled) setErr(e.message.slice(0, 160)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [period, authToken]);

  const current = { label: PERIOD_LABELS[period], ...summary };
  const total = dishes.reduce((s, d) => s + Number(d.revenue || 0), 0);
  const max = Math.max(1, ...dishes.map((d) => Number(d.revenue || 0)));
  const topDish = dishes[0] || null;
  const lowStock = dishes.filter((d) => d.stock_status === "Bajo").length;

  if (loading) return <div className="panel"><p style={{ color: "var(--muted)", textAlign: "center", padding: "32px 0" }}>Cargando ventas...</p></div>;
  if (err) return <div className="panel"><p style={{ color: "var(--red2)", textAlign: "center", padding: "32px 0" }}>No se pudieron cargar las ventas: {err}</p></div>;
  return <div className="grid"><div className="panel"><div className="panel-head"><div><h2>Ventas por periodo</h2><p style={{margin:"4px 0 0"}}>Calculado sobre pedidos ya cobrados. La propina va aparte, tomada del cierre de caja.</p></div><div className="period-switch">{Object.entries(PERIOD_LABELS).map(([key,label])=><button key={key} className={period===key?"on":""} onClick={()=>setPeriod(key)}>{label}</button>)}</div></div><div className="sales-split"><div className="sales-mini"><span>Ventas {current.label.toLowerCase()}</span><strong>{money(current.sales)}</strong></div><div className="sales-mini"><span>Propina</span><strong>{money(current.tips)}</strong></div><div className="sales-mini"><span>Tickets</span><strong>{current.tickets}</strong></div><div className="sales-mini"><span>Ticket promedio</span><strong>{money(current.avgTicket)}</strong></div></div></div><div className="kpis"><div className="kpi"><span>Ventas platos</span><strong>{money(total)}</strong><small>Suma del detalle por plato</small></div><div className="kpi"><span>Plato top</span><strong>{topDish ? topDish.sold : 0}</strong><small>{topDish ? topDish.dish_name : "Sin ventas aún"}</small></div><div className="kpi"><span>Propina registrada</span><strong>{money(current.tips)}</strong><small>Separada de ventas</small></div><div className="kpi"><span>Stock bajo</span><strong>{lowStock}</strong><small>Revisar cocina</small></div></div>{dishes.length === 0 ? <div className="panel"><div className="panel-head"><h2>Registro de ventas por plato</h2></div><p style={{color:"var(--muted)",textAlign:"center",padding:"28px 0"}}>Todavía no hay pedidos cobrados en este periodo. Cuando cobres la primera mesa, aparecerán aquí.</p></div> : <><div className="panel"><div className="panel-head"><h2>Registro de ventas por plato</h2><span className="badge green">Admin</span></div><div className="chart">{dishes.map((d)=><div className="bar" key={d.menu_item_id}><b>{d.dish_name}</b><div className="bar-track"><div className="bar-fill" style={{width:`${Math.max(8, Number(d.revenue) / max * 100)}%`}} /></div><span className="price">{money(d.revenue)}</span></div>)}</div></div><div className="panel"><div className="panel-head"><h2>Detalle de platos</h2></div><div className="list">{dishes.map((d)=><div className="row" key={d.menu_item_id}><span className={`badge ${d.stock_status === "Bajo" ? "red" : "green"}`}>{d.stock_status}</span><div className="row-main"><b>{d.dish_name}</b><small>{d.category} · vendidos: {d.sold} · prep promedio: {d.avg_prep} min</small></div><strong>{money(d.revenue)}</strong></div>)}</div></div></>}{voided.length > 0 && <div className="panel"><div className="panel-head"><div><h2>Pedidos anulados</h2><p style={{margin:"4px 0 0"}}>No cuentan como venta. Revisa los que no tengan una explicación clara.</p></div><span className="badge red">{voided.length}</span></div><div className="list">{voided.map((o)=><div className="row" key={o.id}><span className="badge red">Mesa {o.table_id ?? "—"}</span><div className="row-main"><b>{o.cancel_reason || "Sin motivo"}</b><small>{o.id} · {getStaff(o.cancelled_by).name} · {timeAgo(o.cancelled_at)}</small></div><strong>{money(o.total)}</strong></div>)}</div></div>}</div>;
}

// Links a dish to what it consumes. Without this the inventory only ever moved
// when someone retyped a number, so the low-stock warnings meant nothing; with
// it, a sale deducts the ingredients on its own (the deduction itself happens
// in a database trigger, so it works for orders arriving from the QR table and
// the kiosk too, not just ones placed here).
function RecipeEditor({ state, items }) {
  const authToken = state.authToken;
  const [recipes, setRecipes] = useState([]);
  const [dishId, setDishId] = useState("");
  const [invId, setInvId] = useState("");
  const [qty, setQty] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const rows = await supaFetch(`recipe_items?restaurant_id=eq.${getRestaurantId()}&select=id,menu_item_id,inventory_id,qty_per_unit`, {}, authToken);
      if (Array.isArray(rows)) setRecipes(rows);
    } catch (e) { console.error("[holu recipes] fetch:", e.message); }
  };
  useEffect(() => { load(); }, []);

  const dishName = (id) => state.menuItems.find((d) => d.id === id)?.dish || id;
  const invItem = (id) => items.find((i) => i.id === id);

  const add = async () => {
    if (!dishId || !invId) return setErr("Elige un plato y un insumo");
    const n = Number(qty);
    if (!n || n <= 0) return setErr("La cantidad debe ser mayor a cero");
    setSaving(true); setErr("");
    try {
      await supaFetch(`recipe_items`, {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: JSON.stringify({ restaurant_id: getRestaurantId(), menu_item_id: dishId, inventory_id: invId, qty_per_unit: n }),
      }, authToken);
      setQty(""); await load();
    } catch (e) { setErr(`No se pudo guardar: ${e.message.slice(0, 120)}`); }
    finally { setSaving(false); }
  };

  const remove = async (id) => {
    try {
      await supaFetch(`recipe_items?id=eq.${id}`, { method: "DELETE", prefer: "return=minimal" }, authToken);
      setRecipes((rows) => rows.filter((r) => r.id !== id));
    } catch (e) { console.error("[holu recipes] delete:", e.message); }
  };

  const byDish = recipes.reduce((acc, r) => { (acc[r.menu_item_id] ||= []).push(r); return acc; }, {});
  const dishesWithoutRecipe = state.menuItems.filter((d) => !byDish[d.id]);

  return <div className="panel">
    <div className="panel-head">
      <div><h2>Recetas</h2><p style={{ margin: "4px 0 0" }}>Cuánto consume cada plato. Con esto el stock baja solo al vender.</p></div>
      <span className="badge">{recipes.length} enlaces</span>
    </div>

    {items.length === 0
      ? <p style={{ color: "var(--muted)", textAlign: "center", padding: "22px 0" }}>Agrega ingredientes al inventario primero.</p>
      : <>
        <div className="form-grid" style={{ gridTemplateColumns: "1.4fr 1.4fr .8fr auto", alignItems: "end", gap: 8 }}>
          <div className="field"><label>Plato</label>
            <select className="input" value={dishId} onChange={(e) => setDishId(e.target.value)}>
              <option value="">Elegir plato…</option>
              {state.menuItems.map((d) => <option key={d.id} value={d.id}>{d.dish}</option>)}
            </select>
          </div>
          <div className="field"><label>Insumo</label>
            <select className="input" value={invId} onChange={(e) => setInvId(e.target.value)}>
              <option value="">Elegir insumo…</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
            </select>
          </div>
          <div className="field"><label>Cantidad{invId ? ` (${invItem(invId)?.unit || ""})` : ""}</label>
            <input className="input" type="number" min="0" step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0.25" />
          </div>
          <button className="btn primary" onClick={add} disabled={saving}>{saving ? "..." : "Enlazar"}</button>
        </div>
        {err && <p style={{ color: "var(--red2)", margin: "8px 0 0", fontSize: 13 }}>{err}</p>}

        <div className="list" style={{ marginTop: 14 }}>
          {Object.entries(byDish).map(([id, rows]) => <div className="row" key={id} style={{ gridTemplateColumns: "1fr" }}>
            <div>
              <b>{dishName(id)}</b>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {rows.map((r) => <span key={r.id} className="badge" style={{ display: "inline-flex", gap: 8 }}>
                  {invItem(r.inventory_id)?.name || r.inventory_id}: {r.qty_per_unit} {invItem(r.inventory_id)?.unit || ""}
                  <button onClick={() => remove(r.id)} style={{ background: "none", border: 0, color: "var(--red2)", cursor: "pointer", fontWeight: 900 }} aria-label="Quitar">×</button>
                </span>)}
              </div>
            </div>
          </div>)}
          {recipes.length === 0 && <p style={{ color: "var(--dim)", textAlign: "center", padding: "16px 0", fontSize: 13 }}>Ningún plato tiene receta todavía. El stock no bajará solo hasta que enlaces al menos uno.</p>}
        </div>

        {dishesWithoutRecipe.length > 0 && recipes.length > 0 && (
          <p style={{ color: "var(--dim)", fontSize: 12, marginTop: 10, lineHeight: 1.5 }}>
            {dishesWithoutRecipe.length} plato{dishesWithoutRecipe.length === 1 ? "" : "s"} sin receta: su venta no descuenta stock.
          </p>
        )}
      </>}
  </div>;
}

function InventoryView({ state }) {
  const authToken = state.authToken;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const EMPTY_FORM = { name: "", category: "Ingrediente", stock: "", unit: "kg", min_stock: "", cost_price: "" };
  const [form, setForm] = useState(EMPTY_FORM);

  const fetchItems = async () => {
    try {
      const rows = await supaFetch(`inventory?restaurant_id=eq.${getRestaurantId()}&order=name.asc`, {}, authToken);
      if (Array.isArray(rows)) setItems(rows);
    } catch (e) {
      console.error("[holu inventory] fetch:", e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchItems(); }, []);

  const minOf = (item) => item.min_stock ?? item.min ?? 0;
  const isLow = (item) => Number(item.stock) <= Number(minOf(item));

  const saveNew = async () => {
    if (!form.name.trim()) return setErr("Nombre requerido");
    setSaving(true); setErr("");
    try {
      await supaFetch(`inventory`, {
        method: "POST",
        body: JSON.stringify({
          restaurant_id: getRestaurantId(),
          name: form.name.trim(),
          category: form.category,
          stock: Number(form.stock) || 0,
          unit: form.unit || "unidades",
          min_stock: Number(form.min_stock) || 0,
          cost_price: Number(form.cost_price) || 0,
        }),
      }, authToken);
      setAdding(false);
      setForm(EMPTY_FORM);
      await fetchItems();
    } catch (e) {
      setErr(e.message.slice(0, 160));
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (item) => {
    setSaving(true);
    try {
      await supaFetch(`inventory?id=eq.${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: item.name,
          category: item.category,
          stock: Number(item.stock) || 0,
          unit: item.unit,
          min_stock: Number(minOf(item)) || 0,
          cost_price: Number(item.cost_price) || 0,
        }),
      }, authToken);
      setEditingId(null);
      await fetchItems();
    } catch (e) {
      console.error("[holu inventory] patch:", e.message);
    } finally {
      setSaving(false);
    }
  };

  const deleteItem = async (id, name) => {
    if (!window.confirm(`¿Eliminar "${name}"?`)) return;
    try {
      await supaFetch(`inventory?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", prefer: "return=minimal" }, authToken);
      setItems((rows) => rows.filter((r) => r.id !== id));
    } catch (e) {
      console.error("[holu inventory] delete:", e.message);
    }
  };

  const updateField = (id, key, value) => {
    setItems((rows) => rows.map((r) => r.id === id ? { ...r, [key]: value } : r));
  };

  const low = items.filter(isLow);
  const CATEGORIES = ["Ingrediente", "Carne", "Pescado", "Vegetal", "Lácteo", "Bar", "Postre", "Limpieza", "Otro"];
  const UNITS = ["kg", "g", "litros", "ml", "unidades", "botellas", "cajas", "porciones"];

  return (
    <div className="grid">
      <div className="kpis">
        <div className="kpi"><span>Ingredientes</span><strong>{items.length}</strong><small>En inventario</small></div>
        <div className="kpi"><span>Stock bajo</span><strong>{low.length}</strong><small>Bajo mínimo</small></div>
        <div className="kpi"><span>Costo promedio</span><strong>{items.length ? money(Math.round(items.reduce((s, i) => s + (Number(i.cost_price) || 0), 0) / items.length)) : "—"}</strong><small>Por ítem</small></div>
        <div className="kpi"><span>Actualización</span><strong>Live</strong><small>Supabase</small></div>
      </div>
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Inventario</h2>
            <p style={{ margin: "4px 0 0" }}>Ingredientes con precio de costo. Agrega, edita o elimina lo que necesites.</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {low.length > 0 && <span className="badge red">{low.length} bajo</span>}
            <button className="btn primary" onClick={() => { setAdding(true); setErr(""); }}>+ Agregar</button>
          </div>
        </div>

        {adding && (
          <div className="config-card" style={{ marginBottom: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontFamily: "'Playfair Display',serif" }}>Nuevo ingrediente</h3>
            <div className="form-grid">
              <div className="field" style={{ gridColumn: "1/-1" }}>
                <label>Nombre</label>
                <input className="input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Ej: Pasta fresca" autoFocus />
              </div>
              <div className="field">
                <label>Categoría</label>
                <select className="input" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Unidad</label>
                <select className="input" value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}>
                  {UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Stock actual</label>
                <input className="input" type="number" min="0" value={form.stock} onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))} placeholder="0" />
              </div>
              <div className="field">
                <label>Stock mínimo</label>
                <input className="input" type="number" min="0" value={form.min_stock} onChange={(e) => setForm((f) => ({ ...f, min_stock: e.target.value }))} placeholder="0" />
              </div>
              <div className="field" style={{ gridColumn: "1/-1" }}>
                <label>Precio costo (por unidad)</label>
                <input className="input" type="number" min="0" value={form.cost_price} onChange={(e) => setForm((f) => ({ ...f, cost_price: e.target.value }))} placeholder="0" />
              </div>
            </div>
            {err && <p style={{ color: "var(--red2)", margin: "8px 0 0", fontSize: 13 }}>{err}</p>}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button className="btn primary" onClick={saveNew} disabled={saving}>{saving ? "Guardando..." : "Guardar"}</button>
              <button className="btn ghost" onClick={() => { setAdding(false); setErr(""); setForm(EMPTY_FORM); }}>Cancelar</button>
            </div>
          </div>
        )}

        {loading && <p style={{ color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>Cargando inventario...</p>}
        {!loading && items.length === 0 && !adding && (
          <p style={{ color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>Sin ingredientes. Usa "+ Agregar" para crear el primero.</p>
        )}

        <div className="list">
          {items.map((item) => {
            const low = isLow(item);
            const editing = editingId === item.id;
            if (editing) {
              return (
                <div key={item.id} className="config-card" style={{ marginBottom: 10 }}>
                  <div className="form-grid">
                    <div className="field" style={{ gridColumn: "1/-1" }}>
                      <label>Nombre</label>
                      <input className="input" value={item.name} onChange={(e) => updateField(item.id, "name", e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Categoría</label>
                      <select className="input" value={item.category || "Ingrediente"} onChange={(e) => updateField(item.id, "category", e.target.value)}>
                        {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Unidad</label>
                      <select className="input" value={item.unit || "unidades"} onChange={(e) => updateField(item.id, "unit", e.target.value)}>
                        {UNITS.map((u) => <option key={u}>{u}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Stock actual</label>
                      <input className="input" type="number" min="0" value={item.stock ?? ""} onChange={(e) => updateField(item.id, "stock", e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Stock mínimo</label>
                      <input className="input" type="number" min="0" value={minOf(item)} onChange={(e) => updateField(item.id, "min_stock", e.target.value)} />
                    </div>
                    <div className="field" style={{ gridColumn: "1/-1" }}>
                      <label>Precio costo (por unidad)</label>
                      <input className="input" type="number" min="0" value={item.cost_price ?? ""} onChange={(e) => updateField(item.id, "cost_price", e.target.value)} />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <button className="btn primary" onClick={() => saveEdit(item)} disabled={saving}>{saving ? "Guardando..." : "Guardar"}</button>
                    <button className="btn ghost" onClick={() => { setEditingId(null); fetchItems(); }}>Cancelar</button>
                  </div>
                </div>
              );
            }
            return (
              <div className={`row ${low ? "inventory-low" : ""}`} key={item.id}>
                <span className={`badge ${low ? "red" : "green"}`}>{low ? "Bajo" : "OK"}</span>
                <div className="row-main">
                  <b>{item.name}</b>
                  <small>{item.category} · stock: {item.stock} {item.unit} · mínimo: {minOf(item)} {item.unit}</small>
                  <small style={{ color: "var(--gold2)" }}>Costo: {money(item.cost_price || 0)} / {item.unit}</small>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn ghost" onClick={() => setEditingId(item.id)}>Editar</button>
                  <button className="btn danger" onClick={() => deleteItem(item.id, item.name)}>Eliminar</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <RecipeEditor state={state} items={items} />
    </div>
  );
}

function QRCard({ q, onToggle, onRegenerate, onDelete }) {
  const canvasRef = useRef(null);
  const qrUrl = `${MESA_URL || window.location.origin}/?qr=${q.token}`;

  useEffect(() => {
    if (!canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, qrUrl, {
      width: 200, margin: 2,
      color: { dark: "#000000", light: "#ffffff" },
    }).catch(() => {});
  }, [qrUrl]);

  const downloadPng = () => {
    const a = document.createElement("a");
    a.download = `qr-mesa-${q.table}.png`;
    a.href = canvasRef.current.toDataURL("image/png");
    a.click();
  };

  const printQr = () => {
    const dataUrl = canvasRef.current.toDataURL("image/png");
    const win = window.open("", "_blank");
    win.document.write(`<!DOCTYPE html><html><head><title>QR Mesa ${q.table}</title>
      <style>body{margin:0;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;background:#fff;color:#111}
      h2{margin:0 0 4px;font-size:22px}p{margin:4px 0;font-size:12px;color:#555}img{width:240px;height:240px;margin:16px 0}
      .url{font-size:11px;word-break:break-all;max-width:260px;text-align:center;color:#333}</style></head>
      <body><h2>Mesa ${q.table}</h2><p>${q.zone}</p><img src="${dataUrl}" /><p class="url">${qrUrl}</p>
      <script>window.onload=()=>{window.print()}<\/script></body></html>`);
    win.document.close();
  };

  return (
    <div className="qr-card-admin">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>Mesa {q.table}</h3>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span className={`badge ${q.active ? "green" : "red"}`}>{q.active ? "Activo" : "Inactivo"}</span>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", background: "#fff", borderRadius: 14, padding: 10, margin: "0 0 12px" }}>
        <canvas ref={canvasRef} style={{ borderRadius: 8 }} />
      </div>
      <div className="meta" style={{ marginBottom: 4 }}><span>Zona</span><b>{q.zone}</b></div>
      <div className="meta" style={{ marginBottom: 4 }}><span>Token</span><b style={{ fontSize: 11, letterSpacing: ".06em" }}>{q.token}</b></div>
      <p style={{ color: "var(--muted)", fontSize: 11, wordBreak: "break-all", margin: "0 0 12px", lineHeight: 1.4 }}>{qrUrl}</p>
      <div style={{ display: "grid", gap: 8 }}>
        <div className="table-actions">
          <button className="btn ghost" onClick={downloadPng}>Descargar PNG</button>
          <button className="btn primary" onClick={printQr}>Imprimir QR</button>
        </div>
        <div className="table-actions">
          <button className="btn ghost" onClick={onToggle}>{q.active ? "Desactivar" : "Activar"}</button>
          <button className="btn ghost" onClick={onRegenerate}>Regenerar token</button>
        </div>
        <button className="btn danger" style={{ width: "100%" }} onClick={onDelete}>Eliminar mesa</button>
      </div>
    </div>
  );
}

function QRView({ state }) {
  const authToken = state.authToken;
  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newTable, setNewTable] = useState({ table_number: "", zone: "Salón" });
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState("");

  const fetchTables = async () => {
    try {
      const rows = await supaFetch(
        `tables?restaurant_id=eq.${getRestaurantId()}&select=id,table_number,qr_token,zone,active&order=table_number.asc`,
        {}, authToken
      );
      if (Array.isArray(rows)) {
        setTables(rows.map((r) => ({
          dbId: r.id,
          table: r.table_number,
          token: r.qr_token,
          zone: r.zone || "Salón",
          active: r.active !== false,
        })));
      }
    } catch (e) {
      console.error("[holu qr] fetch tables:", e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchTables(); }, []);

  // 12 letras al azar de verdad: con 4 (antes) se podía adivinar el QR de otra mesa.
  const genToken = (num) => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => chars[b % chars.length]).join("");
    return `M${num}${suffix}`;
  };

  const addTable = async () => {
    const num = parseInt(newTable.table_number);
    if (!num || num < 1) return setFormErr("Número de mesa requerido (mínimo 1)");
    if (tables.some((t) => t.table === num)) return setFormErr(`Mesa ${num} ya existe`);
    setSaving(true); setFormErr("");
    try {
      await supaFetch(`tables`, {
        method: "POST",
        body: JSON.stringify({ table_number: num, qr_token: genToken(num), zone: newTable.zone, restaurant_id: getRestaurantId() }),
      }, authToken);
      setAdding(false);
      setNewTable({ table_number: "", zone: "Salón" });
      await fetchTables();
    } catch (e) {
      setFormErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const deleteTable = async (dbId, tableNum) => {
    if (!window.confirm(`¿Eliminar Mesa ${tableNum}? Los QR impresos dejarán de funcionar.`)) return;
    try {
      await supaFetch(`tables?id=eq.${dbId}`, { method: "DELETE", prefer: "return=minimal" }, authToken);
      setTables((rows) => rows.filter((t) => t.dbId !== dbId));
    } catch (e) {
      console.error("[holu qr] delete:", e.message);
    }
  };

  const regenerateToken = async (dbId, tableNum) => {
    const token = genToken(tableNum);
    try {
      await supaFetch(`tables?id=eq.${dbId}`, {
        method: "PATCH",
        body: JSON.stringify({ qr_token: token }),
      }, authToken);
      setTables((rows) => rows.map((t) => t.dbId === dbId ? { ...t, token } : t));
    } catch (e) {
      console.error("[holu qr] regen:", e.message);
    }
  };

  const toggleActive = async (dbId) => {
    const table = tables.find((t) => t.dbId === dbId);
    if (!table) return;
    const newActive = !table.active;
    setTables((rows) => rows.map((t) => t.dbId === dbId ? { ...t, active: newActive } : t));
    try {
      await supaPatch(`tables?id=eq.${encodeURIComponent(dbId)}`, { active: newActive }, authToken);
    } catch (e) {
      console.error("[holu admin] toggleActive:", e.message);
      setTables((rows) => rows.map((t) => t.dbId === dbId ? { ...t, active: table.active } : t));
    }
  };

  return (
    <div className="grid">
      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>QR de mesas</h2>
            <p style={{ margin: "4px 0 0" }}>Mesas sincronizadas con Supabase. Agrega, elimina o regenera tokens sin tocar código.</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span className="badge blue">{tables.length} mesas</span>
            <button className="btn primary" onClick={() => { setAdding(true); setFormErr(""); }}>+ Nueva mesa</button>
          </div>
        </div>
        {adding && (
          <div className="config-card" style={{ marginBottom: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontFamily: "'Playfair Display',serif" }}>Nueva mesa</h3>
            <div className="form-grid">
              <div className="field">
                <label>Número de mesa</label>
                <input className="input" type="number" min="1" value={newTable.table_number}
                  onChange={(e) => setNewTable((n) => ({ ...n, table_number: e.target.value }))}
                  placeholder="Ej: 10" autoFocus />
              </div>
              <div className="field">
                <label>Zona</label>
                <select className="input" value={newTable.zone}
                  onChange={(e) => setNewTable((n) => ({ ...n, zone: e.target.value }))}>
                  {["Salón", "Terraza", "Bar", "VIP", "Privado", "Interior", "Exterior"].map((z) => <option key={z}>{z}</option>)}
                </select>
              </div>
            </div>
            {formErr && <p style={{ color: "var(--red2)", margin: "8px 0 0", fontSize: 13 }}>{formErr}</p>}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button className="btn primary" onClick={addTable} disabled={saving}>{saving ? "Guardando..." : "Crear mesa"}</button>
              <button className="btn ghost" onClick={() => { setAdding(false); setFormErr(""); }}>Cancelar</button>
            </div>
          </div>
        )}
        {loading && <p style={{ color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>Cargando mesas...</p>}
        {!loading && tables.length === 0 && !adding && (
          <p style={{ color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>No hay mesas configuradas. Usa "+ Nueva mesa" para agregar la primera.</p>
        )}
        <div className="three">
          {tables.map((q) => (
            <QRCard
              key={q.dbId}
              q={q}
              onToggle={() => toggleActive(q.dbId)}
              onRegenerate={() => regenerateToken(q.dbId, q.table)}
              onDelete={() => deleteTable(q.dbId, q.table)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function StaffView({ state }) {
  const authToken = state?.authToken;
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const EMPTY_FORM = { name: "", role: "camarero", shift: "", pin_hash: "", status: "Activo", avatar_url: "" };
  const [form, setForm] = useState(EMPTY_FORM);
  const [uploadingNew, setUploadingNew] = useState(false);
  const [uploadingEditId, setUploadingEditId] = useState(null);
  const ROLES = ["camarero", "cocina", "caja"];
  const ROLE_LABELS = { camarero: "Camarero", cocina: "Cocina", caja: "Caja" };
  const ROLE_COLORS = { camarero: "linear-gradient(135deg,var(--gold),var(--gold2))", cocina: "linear-gradient(135deg,#ef4444,#fca5a5)", caja: "linear-gradient(135deg,#60a5fa,#93c5fd)" };

  const uploadAvatar = async (file, onDone, setUploading) => {
    setUploading(true);
    try {
      const url = await supaUploadImage(file, authToken, "staff-avatars");
      onDone(url);
    } catch (e) {
      setErr(`No se pudo subir la foto: ${e.message.slice(0, 120)}`);
    } finally {
      setUploading(false);
    }
  };

  // pin_hash is never selected: a PIN that round-trips to the browser is a PIN
  // the browser can leak. It is written only through set_staff_pin(), which
  // does the bcrypt hashing inside the database.
  const STAFF_COLS = "id,restaurant_id,name,email,role,shift,status,avatar_url,phone";

  const fetchStaff = async () => {
    try {
      const rows = await supaFetch(`staff?restaurant_id=eq.${getRestaurantId()}&role=neq.admin&select=${STAFF_COLS}&order=name.asc`, {}, authToken);
      if (Array.isArray(rows)) setStaff(rows.map((r) => ({ ...r, pin_hash: "" })));
    } catch (e) {
      console.error("[holu staff] fetch:", e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchStaff(); }, []);

  const saveNew = async () => {
    if (!form.name.trim()) return setErr("Nombre requerido");
    if (!/^\d{4,6}$/.test(form.pin_hash.trim())) return setErr("El PIN debe tener entre 4 y 6 dígitos");
    setSaving(true); setErr("");
    try {
      const created = await supaFetch(`staff?select=${STAFF_COLS}`, {
        method: "POST",
        body: JSON.stringify({ restaurant_id: getRestaurantId(), name: form.name.trim(), role: form.role, shift: form.shift.trim() || null, status: "Activo", avatar_url: form.avatar_url || null }),
      }, authToken);
      const row = Array.isArray(created) ? created[0] : created;
      if (!row?.id) throw new Error("No se pudo crear el empleado");
      const ok = await supaRpc("set_staff_pin", { p_staff_id: row.id, p_pin: form.pin_hash.trim() }, authToken);
      if (ok !== true) throw new Error("El empleado se creó pero el PIN no quedó guardado");
      setAdding(false); setForm(EMPTY_FORM);
      await fetchStaff();
    } catch (e) { setErr(e.message.slice(0, 160)); } finally { setSaving(false); }
  };

  const saveEdit = async (item) => {
    const newPin = (item.pin_hash || "").trim();
    if (newPin && !/^\d{4,6}$/.test(newPin)) { setErr("El PIN debe tener entre 4 y 6 dígitos"); return; }
    setSaving(true);
    try {
      await supaFetch(`staff?id=eq.${encodeURIComponent(item.id)}&select=${STAFF_COLS}`, {
        method: "PATCH",
        body: JSON.stringify({ name: item.name, role: item.role, shift: item.shift || null, status: item.status, avatar_url: item.avatar_url || null }),
      }, authToken);
      // An empty PIN field means "leave the current PIN alone", not "clear it".
      if (newPin) await supaRpc("set_staff_pin", { p_staff_id: item.id, p_pin: newPin }, authToken);
      setEditingId(null); await fetchStaff();
    } catch (e) { console.error("[holu staff] patch:", e.message); } finally { setSaving(false); }
  };

  const deleteStaff = async (id, name) => {
    if (!window.confirm(`¿Eliminar a "${name}"?`)) return;
    try {
      await supaFetch(`staff?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", prefer: "return=minimal" }, authToken);
      setStaff((rows) => rows.filter((r) => r.id !== id));
    } catch (e) { console.error("[holu staff] delete:", e.message); }
  };

  const updateField = (id, key, value) => setStaff((rows) => rows.map((r) => r.id === id ? { ...r, [key]: value } : r));

  return (
    <div className="grid">
      <div className="kpis">
        <div className="kpi"><span>Empleados</span><strong>{staff.length}</strong><small>Registrados en sistema</small></div>
        <div className="kpi"><span>Activos</span><strong>{staff.filter((s) => s.status === "Activo").length}</strong><small>Disponibles ahora</small></div>
        <div className="kpi"><span>Camareros</span><strong>{staff.filter((s) => s.role === "camarero").length}</strong><small>Asignados a mesas</small></div>
        <div className="kpi"><span>Acceso</span><strong>PIN</strong><small>4 dígitos por empleado</small></div>
      </div>
      <div className="panel">
        <div className="panel-head">
          <div><h2>Gestión de empleados</h2><p style={{ margin: "4px 0 0" }}>Crea usuarios para camareros, cocina y caja. Cada uno entra con su PIN, no con el correo de admin.</p></div>
          <button className="btn primary" onClick={() => { setAdding(true); setErr(""); }}>+ Nuevo empleado</button>
        </div>
        {adding && (
          <div className="config-card" style={{ marginBottom: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontFamily: "'Playfair Display',serif" }}>Nuevo empleado</h3>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
              {form.avatar_url ? <img src={form.avatar_url} alt="" style={{ width: 56, height: 56, borderRadius: 16, objectFit: "cover", border: "1px solid var(--line)" }} /> : <div className="avatar" style={{ width: 56, height: 56, fontSize: 20 }}>{(form.name || "?")[0].toUpperCase()}</div>}
              <label className="btn ghost" style={{ fontSize: 13, cursor: "pointer" }}>
                {uploadingNew ? "Subiendo..." : "Subir foto"}
                <input type="file" accept="image/*" style={{ display: "none" }} disabled={uploadingNew} onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAvatar(f, (url) => setForm((s) => ({ ...s, avatar_url: url })), setUploadingNew); e.target.value = ""; }} />
              </label>
            </div>
            <div className="form-grid">
              <div className="field"><label>Nombre</label><input className="input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Ej: María" autoFocus /></div>
              <div className="field"><label>Rol</label><select className="input" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div>
              <div className="field"><label>PIN (4 dígitos)</label><input className="input" type="text" inputMode="numeric" maxLength={6} value={form.pin_hash} onChange={(e) => setForm((f) => ({ ...f, pin_hash: e.target.value.replace(/\D/g, "") }))} placeholder="Ej: 1234" /></div>
              <div className="field"><label>Turno</label><input className="input" value={form.shift} onChange={(e) => setForm((f) => ({ ...f, shift: e.target.value }))} placeholder="Ej: 18:00–00:00" /></div>
            </div>
            {err && <p style={{ color: "var(--red2)", margin: "8px 0 0", fontSize: 13 }}>{err}</p>}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button className="btn primary" onClick={saveNew} disabled={saving}>{saving ? "Guardando..." : "Crear empleado"}</button>
              <button className="btn ghost" onClick={() => { setAdding(false); setErr(""); setForm(EMPTY_FORM); }}>Cancelar</button>
            </div>
          </div>
        )}
        {loading && <p style={{ color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>Cargando empleados...</p>}
        {!loading && staff.length === 0 && !adding && (
          <div style={{ color: "var(--muted)", textAlign: "center", padding: "32px 0" }}>
            <p>Aún no hay empleados. Usa "+ Nuevo empleado" para agregar camareros, cocina o caja.</p>
            <p style={{ fontSize: 12, marginTop: 4 }}>Cada empleado entra con su PIN desde la pantalla de ingreso.</p>
          </div>
        )}
        <div className="list">
          {staff.map((s) => {
            if (editingId === s.id) return (
              <div key={s.id} className="config-card" style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
                  {s.avatar_url ? <img src={s.avatar_url} alt="" style={{ width: 56, height: 56, borderRadius: 16, objectFit: "cover", border: "1px solid var(--line)" }} /> : <div className="avatar" style={{ width: 56, height: 56, fontSize: 20 }}>{(s.name || "?")[0].toUpperCase()}</div>}
                  <label className="btn ghost" style={{ fontSize: 13, cursor: "pointer" }}>
                    {uploadingEditId === s.id ? "Subiendo..." : "Cambiar foto"}
                    <input type="file" accept="image/*" style={{ display: "none" }} disabled={uploadingEditId === s.id} onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAvatar(f, (url) => updateField(s.id, "avatar_url", url), (v) => setUploadingEditId(v ? s.id : null)); e.target.value = ""; }} />
                  </label>
                </div>
                <div className="form-grid">
                  <div className="field"><label>Nombre</label><input className="input" value={s.name} onChange={(e) => updateField(s.id, "name", e.target.value)} /></div>
                  <div className="field"><label>Rol</label><select className="input" value={s.role} onChange={(e) => updateField(s.id, "role", e.target.value)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></div>
                  <div className="field"><label>PIN</label><input className="input" type="text" inputMode="numeric" maxLength={6} value={s.pin_hash || ""} onChange={(e) => updateField(s.id, "pin_hash", e.target.value.replace(/\D/g, ""))} placeholder="Dejar vacío para no cambiarlo" /></div>
                  <div className="field"><label>Turno</label><input className="input" value={s.shift || ""} onChange={(e) => updateField(s.id, "shift", e.target.value)} /></div>
                  <div className="field"><label>Estado</label><select className="input" value={s.status} onChange={(e) => updateField(s.id, "status", e.target.value)}><option>Activo</option><option>Pausa</option><option>Fuera</option></select></div>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button className="btn primary" onClick={() => saveEdit(s)} disabled={saving}>{saving ? "Guardando..." : "Guardar"}</button>
                  <button className="btn ghost" onClick={() => { setEditingId(null); fetchStaff(); }}>Cancelar</button>
                </div>
              </div>
            );
            return (
              <div className="row" key={s.id}>
                <div className="avatar" style={{ background: ROLE_COLORS[s.role] || "linear-gradient(135deg,var(--gold),var(--gold2))", color: "#171006", flexShrink: 0 }}>{(s.name || "?")[0].toUpperCase()}</div>
                <div className="row-main">
                  <b>{s.name}</b>
                  <small>{ROLE_LABELS[s.role] || s.role}{s.shift ? ` · ${s.shift}` : ""} · PIN: {"●".repeat(s.pin_hash?.length || 4)}</small>
                  <small style={{ color: s.status === "Activo" ? "var(--green)" : "var(--muted)" }}>{s.status}</small>
                </div>
                <div style={{ display: "flex", gap: 8, flexShrink: 0, flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <span className={`badge ${s.status === "Activo" ? "green" : ""}`}>{ROLE_LABELS[s.role] || s.role}</span>
                  <button className="btn ghost" onClick={() => setEditingId(s.id)}>Editar</button>
                  <button className="btn danger" onClick={() => deleteStaff(s.id, s.name)}>Eliminar</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="panel">
        <h2>¿Cómo entran los empleados?</h2>
        <p style={{ color: "var(--muted)", margin: "8px 0 14px", lineHeight: 1.6 }}>En la pantalla de ingreso aparecen dos opciones: <b style={{ color: "var(--text)" }}>Administrador</b> (correo + contraseña) y <b style={{ color: "var(--text)" }}>Soy empleado</b> (solo PIN). Los empleados nunca usan el correo de admin. Si un PIN se pierde, edítalo desde esta sección.</p>
        <div className="demo-banner"><b>Seguridad</b><p style={{ color: "var(--muted)", margin: "6px 0 0" }}>El correo del restaurante es exclusivo del administrador. Los empleados ingresan solo con su PIN de 4 dígitos.</p></div>
      </div>
    </div>
  );
}

// Typing a 60-dish carta one modal at a time is where a trial dies, so the
// importer accepts what a restaurant already has: a pasted menu, or a CSV
// exported from a spreadsheet.
//
// A line with a price is a dish; a line without one is read as the category
// heading it almost always is. "Tagliatelle al Ragù .... $21.500" and
// "Tagliatelle al Ragù;Principales;21500" both work.
const CSV_SEPARATORS = [";", "\t", ","];

function parsePrice(raw) {
  // Chilean menus write $21.500 and spreadsheets export 21500 or 21.500,00.
  const cleaned = String(raw).replace(/[^\d.,]/g, "");
  if (!cleaned) return null;
  let n = cleaned;
  if (n.includes(",") && n.includes(".")) n = n.replace(/\./g, "").replace(",", ".");
  else if ((n.match(/\./g) || []).length > 1) n = n.replace(/\./g, "");
  else if (n.includes(",")) n = n.replace(",", ".");
  else if (/\.\d{3}$/.test(n)) n = n.replace(/\./g, "");
  const value = Math.round(Number(n));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseMenuText(text) {
  const rows = [];
  let category = "General";

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    // Structured first: name<sep>category<sep>price
    const sep = CSV_SEPARATORS.find((s) => line.includes(s));
    if (sep) {
      const cols = line.split(sep).map((c) => c.trim());
      const price = parsePrice(cols[cols.length - 1]);
      if (price && cols.length >= 2 && cols[0]) {
        const name = cols[0];
        if (/^(nombre|plato|producto|name)$/i.test(name)) continue; // header row
        rows.push({ name, category: cols.length >= 3 && cols[1] ? cols[1] : category, price });
        continue;
      }
    }

    // Otherwise: trailing price makes it a dish, no price makes it a heading.
    const match = line.match(/^(.*?)[\s.·—–-]*\$?\s*([\d][\d.,]*)\s*$/);
    const price = match ? parsePrice(match[2]) : null;
    if (price && match[1].trim()) {
      rows.push({ name: match[1].trim().replace(/[.·—–\-\s]+$/, ""), category, price });
    } else {
      category = line.replace(/[:：]\s*$/, "").trim() || category;
    }
  }
  return rows;
}

function MenuImporter({ state, onClose }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const analyse = () => {
    const parsed = parseMenuText(text);
    setErr(parsed.length ? "" : "No se reconoció ningún plato. Cada plato necesita un precio al final de la línea.");
    setRows(parsed);
  };

  const updateRow = (idx, key, value) => setRows((rs) => rs.map((r, i) => i === idx ? { ...r, [key]: value } : r));
  const dropRow = (idx) => setRows((rs) => rs.filter((_, i) => i !== idx));

  const save = async () => {
    const clean = (rows || []).filter((r) => r.name.trim() && Number(r.price) > 0);
    if (!clean.length) return setErr("No hay platos válidos para importar.");
    setSaving(true); setErr("");
    try {
      await state.importMenuItems(clean);
      onClose(true);
    } catch (e) {
      setErr(`No se pudo importar: ${e.message.slice(0, 140)}`);
    } finally {
      setSaving(false);
    }
  };

  return <div className="modal-backdrop"><div className="modal">
    <div className="panel-head">
      <div><h2>Importar carta</h2><p style={{margin:"4px 0 0"}}>Pega tu menú tal como lo tienes, o un CSV exportado de Excel.</p></div>
      <button className="btn ghost" onClick={() => onClose(false)}>Cerrar</button>
    </div>

    {rows === null ? <>
      <textarea
        className="textarea"
        style={{ minHeight: 260, fontFamily: "ui-monospace,SFMono-Regular,Menlo,monospace", fontSize: 13 }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"ENTRADAS\nBurrata di Bufala   $14.500\nOlivas marinadas    $5.900\n\nPRINCIPALES\nPasta del día       $14.900\n\n— o en CSV —\nPasta del día;Principales;14900"}
      />
      <p className="print-preview-note" style={{ marginTop: 10 }}>
        Una línea con precio es un plato. Una línea sin precio se toma como el nombre de la categoría, así que puedes pegar el menú con sus títulos.
      </p>
      {err && <p style={{ color: "var(--red2)", fontSize: 13 }}>{err}</p>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn ghost" onClick={() => onClose(false)}>Cancelar</button>
        <button className="btn primary" onClick={analyse} disabled={!text.trim()}>Analizar</button>
      </div>
    </> : <>
      <p style={{ color: "var(--muted)", margin: "0 0 12px" }}>
        {rows.length} plato{rows.length === 1 ? "" : "s"} reconocido{rows.length === 1 ? "" : "s"}. Revisa antes de importar; puedes corregir o quitar cualquiera.
      </p>
      <div className="list" style={{ maxHeight: 380, overflow: "auto" }}>
        {rows.map((r, idx) => <div className="row" key={idx} style={{ gridTemplateColumns: "1fr" }}>
          <div className="form-grid" style={{ gridTemplateColumns: "2fr 1.2fr .9fr auto", alignItems: "end", gap: 8 }}>
            <div className="field"><label>Plato</label><input className="input" value={r.name} onChange={(e) => updateRow(idx, "name", e.target.value)} /></div>
            <div className="field"><label>Categoría</label><input className="input" value={r.category} onChange={(e) => updateRow(idx, "category", e.target.value)} /></div>
            <div className="field"><label>Precio</label><input className="input" type="number" value={r.price} onChange={(e) => updateRow(idx, "price", Number(e.target.value))} /></div>
            <button className="btn danger" onClick={() => dropRow(idx)}>Quitar</button>
          </div>
        </div>)}
      </div>
      {err && <p style={{ color: "var(--red2)", fontSize: 13, marginTop: 10 }}>{err}</p>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn ghost" onClick={() => { setRows(null); setErr(""); }}>Volver al texto</button>
        <button className="btn primary" onClick={save} disabled={saving || rows.length === 0}>{saving ? "Importando..." : `Importar ${rows.length} plato${rows.length === 1 ? "" : "s"}`}</button>
      </div>
    </>}
  </div></div>;
}

function MenuView({ state }) {
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const openNew = () => setEditing({ id: `dish-${Date.now()}`, dish: "", category: "Principales", description: "", detail: "", allergens: [], price: 0, avgPrep: 15, stock: "OK", available: true, visibleClient: true, tags: "", imageUrl: "" });
  const visibleClient = state.menuItems.filter((d) => d.available && d.visibleClient);
  return <div className="grid"><div className="two"><div className="panel"><div className="panel-head"><div><h2>Carta operativa</h2><p style={{margin:"4px 0 0"}}>Admin crea/edita platos. Lo visible aparece en el sistema del cliente QR.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn ghost" onClick={()=>setImporting(true)}>Importar carta</button><button className="btn primary" onClick={openNew}>Nuevo plato</button></div></div><div className="list">{state.menuItems.map((d)=><div className="row" key={d.id}><span className={`badge ${d.available ? "green" : "red"}`}>{d.available ? "Activo" : "Oculto"}</span><img className="dish-thumb" src={d.imageUrl || DISH_PLACEHOLDER} alt={d.dish} /><div className="row-main"><b>{d.dish}</b><small>{d.category} · {money(d.price)} · Prep {d.avgPrep} min · Tags: {d.tags || "—"}</small><small>{d.description}</small>{(!d.imageUrl || !(d.allergens||[]).length) && <small style={{color:"var(--gold2)"}}>Falta: {[!d.imageUrl && "foto", !(d.allergens||[]).length && "alérgenos"].filter(Boolean).join(" y ")}</small>}</div><div style={{display:"flex", gap:8, flexWrap:"wrap", justifyContent:"flex-end"}}><button className="btn ghost" onClick={()=>setEditing(d)}>Editar</button><button className="btn ghost" onClick={()=>state.toggleMenuAvailability(d.id)}>{d.available ? "Desactivar" : "Activar"}</button><button className="btn danger" onClick={()=>state.deleteMenuItem(d.id)}>Eliminar</button></div></div>)}</div></div><div className="panel"><div className="panel-head"><h2>Vista cliente QR</h2><span className="badge blue">Sincronizada</span></div><div className="preview-phone">{visibleClient.length ? visibleClient.map((d)=><div className="client-dish" key={d.id}><div style={{display:"flex", gap:12}}><img className="dish-thumb" src={d.imageUrl || DISH_PLACEHOLDER} alt={d.dish} /><div style={{flex:1}}><div style={{display:"flex", justifyContent:"space-between", gap:10}}><h4>{d.dish}</h4><b className="price">{money(d.price)}</b></div><p>{d.description}</p><small style={{color:"var(--gold2)",fontWeight:900}}>{d.category} · {d.avgPrep} min</small></div></div></div>) : <p style={{color:"var(--muted)"}}>No hay platos visibles para el cliente.</p>}</div></div></div>{editing && <MenuEditor item={editing} authToken={state.authToken} onClose={()=>setEditing(null)} onSave={async (item)=>{ await state.saveMenuItem(item); setEditing(null); }} />}{importing && <MenuImporter state={state} onClose={()=>setImporting(false)} />}</div>;
}

function MenuEditor({ item, onClose, onSave, authToken }) {
  const [form, setForm] = useState(item);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const fileRef = useRef(null);
  const update = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadErr("");
    try {
      const url = await supaUploadImage(file, authToken || SUPABASE_ANON_KEY);
      update("imageUrl", url);
    } catch (err) {
      setUploadErr(err.message);
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!form.dish.trim()) return setSaveErr("Nombre del plato requerido");
    if (!Number(form.price)) return setSaveErr("Precio requerido");
    setSaving(true);
    setSaveErr("");
    try {
      await onSave({ ...form, price: Number(form.price), avgPrep: Number(form.avgPrep || 0) });
    } catch (e) {
      setSaveErr(`No se pudo guardar el plato: ${e.message.slice(0, 140)}`);
    } finally {
      setSaving(false);
    }
  };

  const placeholder = DISH_PLACEHOLDER;

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="panel-head">
          <div><h2>{item.dish ? "Editar plato" : "Nuevo plato"}</h2><p style={{ margin: "4px 0 0" }}>Estos datos alimentan la carta del cliente QR y la operación de cocina.</p></div>
          <button className="btn ghost" onClick={onClose}>Cerrar</button>
        </div>
        <div className="two" style={{ gridTemplateColumns: ".8fr 1.2fr", marginBottom: 12 }}>
          <div className="image-upload">
            <img className="dish-thumb big" src={form.imageUrl || placeholder} alt="Preview plato" />
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={handleFile} />
            <button
              className={`btn ${uploading ? "ghost" : "primary"}`}
              style={{ width: "100%", marginTop: 10 }}
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? "Subiendo…" : form.imageUrl ? "Cambiar foto" : "Subir foto"}
            </button>
            {uploadErr && <small style={{ color: "var(--red2)", display: "block", marginTop: 6 }}>{uploadErr}</small>}
            {!uploadErr && !form.imageUrl && <small style={{ color: "var(--dim)", display: "block", marginTop: 6 }}>JPG, PNG o WebP. Desde el celular puedes sacar la foto en el momento; se reduce sola.</small>}
            {form.imageUrl && (
              <button className="btn ghost" style={{ width: "100%", marginTop: 8 }} onClick={() => update("imageUrl", "")}>
                Quitar imagen
              </button>
            )}
            <div className="field" style={{ marginTop: 10 }}>
              <label>O pega URL directamente</label>
              <input className="input" value={form.imageUrl || ""} onChange={(e) => update("imageUrl", e.target.value)} placeholder="https://..." />
            </div>
          </div>
          <div>
            <div className="form-grid">
              <div className="field"><label>Nombre</label><input className="input" value={form.dish} onChange={(e) => update("dish", e.target.value)} placeholder="Ej: Ravioli al Limone" /></div>
              <div className="field"><label>Categoría</label><select className="input" value={form.category} onChange={(e) => update("category", e.target.value)}><option>Entradas</option><option>Principales</option><option>Postres</option><option>Bebidas</option><option>Promos</option></select></div>
              <div className="field"><label>Precio</label><input className="input" type="number" value={form.price} onChange={(e) => update("price", e.target.value)} /></div>
              <div className="field"><label>Tiempo prep (min)</label><input className="input" type="number" value={form.avgPrep} onChange={(e) => update("avgPrep", e.target.value)} /></div>
              <div className="field"><label>Stock</label><select className="input" value={form.stock} onChange={(e) => update("stock", e.target.value)}><option>OK</option><option>Bajo</option><option>Agotado</option></select></div>
              <div className="field"><label>Tags</label><input className="input" value={form.tags} onChange={(e) => update("tags", e.target.value)} placeholder="TOP,CHEF,Sin gluten" /></div>
            </div>
            <div className="field" style={{ marginTop: 10 }}>
              <label>Descripción corta <small style={{ color: "var(--dim)", fontWeight: 400 }}>(bajo el nombre en la carta)</small></label>
              <input className="input" maxLength={90} value={form.description} onChange={(e) => update("description", e.target.value)} placeholder="Ej: Papas fritas, cebolla y huevo" />
            </div>
            <div className="field" style={{ marginTop: 10 }}>
              <label>Detalle del plato <small style={{ color: "var(--dim)", fontWeight: 400 }}>(opcional, se ve al tocar el plato)</small></label>
              <textarea className="textarea" value={form.detail || ""} onChange={(e) => update("detail", e.target.value)} placeholder="Cómo se prepara, de dónde vienen los ingredientes…" />
            </div>
            <div className="field" style={{ marginTop: 10 }}>
              <label>Alérgenos <small style={{ color: "var(--dim)", fontWeight: 400 }}>(los ve el cliente al tocar el plato)</small></label>
              {(() => {
                const sel = Array.isArray(form.allergens) ? form.allergens : [];
                const none = sel.includes("ninguno");
                const extra = sel.filter((a) => a !== "ninguno" && !ALERGENOS.includes(a));
                const toggle = (a) => update("allergens", sel.includes(a) ? sel.filter((x) => x !== a) : [...sel.filter((x) => x !== "ninguno"), a]);
                return <>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", marginTop: 6 }}>
                    {[...ALERGENOS, ...extra].map((a) => <label className="toggle" key={a}><input type="checkbox" checked={sel.includes(a)} disabled={none} onChange={() => toggle(a)} /> {a}</label>)}
                  </div>
                  <label className="toggle" style={{ marginTop: 10 }}><input type="checkbox" checked={none} onChange={(e) => update("allergens", e.target.checked ? ["ninguno"] : [])} /> No contiene alérgenos comunes</label>
                  <small style={{ color: "var(--dim)", display: "block", marginTop: 6 }}>Si no marcas nada, el cliente verá “sin información” y se le pedirá avisar al camarero. Marca esto solo si estás seguro.</small>
                </>;
              })()}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", margin: "14px 0" }}>
          <label className="toggle"><input type="checkbox" checked={form.available} onChange={(e) => update("available", e.target.checked)} /> Activo en carta</label>
          <label className="toggle"><input type="checkbox" checked={form.visibleClient} onChange={(e) => update("visibleClient", e.target.checked)} /> Visible para cliente QR</label>
        </div>
        {saveErr && <p style={{ color: "var(--red2)", margin: "10px 0 0", fontSize: 13, lineHeight: 1.5 }}>{saveErr}</p>}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" onClick={submit} disabled={uploading || saving}>{saving ? "Guardando..." : "Guardar y publicar"}</button>
        </div>
      </div>
    </div>
  );
}

// Delivery orders already appear on the kitchen board like any other; this is
// the half the kitchen does not handle — who it goes to, where, and whether it
// has left. Only orders that were paid for reach this list, because the order
// itself is not created until MercadoPago confirms.
const DELIVERY_LABEL = { pending: "Por despachar", en_route: "En camino", delivered: "Entregada", cancelled: "Anulada" };
const DELIVERY_BADGE = { pending: "red", en_route: "blue", delivered: "green", cancelled: "" };

function DeliveryView({ authToken }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const data = await supaGet(
        `deliveries?restaurant_id=eq.${getRestaurantId()}&select=order_id,customer_name,phone,address,address_notes,delivery_fee,status,created_at,dispatched_at&order=created_at.desc&limit=60`,
        authToken);
      if (Array.isArray(data)) setRows(data);
    } catch (e) { setErr(e.message.slice(0, 140)); setRows([]); }
  };

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [authToken]);

  const mark = async (orderId, status) => {
    setBusy(orderId); setErr("");
    try {
      await supaRpc("set_delivery_status", { p_order_id: orderId, p_status: status }, authToken);
      await load();
    } catch (e) { setErr(e.message.slice(0, 140)); }
    finally { setBusy(""); }
  };

  if (rows === null) return <div className="panel"><p style={{ color: "var(--muted)", textAlign: "center", padding: "32px 0" }}>Cargando repartos...</p></div>;

  const open = rows.filter((r) => r.status === "pending" || r.status === "en_route");
  const past = rows.filter((r) => r.status === "delivered" || r.status === "cancelled");

  const Card = (r) => (
    <div className="row" key={r.order_id} style={{ gridTemplateColumns: "1fr" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <b style={{ display: "block" }}>{r.customer_name}</b>
          <small style={{ display: "block", color: "var(--muted)", marginTop: 4, lineHeight: 1.5 }}>
            {r.address}{r.address_notes ? ` · ${r.address_notes}` : ""}
          </small>
          <small style={{ display: "block", color: "var(--dim)", marginTop: 4 }}>
            {r.order_id} · {timeAgo(r.created_at)}
          </small>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className={`badge ${DELIVERY_BADGE[r.status] || ""}`}>{DELIVERY_LABEL[r.status] || r.status}</span>
          {/* Calling the customer is the first thing anyone does when an
              address is unclear, so the number is one tap away. */}
          <a className="btn ghost" style={{ fontSize: 12, textDecoration: "none" }} href={`tel:${r.phone.replace(/\s/g, "")}`}>{r.phone}</a>
          {r.status === "pending" && <button className="btn primary" style={{ fontSize: 12 }} disabled={busy === r.order_id} onClick={() => mark(r.order_id, "en_route")}>Marcar en camino</button>}
          {r.status === "en_route" && <button className="btn primary" style={{ fontSize: 12 }} disabled={busy === r.order_id} onClick={() => mark(r.order_id, "delivered")}>Marcar entregada</button>}
        </div>
      </div>
    </div>
  );

  return <div className="grid">
    <div className="kpis">
      <div className="kpi"><span>Por despachar</span><strong>{rows.filter((r) => r.status === "pending").length}</strong><small>Listas o en cocina</small></div>
      <div className="kpi"><span>En camino</span><strong>{rows.filter((r) => r.status === "en_route").length}</strong><small>Fuera del local</small></div>
      <div className="kpi"><span>Entregadas</span><strong>{rows.filter((r) => r.status === "delivered").length}</strong><small>En la lista</small></div>
      <div className="kpi"><span>Envíos</span><strong>{money(rows.reduce((s, r) => s + (r.delivery_fee || 0), 0))}</strong><small>Cobrado por reparto</small></div>
    </div>

    {err && <div className="panel"><p style={{ color: "var(--red2)", margin: 0 }}>{err}</p></div>}

    <div className="panel">
      <div className="panel-head">
        <div><h2>Repartos activos</h2><p style={{ margin: "4px 0 0" }}>El pedido ya está pagado y en cocina. Aquí solo se despacha.</p></div>
        <span className="badge">{open.length}</span>
      </div>
      {open.length === 0
        ? <p style={{ color: "var(--muted)", textAlign: "center", padding: "26px 0" }}>Sin repartos pendientes.</p>
        : <div className="list">{open.map(Card)}</div>}
    </div>

    {past.length > 0 && <div className="panel">
      <div className="panel-head"><h2>Historial</h2><span className="badge green">{past.length}</span></div>
      <div className="list">{past.slice(0, 20).map(Card)}</div>
    </div>}
  </div>;
}

function ReviewsView({ role, staffId, authToken }) {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let cancelled = false;
    supaGet(`reviews?select=id,table_id,waiter_id,rating,comment,source,created_at&order=created_at.desc&limit=100`, authToken)
      .then((rows) => { if (!cancelled && Array.isArray(rows)) setReviews(rows); })
      .catch((e) => { if (!cancelled) setErr(e.message.slice(0, 160)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [authToken]);

  // A waiter only sees the reviews left on their own tables; the admin sees all.
  const visible = reviews.filter((r) => role === "admin" || r.waiter_id === staffId);
  const avg = visible.length ? (visible.reduce((s, r) => s + (r.rating || 0), 0) / visible.length).toFixed(1) : null;

  if (loading) return <div className="panel"><p style={{color:"var(--muted)",textAlign:"center",padding:"32px 0"}}>Cargando reseñas...</p></div>;
  if (err) return <div className="panel"><p style={{color:"var(--red2)",textAlign:"center",padding:"32px 0"}}>No se pudieron cargar las reseñas: {err}</p></div>;

  return <div className="panel"><div className="panel-head"><div><h2>Reseñas y experiencia</h2><p style={{margin:"4px 0 0"}}>{visible.length ? `${visible.length} reseñas · promedio ${avg} ★` : "Las reseñas llegan desde la pantalla de la mesa"}</p></div><span className="badge">{visible.length}</span></div>{visible.length === 0 ? <p style={{color:"var(--muted)",textAlign:"center",padding:"28px 0"}}>Todavía no hay reseñas. Aparecerán aquí cuando un cliente califique desde el QR de su mesa.</p> : <div className="list">{visible.map((r)=><div className="row" key={r.id}><span className={`badge ${r.rating >= 4 ? "green" : "red"}`}>Mesa {r.table_id ?? "—"}</span><div className="row-main"><b style={{color:"var(--gold2)"}}>{"★".repeat(r.rating || 0)}{"☆".repeat(Math.max(0, 5-(r.rating || 0)))}</b><small>{r.comment || "Sin comentario"} · {getStaff(r.waiter_id).name} · {timeAgo(r.created_at)}</small></div><span className="badge">{r.source === "table_qr" ? "QR mesa" : (r.source || "Interna")}</span></div>)}</div>}</div>;
}

function ReceiptPreview({ receiptConfig, restaurant }) {
  const subtotal = RECEIPT_ITEMS.reduce((s, i)=>s + i.qty * i.price, 0);
  const service = Math.round(subtotal * 0.1);
  const total = subtotal + service;
  return <div className="receipt-wrap"><div className="receipt"><h3>{restaurant.name}</h3><div className="center muted2">{restaurant.legalName}<br />RUT {restaurant.rut}<br />{restaurant.address}<br />{restaurant.phone} · {restaurant.website}</div><div className="dash" /><div className="center"><b>{receiptConfig.title}</b><br /><span className="muted2">Mesa 7 · {new Date().toLocaleString("es-CL", { hour:"2-digit", minute:"2-digit", day:"2-digit", month:"2-digit", year:"numeric" })}</span></div><div className="dash" />{RECEIPT_ITEMS.map((i)=><div className="receipt-row" key={i.name}><span>{i.qty}× {i.name}</span><b>{money(i.qty * i.price)}</b></div>)}<div className="dash" /><div className="receipt-row"><span>Subtotal</span><b>{money(subtotal)}</b></div><div className="receipt-row"><span>Servicio 10%</span><b>{money(service)}</b></div><div className="receipt-row"><span>{receiptConfig.taxLabel}</span><b>—</b></div><div className="receipt-row receipt-total"><span>TOTAL</span><b>{money(total)}</b></div>{receiptConfig.showWaiter && <div className="receipt-row"><span>Atendió</span><b>Nombre del camarero</b></div>}{receiptConfig.showQr && <ReviewQr url={restaurant.googleReviewUrl} />}<div className="dash" /><div className="center muted2">{receiptConfig.footer}</div></div></div>;
}

const FISCAL_MEDIOS = [["efectivo", "Efectivo"], ["tarjeta", "Tarjeta"], ["transferencia", "Transferencia"], ["mixto", "Mixto"]];
const FISCAL_MEDIOS_DEFAULT = { efectivo: true, tarjeta: true, transferencia: true, mixto: true };

// Boleta electrónica (Tuu / Haulmer). Independent of the restaurant's own
// "Guardar y publicar": it talks to the receipt webhook directly, and the API
// key never travels back — only its last four digits do.
function FiscalConfigCard({ authToken, role }) {
  const [cfg, setCfg] = useState({ activo: false, ambiente: "pruebas", medios: FISCAL_MEDIOS_DEFAULT });
  const [meta, setMeta] = useState({ last4: null, conectado: false, emisor: null });
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    try {
      const rows = await supaGet(`restaurant_fiscal?restaurant_id=eq.${getRestaurantId()}&select=activo,ambiente,medios,api_key_last4,conectado,emisor&limit=1`, authToken);
      const f = Array.isArray(rows) ? rows[0] : null;
      if (!f) return;
      setCfg({ activo: !!f.activo, ambiente: f.ambiente === "produccion" ? "produccion" : "pruebas", medios: { ...FISCAL_MEDIOS_DEFAULT, ...(f.medios || {}) } });
      setMeta({ last4: f.api_key_last4 || null, conectado: !!f.conectado, emisor: f.emisor || null });
    } catch { /* table unreadable: the card still works as an empty form */ }
  };
  useEffect(() => { if (role === "admin") load(); }, [role]);

  if (role !== "admin") return null;

  const setMedio = (k, v) => setCfg((c) => ({ ...c, medios: { ...c.medios, [k]: v } }));
  const keyNew = apiKey.trim();

  const save = async () => {
    setSaving(true); setMsg(null);
    const r = await dteCall(authToken, "config_save", { data: { activo: cfg.activo, ambiente: cfg.ambiente, medios: cfg.medios, ...(keyNew ? { api_key: keyNew } : {}) } });
    if (r.resultado === "ok") { setApiKey(""); setMsg({ ok: true, text: "Guardado. Presiona «Probar conexión» para verificar la clave." }); await load(); }
    else setMsg({ ok: false, text: r.error || "No se pudo guardar" });
    setSaving(false);
  };
  const probar = async () => {
    if (keyNew) return setMsg({ ok: false, text: "Primero guarda la clave nueva y luego prueba la conexión." });
    setProbing(true); setMsg(null);
    const r = await dteCall(authToken, "probar");
    if (r.resultado === "ok") { setMsg({ ok: true, text: "Conexión correcta." }); await load(); }
    else setMsg({ ok: false, text: r.error || "No se pudo conectar" });
    setProbing(false);
  };

  const estado = meta.conectado ? { cls: "badge green", text: "Conectado" }
    : meta.last4 ? { cls: "badge", text: "Clave guardada, sin probar" }
    : { cls: "badge", text: "Sin configurar" };
  const em = meta.emisor;

  return <div className="field" style={{gridColumn:"1/-1",borderTop:"1px solid var(--line)",paddingTop:14,marginTop:4}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10,gap:10,flexWrap:"wrap"}}>
      <label style={{margin:0}}>Boleta electrónica (Tuu / Haulmer) <small style={{color:"var(--dim)",fontWeight:400}}>(boletas válidas ante el SII)</small></label>
      <div style={{display:"flex",gap:10,alignItems:"center"}}>
        <span className={estado.cls} style={{fontSize:11}}>{estado.text}</span>
        <label className="toggle" style={{fontSize:12}}><input type="checkbox" checked={cfg.activo} onChange={(e)=>setCfg((c)=>({...c,activo:e.target.checked}))} /> Activa</label>
      </div>
    </div>
    {meta.conectado && em && <p style={{color:"var(--green)",fontSize:12,margin:"0 0 10px"}}>✓ {em.razonSocial || "Emisor"}{em.rut ? ` · RUT ${em.rut}` : ""}</p>}
    <div className="config-grid" style={{gap:10}}>
      <div className="field"><label>Ambiente</label>
        <select className="input" value={cfg.ambiente} onChange={(e)=>setCfg((c)=>({...c,ambiente:e.target.value}))}>
          <option value="pruebas">Pruebas</option>
          <option value="produccion">Producción</option>
        </select>
      </div>
      <div className="field"><label>Clave API <small style={{color:"var(--dim)",fontWeight:400}}>(de tu cuenta de Tuu / Haulmer)</small></label>
        <input className="input" type="password" autoComplete="off" value={apiKey} onChange={(e)=>setApiKey(e.target.value)} placeholder={meta.last4 ? `•••• ${meta.last4} — déjalo vacío para no cambiarla` : "Pega aquí tu clave API"} />
      </div>
    </div>
    {cfg.ambiente === "produccion" && <div style={{background:"rgba(251,191,36,.12)",border:"1px solid rgba(251,191,36,.3)",borderRadius:10,padding:"10px 14px",fontSize:12.5,lineHeight:1.5,margin:"10px 0 0"}}>En <b>Producción</b> cada boleta que se emite es real y válida ante el SII. Usa <b>Pruebas</b> mientras verificas que todo funciona.</div>}
    <div style={{margin:"12px 0 0"}}>
      <small style={{color:"var(--muted)",display:"block",marginBottom:6}}>Medios de pago que llevan boleta</small>
      <div style={{display:"flex",gap:14,flexWrap:"wrap"}}>
        {FISCAL_MEDIOS.map(([k,label])=><label key={k} className="toggle"><input type="checkbox" checked={cfg.medios[k] !== false} onChange={(e)=>setMedio(k,e.target.checked)} /> {label}</label>)}
      </div>
    </div>
    <div style={{display:"flex",gap:8,alignItems:"center",margin:"12px 0 0",flexWrap:"wrap"}}>
      <button className="btn primary" onClick={save} disabled={saving || probing}>{saving ? "Guardando..." : "Guardar"}</button>
      <button className="btn ghost" onClick={probar} disabled={saving || probing || !meta.last4}>{probing ? "Probando..." : "Probar conexión"}</button>
      {msg && <span className={`badge ${msg.ok ? "green" : "red"}`} style={{whiteSpace:"normal"}}>{msg.text}</span>}
    </div>
    <p style={{color:"var(--dim)",fontSize:12,margin:"8px 0 0"}}>La clave la sacas desde el panel de Tuu / Haulmer, en la sección API. Por seguridad este campo no muestra la clave ya guardada, solo permite reemplazarla.</p>
  </div>;
}

// Receipts issued today, one row per paid table. Lives under the till close:
// that is where a cashier looks when a receipt failed to go out.
function BoletasDelDia({ authToken, isAdmin }) {
  const [activo, setActivo] = useState(false);
  const [tickets, setTickets] = useState([]);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    try {
      const fiscal = await supaGet(`restaurant_fiscal?restaurant_id=eq.${getRestaurantId()}&select=activo&limit=1`, authToken);
      if (!Array.isArray(fiscal) || !fiscal[0]?.activo) { setActivo(false); return; }
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const rows = await supaGet(`table_tickets?restaurant_id=eq.${getRestaurantId()}&select=*,fiscal_documents(tipo,estado,folio,error,ambiente)&order=settled_at.desc&limit=50&settled_at=gte.${encodeURIComponent(start.toISOString())}`, authToken);
      setTickets(Array.isArray(rows) ? rows : []);
      setActivo(true);
    } catch { setActivo(false); }
  };
  useEffect(() => { load(); }, [authToken]);

  if (!activo) return null;

  const run = async (t, action) => {
    setBusy(t.id); setMsg(null);
    const r = await dteCall(authToken, action, { ticket_id: t.id });
    const ok = ["emitida", "ya_emitida", "ya_anulada", "ok"].includes(r.resultado);
    let text;
    if (action === "emitir") text = r.resultado === "omitida" ? `Sin boleta: ${r.error || "este pago no lleva boleta"}` : ok ? `Boleta N° ${r.folio ?? "—"} emitida` : (r.error || "No se pudo emitir la boleta");
    else text = r.resultado === "emitida" ? `Nota de crédito N° ${r.folio ?? "—"} emitida` : r.resultado === "ya_anulada" ? "La boleta ya estaba anulada" : r.resultado === "sin_boleta" ? "Este cobro no tiene boleta que anular" : (r.error || "No se pudo anular la boleta");
    setMsg({ ok: ok || r.resultado === "sin_boleta" || r.resultado === "omitida", text });
    await load();
    setBusy(null);
  };
  const ver = async (t) => {
    setBusy(t.id); setMsg(null);
    const e = await viewBoletaPdf(authToken, t.id);
    if (e) setMsg({ ok: false, text: e });
    setBusy(null);
  };
  const anular = (t) => {
    if (!window.confirm(`¿Anular la boleta de ${t.label || `Mesa ${t.table_id}`} por ${money(t.total)}? Se emitirá una nota de crédito ante el SII.`)) return;
    run(t, "anular");
  };

  return <div className="panel">
    <div className="panel-head"><div><h2>Boletas del día</h2><p style={{margin:"4px 0 0"}}>Una boleta por mesa cobrada. Si alguna no salió, puedes reintentarla aquí.</p></div><span className="badge blue">{tickets.length}</span></div>
    {msg && <p style={{color: msg.ok ? "var(--green)" : "var(--red2)", fontSize: 13, margin: "0 0 10px"}}>{msg.text}</p>}
    {tickets.length === 0 && <p style={{color:"var(--muted)",textAlign:"center",padding:"18px 0"}}>Todavía no hay mesas cobradas hoy.</p>}
    <div className="list">{tickets.map((t) => {
      const docs = [].concat(t.fiscal_documents || []);
      const boleta = docs.find((d) => d.tipo === 39);
      const nc = docs.find((d) => d.tipo === 61 && d.estado === "emitida");
      const hora = new Date(t.settled_at).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
      const isBusy = busy === t.id;
      let estado;
      if (nc) estado = <span style={{color:"var(--muted)"}}>Anulada (NC N° {nc.folio ?? "—"})</span>;
      else if (boleta?.estado === "emitida") estado = <span style={{color:"var(--green)"}}>Boleta N° {boleta.folio ?? "—"}</span>;
      else if (boleta?.estado === "error") estado = <span style={{color:"var(--red2)"}}>Error: {boleta.error || "no se pudo emitir"}</span>;
      else estado = <span style={{color:"var(--muted)"}}>Sin boleta</span>;
      return <div className="row" key={t.id}>
        <span className="badge">{hora}</span>
        <div className="row-main"><b>{t.label || `Mesa ${t.table_id}`} · {t.method_label || "—"}</b><small>{estado}</small></div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",justifyContent:"flex-end"}}>
          <strong>{money(t.total)}</strong>
          {boleta?.estado === "emitida" && <button className="btn ghost" style={{fontSize:12,padding:"7px 10px"}} disabled={isBusy} onClick={() => ver(t)}>Ver</button>}
          {boleta?.estado === "emitida" && !nc && isAdmin && <button className="btn danger" style={{fontSize:12,padding:"7px 10px"}} disabled={isBusy} onClick={() => anular(t)}>Anular</button>}
          {boleta?.estado !== "emitida" && !nc && <button className="btn ghost" style={{fontSize:12,padding:"7px 10px"}} disabled={isBusy} onClick={() => run(t, "emitir")}>{isBusy ? "..." : "Reintentar"}</button>}
        </div>
      </div>;
    })}</div>
  </div>;
}

// Cambiar la contraseña desde Ajustes. La cuenta nueva recibe una clave temporal por correo: aquí el
// dueño la cambia por una propia. Se comprueba la actual (entrando de nuevo) antes de guardar la nueva.
function ChangePasswordPanel({ email }) {
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const issues = passwordIssues(pw, email);
  const submit = async (e) => {
    e.preventDefault();
    if (!email || issues.length || pw !== pw2) return;
    setBusy(true); setMsg(null);
    try {
      let fresh;
      try { fresh = await supaSignIn(email, cur); } catch { throw new Error("La contraseña actual no es correcta."); }
      await supaUpdatePassword(fresh.access_token, pw);
      setCur(""); setPw(""); setPw2("");
      setMsg({ ok: true, text: "Contraseña actualizada." });
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  };
  return (
    <div className="panel" style={{ marginBottom: 14 }}>
      <style>{AUTH_CSS}</style>
      <div className="panel-head"><h2>Contraseña</h2><span className="badge">Seguridad</span></div>
      <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: 13 }}>Si entraste con la clave temporal del correo de bienvenida, cámbiala por una propia.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12, maxWidth: 380 }}>
        <PasswordField id="cp-cur" label="Contraseña actual" value={cur} onChange={setCur} />
        <div><PasswordField id="cp-new" label="Nueva contraseña" value={pw} onChange={setPw} placeholder="Mínimo 8 caracteres" autoComplete="new-password" /><PasswordHints value={pw} email={email} /></div>
        <div><PasswordField id="cp-new2" label="Repite la nueva" value={pw2} onChange={setPw2} placeholder="Escríbela otra vez" autoComplete="new-password" />{pw2 && pw !== pw2 && <div role="alert" style={{ color: "var(--red2)", fontSize: 12, marginTop: 6 }}>No coinciden.</div>}</div>
        {msg && <div role={msg.ok ? "status" : "alert"} className={`auth-msg ${msg.ok ? "ok" : "err"}`}>{msg.text}</div>}
        <button className="btn primary" type="submit" disabled={busy || !cur || issues.length > 0 || pw !== pw2} style={{ justifySelf: "start" }}>{busy ? "Guardando..." : "Cambiar contraseña"}</button>
      </form>
    </div>
  );
}

function SettingsView({ state, role, canChangePassword = false, accountEmail = "", onRestaurantNameChange, onDeliveryEnabledChange }) {
  const authToken = state?.authToken;
  const [restaurant, setRestaurant] = useState({ ...RESTAURANT, concept: "", googleReviewUrl: "", logoUrl: "", coverUrl: "" });
  const [delivery, setDelivery] = useState({ enabled: false, fee: "", min_order: "", zones: "", eta_minutes: "", origin_address: "", origin_lat: null, origin_lng: null, radius_km: "" });
  const updateDelivery = (key, value) => setDelivery((d) => ({ ...d, [key]: value }));
  // Kept out of `settings` on purpose: settings is what restaurant_public()
  // and the delivery page read, and this token must never travel there. Each
  // restaurant charges its own MercadoPago account, not a shared one.
  const [mpAccessToken, setMpAccessToken] = useState("");
  const [hasMpToken, setHasMpToken] = useState(null); // null = aún no se sabe
  const [waAgent, setWaAgent] = useState({ enabled: false, evolution_instance: "", personality: "" });
  const updateWaAgent = (key, value) => setWaAgent((w) => ({ ...w, [key]: value }));
  const [receiptConfig, setReceiptConfig] = useState(RECEIPT_CONFIG);
  const [showPrinterPanel, setShowPrinterPanel] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [promos, setPromos] = useState([]);
  const updateRestaurant = (key, value) => setRestaurant((r)=>({ ...r, [key]: value }));
  const updatePromo = (idx, key, value) => setPromos((rows) => rows.map((p, i) => i === idx ? { ...p, [key]: value } : p));
  const addPromo = () => setPromos((rows) => [...rows, { eyebrow: "", title: "", body: "", price: "" }]);
  const removePromo = (idx) => setPromos((rows) => rows.filter((_, i) => i !== idx));

  useEffect(() => {
    // Explicit column list on purpose: RLS on `restaurants` only filters by
    // restaurant_id, not by role, so any authenticated staff JWT (camarero,
    // cocina) can replay this same request with their own token. `select=*`
    // (or any select naming mp_access_token) would hand them the real
    // MercadoPago token. Never add mp_access_token to this select.
    supaFetch(`restaurants?id=eq.${getRestaurantId()}&select=name,legal_name,rut,address,phone,website,settings,google_review_url&limit=1`, {}, authToken)
      .then((rows) => {
        if (!Array.isArray(rows) || rows.length === 0) return;
        const r = rows[0];
        setRestaurant((prev) => ({
          ...prev,
          name: r.name || prev.name,
          legalName: r.legal_name || prev.legalName,
          rut: r.rut || prev.rut,
          address: r.address || prev.address,
          phone: r.phone || prev.phone,
          website: r.website || prev.website,
          concept: r.settings?.concept || prev.concept,
          googleReviewUrl: r.google_review_url || prev.googleReviewUrl,
          logoUrl: r.settings?.logoUrl || "",
          coverUrl: r.settings?.coverUrl || "",
        }));
        if (Array.isArray(r.settings?.promos)) setPromos(r.settings.promos);
        if (r.settings?.delivery) {
          const d = r.settings.delivery;
          setDelivery({
            // Fail closed: ausente o cualquier valor que no sea exactamente
            // true se trata como apagado — activarlo es cosa de HOLU, no un
            // default ambiguo.
            enabled: d.enabled === true,
            fee: d.fee ?? "",
            min_order: d.min_order ?? "",
            zones: d.zones || "",
            eta_minutes: d.eta_minutes ?? "",
            origin_address: d.origin_address || "",
            origin_lat: d.origin_lat ?? null,
            origin_lng: d.origin_lng ?? null,
            radius_km: d.radius_km ?? "",
          });
        }
        // El token nunca se lee al navegador; solo se pregunta si ya hay uno guardado.
        supaRpc("restaurant_has_mp_token", {}, authToken).then((v) => setHasMpToken(v === true)).catch(() => {});
        // mp_access_token is intentionally never selected above (see comment
        // on the fetch), so there is nothing to read into this field here —
        // it stays blank until the admin types a new token to set.
        if (r.settings?.whatsapp_agent) {
          const w = r.settings.whatsapp_agent;
          setWaAgent({
            enabled: !!w.enabled,
            evolution_instance: w.evolution_instance || "",
            personality: w.personality || "",
          });
        }
      })
      .catch(() => {});
  }, []);

  const saveRestaurant = async () => {
    setSaving(true); setSavedOk(false); setSaveErr("");
    try {
      const patchBody = {
          name: restaurant.name,
          legal_name: restaurant.legalName,
          rut: restaurant.rut,
          address: restaurant.address,
          phone: restaurant.phone,
          website: restaurant.website,
          google_review_url: restaurant.googleReviewUrl || null,
          settings: {
            concept: restaurant.concept || "",
            promos: promos.filter((p) => p.title?.trim()),
            logoUrl: restaurant.logoUrl || "",
            coverUrl: restaurant.coverUrl || "",
            delivery: {
              enabled: !!delivery.enabled,
              fee: Number(delivery.fee) || 0,
              min_order: Number(delivery.min_order) || 0,
              zones: delivery.zones || "",
              eta_minutes: Number(delivery.eta_minutes) || 0,
              origin_address: delivery.origin_address || "",
              origin_lat: delivery.origin_lat ?? null,
              origin_lng: delivery.origin_lng ?? null,
              radius_km: Number(delivery.radius_km) || 0,
            },
            whatsapp_agent: {
              enabled: !!waAgent.enabled,
              evolution_instance: waAgent.evolution_instance.trim(),
              personality: waAgent.personality || "",
            },
          },
      };
      // mp_access_token is never fetched into this form (see the read effect
      // above), so the field starts blank on every load. Only send it when
      // the admin actually typed a new value — sending it unconditionally
      // would null out the restaurant's already-configured token on every
      // save where the field was left empty.
      const newMpToken = mpAccessToken.trim();
      await supaFetch(`restaurants?id=eq.${getRestaurantId()}`, {
        method: "PATCH",
        body: JSON.stringify(patchBody),
      }, authToken);
      // El token NO viaja en el PATCH: la base rechaza cambiar esa columna desde el panel. Lo guarda
      // una función que solo el administrador de este restaurante puede llamar.
      if (newMpToken) {
        await supaRpc("save_restaurant_mp_token", { p_token: newMpToken }, authToken);
        setHasMpToken(true);
      }
      setMpAccessToken("");
      setSavedOk(true); setTimeout(() => setSavedOk(false), 2500);
      // Receipts read the identity from module state, so refresh it here or the
      // next boleta would still carry the values from before this save.
      setLiveRestaurant({
        name: restaurant.name, legalName: restaurant.legalName, rut: restaurant.rut,
        address: restaurant.address, phone: restaurant.phone, website: restaurant.website,
        googleReviewUrl: restaurant.googleReviewUrl || "",
      });
      if (onRestaurantNameChange && restaurant.name) onRestaurantNameChange(restaurant.name);
      if (onDeliveryEnabledChange) onDeliveryEnabledChange(!!delivery.enabled);
    } catch (e) {
      console.error("[holu settings] save:", e.message);
      setSaveErr(`No se pudo guardar: ${e.message.slice(0, 140)}`);
    }
    finally { setSaving(false); }
  };
  const updateReceipt = (key, value) => setReceiptConfig((r)=>({ ...r, [key]: value }));
  const printReceipt = () => window.print();
  return <div className="grid">{canChangePassword && accountEmail && <PlanPanel authToken={authToken} email={accountEmail} onPlanChanged={(plan)=>{ updateDelivery("enabled", plan === "completo"); if (onDeliveryEnabledChange) onDeliveryEnabledChange(plan === "completo"); }} />}<div className="two"><div className="panel"><div className="panel-head"><h2>Datos del restaurante</h2><div style={{display:"flex",gap:8,alignItems:"center"}}>{savedOk&&<span className="badge green">Guardado ✓</span>}{saveErr&&<span className="badge red">{saveErr}</span>}<button className="btn primary" onClick={saveRestaurant} disabled={saving}>{saving?"Guardando...":"Guardar y publicar"}</button></div></div><div className="config-grid"><div className="field"><label>Nombre comercial</label><input className="input" value={restaurant.name} onChange={(e)=>updateRestaurant("name", e.target.value)} /></div><div className="field"><label>Razón social</label><input className="input" value={restaurant.legalName} onChange={(e)=>updateRestaurant("legalName", e.target.value)} /></div><div className="field"><label>RUT</label><input className="input" value={restaurant.rut} onChange={(e)=>updateRestaurant("rut", e.target.value)} /></div><div className="field"><label>Teléfono</label><input className="input" value={restaurant.phone} onChange={(e)=>updateRestaurant("phone", e.target.value)} /></div><div className="field" style={{gridColumn:"1/-1"}}><label>Dirección</label><input className="input" value={restaurant.address} onChange={(e)=>updateRestaurant("address", e.target.value)} /></div><div className="field"><label>Web</label><input className="input" value={restaurant.website} onChange={(e)=>updateRestaurant("website", e.target.value)} /></div><div className="field" style={{gridColumn:"1/-1"}}><label>Eslogan / concepto (visible en app de mesa)</label><input className="input" value={restaurant.concept||""} onChange={(e)=>updateRestaurant("concept",e.target.value)} placeholder="Ej: Cocina italiana de autor" /></div><div className="field" style={{gridColumn:"1/-1"}}><label>URL reseña Google (aparece en la app de mesa)</label><input className="input" value={restaurant.googleReviewUrl||""} onChange={(e)=>updateRestaurant("googleReviewUrl",e.target.value)} placeholder="https://g.page/r/..." /></div><div className="field" style={{gridColumn:"1/-1",borderTop:"1px solid var(--line)",paddingTop:14,marginTop:4}}><label style={{fontWeight:700,fontSize:13,marginBottom:8,display:"block"}}>Identidad visual en app de mesa</label><div className="config-grid" style={{gap:10}}><div className="field"><label>Logo URL <small style={{color:"var(--dim)",fontWeight:400}}>(aparece en la cabecera de mesa)</small></label><input className="input" value={restaurant.logoUrl||""} onChange={(e)=>updateRestaurant("logoUrl",e.target.value)} placeholder="https://..." />{restaurant.logoUrl&&<div style={{marginTop:8,display:"flex",alignItems:"center",gap:10}}><img src={restaurant.logoUrl} alt="logo" style={{width:48,height:48,borderRadius:12,objectFit:"cover",border:"1px solid var(--line)"}} onError={(e)=>e.target.style.display="none"} /><small style={{color:"var(--dim)"}}>Vista previa del logo</small></div>}</div><div className="field"><label>Foto portada URL <small style={{color:"var(--dim)",fontWeight:400}}>(fondo hero de mesa)</small></label><input className="input" value={restaurant.coverUrl||""} onChange={(e)=>updateRestaurant("coverUrl",e.target.value)} placeholder="https://..." />{restaurant.coverUrl&&<div style={{marginTop:8,height:60,borderRadius:12,backgroundImage:`url(${restaurant.coverUrl})`,backgroundSize:"cover",backgroundPosition:"center",border:"1px solid var(--line)"}} />}</div></div></div><div className="field" style={{gridColumn:"1/-1",borderTop:"1px solid var(--line)",paddingTop:14,marginTop:4}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}><label style={{margin:0}}>Delivery</label><span className={delivery.enabled ? "badge green" : "badge"} style={{fontSize:11}}>{delivery.enabled ? "Activo" : "Plan Completo"}</span></div>{delivery.enabled ? (<><div className="config-grid" style={{gap:10}}><div className="field"><label>Costo de envío</label><input className="input" type="number" min="0" value={delivery.fee} onChange={(e)=>updateDelivery("fee",e.target.value)} placeholder="0" /></div><div className="field"><label>Pedido mínimo</label><input className="input" type="number" min="0" value={delivery.min_order} onChange={(e)=>updateDelivery("min_order",e.target.value)} placeholder="0" /></div><div className="field"><label>Tiempo estimado (min)</label><input className="input" type="number" min="0" value={delivery.eta_minutes} onChange={(e)=>updateDelivery("eta_minutes",e.target.value)} placeholder="40" /></div><div className="field"><label>Zonas de reparto <small style={{color:"var(--dim)",fontWeight:400}}>(texto que ve el cliente)</small></label><input className="input" value={delivery.zones} onChange={(e)=>updateDelivery("zones",e.target.value)} placeholder="Providencia, Ñuñoa..." /></div></div><div className="field" style={{marginTop:10}}><label>Dirección del local <small style={{color:"var(--dim)",fontWeight:400}}>(punto de partida para calcular el radio real)</small></label><AddressAutocomplete value={delivery.origin_address} onChange={(v)=>updateDelivery("origin_address",v)} onPlace={({address,lat,lng})=>setDelivery((d)=>({...d,origin_address:address,origin_lat:lat,origin_lng:lng}))} placeholder="Escribe y elige una sugerencia de la lista" />{delivery.origin_lat!=null?<small style={{color:"var(--green)",display:"block",marginTop:6}}>✓ Ubicación confirmada</small>:<small style={{color:"var(--dim)",display:"block",marginTop:6}}>Elige la dirección de la lista de sugerencias — escribirla sin elegir no guarda la ubicación.</small>}</div><div className="field" style={{marginTop:10}}><label>Radio de reparto (km) <small style={{color:"var(--dim)",fontWeight:400}}>(pedidos fuera de este radio se rechazan)</small></label><input className="input" type="number" min="0" step="0.5" value={delivery.radius_km} onChange={(e)=>updateDelivery("radius_km",e.target.value)} placeholder="5" /></div><div className="field" style={{marginTop:10}}><label>Access Token de MercadoPago {hasMpToken===true&&<span className="badge green" style={{fontSize:11,marginLeft:6}}>✓ Token guardado</span>}{hasMpToken===false&&<span className="badge" style={{fontSize:11,marginLeft:6}}>Falta el token</span>} <small style={{color:"var(--dim)",fontWeight:400}}>(tu propia cuenta — así el pago de tus pedidos llega directo a ti, no a HOLU)</small></label><input className="input" type="password" autoComplete="off" value={mpAccessToken} onChange={(e)=>setMpAccessToken(e.target.value)} placeholder="Déjalo vacío para no cambiar el token ya guardado" /><small style={{color:"var(--dim)",display:"block",marginTop:6}}>Por seguridad este campo no muestra el token ya guardado, solo permite reemplazarlo. Lo sacas desde tu cuenta de MercadoPago → Tus integraciones → Credenciales de producción.</small></div></>) : (<p style={{color:"var(--dim)",fontSize:12,margin:0}}>Delivery es parte del plan <b>Completo</b> ({money(PLAN_PRICES.completo)}/mes): tus clientes piden desde un enlace y pagan con tu MercadoPago. <button type="button" style={{background:"none",border:0,padding:0,fontSize:12,fontWeight:700,color:"var(--gold2)",cursor:"pointer",font:"inherit"}} onClick={()=>document.getElementById("mi-plan")?.scrollIntoView({behavior:"smooth",block:"start"})}>Ver planes ↑</button></p>)}</div><div className="field" style={{gridColumn:"1/-1",borderTop:"1px solid var(--line)",paddingTop:14,marginTop:4}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}><label style={{margin:0}}>Agente de WhatsApp <small style={{color:"var(--dim)",fontWeight:400}}>(toma pedidos por chat)</small></label><label className="toggle" style={{fontSize:12}}><input type="checkbox" checked={waAgent.enabled} onChange={(e)=>updateWaAgent("enabled",e.target.checked)} /> Habilitado</label></div>{!waAgent.enabled&&<p style={{color:"var(--dim)",fontSize:12,margin:"0 0 8px"}}>Desactivado: los mensajes a tu WhatsApp no reciben respuesta automática.</p>}<div className="config-grid" style={{gap:10}}><div className="field"><label>Nombre de instancia de WhatsApp <small style={{color:"var(--dim)",fontWeight:400}}>(el que le pusiste en Evolution API)</small></label><input className="input" value={waAgent.evolution_instance} onChange={(e)=>updateWaAgent("evolution_instance",e.target.value)} placeholder={`${restaurant.name ? restaurant.name.toLowerCase().replace(/[^a-z0-9]+/g,"-") : "mi-restaurante"}-wa`} /></div><div className="field"><label>Personalidad del agente <small style={{color:"var(--dim)",fontWeight:400}}>(opcional)</small></label><input className="input" value={waAgent.personality} onChange={(e)=>updateWaAgent("personality",e.target.value)} placeholder="Ej: Cercano y con humor, usa emojis" /></div></div><p style={{color:"var(--dim)",fontSize:12,margin:"8px 0 0"}}>El agente conoce tu carta en vivo, arma el pedido conversando y lo manda a pagar — llega a cocina igual que un pedido de delivery.</p></div><FiscalConfigCard authToken={authToken} role={role} /><div className="field" style={{gridColumn:"1/-1",borderTop:"1px solid var(--line)",paddingTop:14,marginTop:4}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}><label style={{margin:0}}>Promociones visibles en la app de mesa</label><button className="btn ghost" style={{fontSize:12,padding:"7px 10px"}} onClick={addPromo}>+ Promo</button></div>{promos.length===0&&<p style={{color:"var(--dim)",fontSize:12,margin:"0 0 8px"}}>Sin promociones. El cliente no verá esta sección.</p>}{promos.map((p,idx)=><div key={idx} className="config-card" style={{marginBottom:8}}><div className="form-grid"><div className="field"><label>Etiqueta</label><input className="input" value={p.eyebrow||""} onChange={(e)=>updatePromo(idx,"eyebrow",e.target.value)} placeholder="LUN–VIE" /></div><div className="field"><label>Título</label><input className="input" value={p.title||""} onChange={(e)=>updatePromo(idx,"title",e.target.value)} placeholder="Menú del Día" /></div><div className="field"><label>Descripción</label><input className="input" value={p.body||""} onChange={(e)=>updatePromo(idx,"body",e.target.value)} placeholder="Entrada + principal + postre" /></div><div className="field"><label>Precio / destacado</label><input className="input" value={p.price||""} onChange={(e)=>updatePromo(idx,"price",e.target.value)} placeholder="$32.000" /></div></div><button className="btn danger" style={{marginTop:8,fontSize:12,padding:"7px 10px"}} onClick={()=>removePromo(idx)}>Eliminar</button></div>)}</div><div className="field"><label>Impresora</label><input className="input" value={receiptConfig.printer} onChange={(e)=>updateReceipt("printer", e.target.value)} /></div><div className="field"><label>IP impresora / estación</label><input className="input" value={receiptConfig.printerIp} onChange={(e)=>updateReceipt("printerIp", e.target.value)} /></div><div className="field"><label>Ancho papel</label><select className="input" value={receiptConfig.paperWidth} onChange={(e)=>updateReceipt("paperWidth", e.target.value)}><option>58mm</option><option>80mm</option></select></div><div className="field"><label>Modo impresión</label><input className="input" value={receiptConfig.printMode} onChange={(e)=>updateReceipt("printMode", e.target.value)} /></div></div></div><div className="panel"><div className="panel-head"><h2>Diseño de pre-cuenta</h2><button className="btn primary" onClick={printReceipt}>Imprimir pre-cuenta de prueba</button></div><div className="config-grid"><div className="field"><label>Título</label><input className="input" value={receiptConfig.title} onChange={(e)=>updateReceipt("title", e.target.value)} /></div><div className="field"><label>Texto impuesto</label><input className="input" value={receiptConfig.taxLabel} onChange={(e)=>updateReceipt("taxLabel", e.target.value)} /></div><div className="field" style={{gridColumn:"1/-1"}}><label>Pie de ticket</label><input className="input" value={receiptConfig.footer} onChange={(e)=>updateReceipt("footer", e.target.value)} /></div></div><div style={{display:"flex",gap:14,flexWrap:"wrap",marginTop:12}}><label className="toggle"><input type="checkbox" checked={receiptConfig.showWaiter} onChange={(e)=>updateReceipt("showWaiter", e.target.checked)} /> Mostrar camarero</label><label className="toggle"><input type="checkbox" checked={receiptConfig.showQr} onChange={(e)=>updateReceipt("showQr", e.target.checked)} /> Mostrar QR reseña</label></div><p className="print-preview-note">Formato pensado para impresora térmica {receiptConfig.paperWidth}: tipografía monoespaciada, contraste alto, separadores limpios y QR visible para reseña.</p>
<>
  <button className="btn ghost" style={{marginTop:10}} onClick={()=>setShowPrinterPanel(!showPrinterPanel)}>
    {showPrinterPanel ? "Ocultar" : "Ver"} configuración de impresora
  </button>

  {showPrinterPanel && (
    <div className="printer-card">
      <b>Impresora configurada</b>

      <p style={{margin:"6px 0",color:"var(--muted)"}}>
        {receiptConfig.printer}<br />
        IP/Estación: {receiptConfig.printerIp}<br />
        Papel: {receiptConfig.paperWidth}<br />
        Modo: {receiptConfig.printMode}
      </p>

      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button className="btn primary" onClick={printReceipt}>Imprimir prueba</button>
      </div>
    </div>
  )}
</>
</div></div>{canChangePassword && accountEmail && <ChangePasswordPanel email={accountEmail} />}<div className="two"><div className="panel print-target"><div className="panel-head"><h2>Preview ticket moderno</h2><span className="badge">80mm</span></div><ReceiptPreview receiptConfig={receiptConfig} restaurant={restaurant} /></div><div className="panel"><div className="panel-head"><h2>Permisos por rol</h2><span className="badge">Referencia</span></div><p style={{margin:"0 0 14px",color:"var(--muted)"}}>Qué puede ver y hacer cada rol dentro del sistema.</p><table className="permission-table"><thead><tr><th>Módulo</th><th>Admin</th><th>Camarero</th><th>Cocina</th><th>Caja</th></tr></thead><tbody>{PERMISSIONS.map((p)=><tr key={p.module}><td>{p.module}</td><td className={p.admin?"permission-ok":"permission-no"}>{p.admin?"Sí":"No"}</td><td className={p.camarero?"permission-ok":"permission-no"}>{p.camarero?"Sí":"No"}</td><td className={p.cocina?"permission-ok":"permission-no"}>{p.cocina?"Sí":"No"}</td><td className={p.caja?"permission-ok":"permission-no"}>{p.caja?"Sí":"No"}</td></tr>)}</tbody></table></div></div></div>;
}

// ── Pantallas de acceso ──────────────────────────────────────────────────────
// Foto de fondo + tarjeta de vidrio. Siempre en oscuro (la foto es nocturna), sin importar el tema.
const AUTH_CSS = `
.auth-shell{--text:#fff7ed;--muted:#d6c8b8;--dim:#b8a995;--line:rgba(255,255,255,.22);--surface-rgb:255,255,255;--red2:#fca5a5;--gold2:#f7d37b;color:var(--text);min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px;background:linear-gradient(180deg,rgba(7,6,4,.36),rgba(7,6,4,.72)),url('/login-bg.webp') center/cover no-repeat #070604;position:relative}
.auth-card{width:min(400px,100%);padding:28px 24px 24px;border-radius:26px;background:rgba(22,17,12,.46);border:1px solid rgba(255,255,255,.2);box-shadow:0 30px 80px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.2);-webkit-backdrop-filter:blur(22px) saturate(1.35);backdrop-filter:blur(22px) saturate(1.35);display:flex;flex-direction:column;gap:16px}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.auth-card{background:rgba(22,17,12,.86)}}
.auth-card .brand-slot{display:flex;justify-content:center;margin-bottom:4px}
.auth-card h1{margin:0;font-size:19px;font-weight:800;text-align:center}
.auth-card .lead{margin:0;color:var(--muted);font-size:13.5px;line-height:1.55;text-align:center}
.auth-card .input{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.22);color:#fff7ed}
.auth-card .input::placeholder{color:rgba(255,247,237,.45)}
.auth-card .input:focus{border-color:#f7d37b;box-shadow:0 0 0 3px rgba(247,211,123,.2)}
.auth-card .field label{color:var(--muted)}
.auth-pw{position:relative}.auth-pw .input{padding-right:48px}
.auth-eye{position:absolute;right:5px;top:50%;transform:translateY(-50%);width:38px;height:38px;border:0;border-radius:11px;background:transparent;color:var(--muted);cursor:pointer;display:grid;place-items:center}
.auth-eye:hover{color:var(--text);background:rgba(128,128,128,.18)}.auth-eye:focus-visible,.auth-link:focus-visible{outline:2px solid #f7d37b;outline-offset:2px}
.auth-shell .auth-card .btn.primary{background:linear-gradient(135deg,#d9a441,#f7d37b);color:#171006}
.auth-shell .auth-card .btn.ghost{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.22);color:#fff7ed}
.auth-link{background:none;border:0;padding:4px 2px;color:var(--gold2);font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-decoration:none;text-align:center}
.auth-link.quiet{color:var(--dim);font-weight:500}
.auth-msg{border-radius:12px;padding:11px 13px;font-size:13px;line-height:1.5;text-align:center}
.auth-msg.err{background:rgba(239,68,68,.16);border:1px solid rgba(239,68,68,.4);color:#fecaca}
.auth-msg.ok{background:rgba(52,211,153,.14);border:1px solid rgba(52,211,153,.4);color:#a7f3d0}
.pw-meter{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-top:8px}.pw-meter i{height:5px;border-radius:9px;background:rgba(255,255,255,.16)}
.pw-rules{margin:8px 0 0;padding:0;list-style:none;display:grid;gap:3px;font-size:12px;color:var(--muted)}.pw-rules li.ok{color:#6ee7b7}
.pin-key{width:72px;height:72px;border-radius:18px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.09);color:#fff7ed;font-size:24px;font-weight:700;cursor:pointer}
.pin-key:hover:not(:disabled){background:rgba(255,255,255,.16)}.pin-key:disabled{background:transparent;border-color:transparent;cursor:default}
@media (max-width:420px){.auth-card{padding:24px 18px 20px}}
`;

function AuthShell({ children }) {
  return (
    <div className="auth-shell">
      <style>{CSS}</style>
      <style>{AUTH_CSS}</style>
      <main className="auth-card">{children}</main>
    </div>
  );
}

const EyeIcon = ({ off }) => off
  ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22" /></svg>
  : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>;

// Campo de clave con ojito para verla. `id` enlaza la etiqueta (accesibilidad).
function PasswordField({ id, label, value, onChange, placeholder = "••••••••", autoComplete = "current-password", autoFocus = false }) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="auth-pw">
        <input id={id} className="input" type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder} autoComplete={autoComplete} autoFocus={autoFocus} required
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" className="auth-eye" onClick={() => setShow((s) => !s)} aria-pressed={show}
          aria-label={show ? "Ocultar contraseña" : "Mostrar contraseña"} title={show ? "Ocultar contraseña" : "Mostrar contraseña"}>
          <EyeIcon off={show} />
        </button>
      </div>
    </div>
  );
}

// Barrita de fuerza + lista de lo que falta. Usada al crear o cambiar la clave.
function PasswordHints({ value, email }) {
  const issues = passwordIssues(value, email);
  const score = passwordStrength(value, email);
  const colors = ["", "#ef4444", "#f59e0b", "#84cc16", "#34d399"];
  const labels = ["", "Débil", "Aceptable", "Buena", "Fuerte"];
  const rules = [
    [`Mínimo ${PASSWORD_MIN} caracteres`, value.length >= PASSWORD_MIN],
    ["Letras y números", /[a-zA-ZñÑáéíóúÁÉÍÓÚ]/.test(value) && /\d/.test(value)],
    ["Nada fácil de adivinar (1234, abcd, «password», tu correo)", value.length >= PASSWORD_MIN && !issues.some((i) => /común|repeticiones|correo/.test(i))],
  ];
  return (
    <div aria-live="polite">
      <div className="pw-meter" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} style={score >= n ? { background: colors[score] } : undefined} />)}</div>
      <div style={{ fontSize: 12, marginTop: 5, color: score ? colors[score] : "var(--dim)", minHeight: 16 }}>{score ? `Seguridad: ${labels[score]}` : ""}</div>
      <ul className="pw-rules">{rules.map(([t, ok]) => <li key={t} className={ok ? "ok" : ""}>{ok ? "✓" : "○"} {t}</li>)}</ul>
    </div>
  );
}

function SessionLogin({ onAuth, onBack }) {
  const [view, setView] = useState("login"); // login | forgot | sent
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const go = (v) => { setView(v); setError(""); setLoading(false); };

  const submitLogin = async (e) => {
    e.preventDefault();
    setLoading(true); setError("");
    try { onAuth(await supaSignIn(email, password)); }
    catch (err) { setError(err.message); setLoading(false); }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    setLoading(true); setError("");
    try { await supaRecover(email); go("sent"); }
    catch (err) { setError(err.message); setLoading(false); }
  };

  // Esta pantalla solo inicia sesión. Las cuentas se crean desde el formulario de la landing
  // (prueba gratis de 30 días, con confirmación de correo); no hay demo abierta.
  return (
    <AuthShell>
      <div className="brand-slot"><BrandMark size={58} sub="BACKOFFICE" /></div>

      {view === "login" && (
        <form onSubmit={submitLogin} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="field"><label htmlFor="login-email">Correo del restaurante</label><input id="login-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@mirestaurante.cl" autoComplete="username" required autoFocus /></div>
          <PasswordField id="login-pass" label="Contraseña" value={password} onChange={setPassword} />
          {error && <div role="alert" className="auth-msg err">{error}</div>}
          <button className="btn primary" type="submit" disabled={loading} style={{ marginTop: 2 }}>{loading ? "Verificando..." : "Ingresar"}</button>
          <button type="button" className="auth-link" onClick={() => go("forgot")}>¿Olvidaste tu contraseña?</button>
        </form>
      )}

      {view === "forgot" && (
        <form onSubmit={submitForgot} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h1>Recupera tu contraseña</h1>
          <p className="lead">Escribe el correo de tu restaurante y te enviamos un enlace para elegir una nueva.</p>
          <div className="field"><label htmlFor="forgot-email">Correo del restaurante</label><input id="forgot-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@mirestaurante.cl" autoComplete="username" required autoFocus /></div>
          {error && <div role="alert" className="auth-msg err">{error}</div>}
          <button className="btn primary" type="submit" disabled={loading}>{loading ? "Enviando..." : "Enviarme el enlace"}</button>
          <button type="button" className="auth-link quiet" onClick={() => go("login")}>← Volver a ingresar</button>
        </form>
      )}

      {view === "sent" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h1>Revisa tu correo</h1>
          <div className="auth-msg ok" role="status">Si <b>{email.trim()}</b> tiene una cuenta, te enviamos un enlace para cambiar la contraseña. Vale por una hora y sirve una sola vez.</div>
          <p className="lead">¿No llega? Mira en spam o correo no deseado. Por seguridad no te decimos si el correo existe.</p>
          <button className="btn ghost" type="button" onClick={() => go("login")}>Volver a ingresar</button>
        </div>
      )}

      {view === "login" && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, marginTop: 2 }}>
          {onBack && <button type="button" className="auth-link quiet" onClick={onBack}>← Volver</button>}
          <a className="auth-link" href={`${LANDING_URL}#registro`}>¿No tienes cuenta? Pruébalo 30 días gratis →</a>
        </div>
      )}
    </AuthShell>
  );
}

// Llegas aquí desde el enlace del correo ("Olvidé mi contraseña"). El token del enlace sirve solo
// para poner la clave nueva; después se pide entrar normalmente.
function ResetPassword({ token, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const issues = passwordIssues(pw);
  const mismatch = pw2.length > 0 && pw !== pw2;

  const submit = async (e) => {
    e.preventDefault();
    if (issues.length || pw !== pw2) return;
    setLoading(true); setError("");
    try { await supaUpdatePassword(token, pw); onDone(); }
    catch (err) { setError(err.message); setLoading(false); }
  };

  return (
    <AuthShell>
      <div className="brand-slot"><BrandMark size={58} sub="BACKOFFICE" /></div>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h1>Elige tu nueva contraseña</h1>
        <div>
          <PasswordField id="new-pass" label="Nueva contraseña" value={pw} onChange={setPw} placeholder="Mínimo 8 caracteres" autoComplete="new-password" autoFocus />
          <PasswordHints value={pw} />
        </div>
        <div>
          <PasswordField id="new-pass2" label="Repite la contraseña" value={pw2} onChange={setPw2} placeholder="Escríbela otra vez" autoComplete="new-password" />
          {mismatch && <div role="alert" style={{ color: "var(--red2)", fontSize: 12, marginTop: 6 }}>No coinciden.</div>}
        </div>
        {error && <div role="alert" className="auth-msg err">{error}</div>}
        <button className="btn primary" type="submit" disabled={loading || issues.length > 0 || pw !== pw2}>{loading ? "Guardando..." : "Guardar contraseña"}</button>
      </form>
    </AuthShell>
  );
}

function LoginEntry({ onAdminAuth, onStaffAuth, notice = "", noticeOk = false }) {
  const [mode, setMode] = useState(null);
  if (mode === "admin") return <SessionLogin onAuth={onAdminAuth} onBack={() => setMode(null)} />;
  if (mode === "employee") return <PinGate onAuth={onStaffAuth} onBack={() => setMode(null)} />;
  return (
    <AuthShell>
      <div className="brand-slot"><BrandMark size={64} sub="BACKOFFICE" /></div>
      {notice && <div role={noticeOk ? "status" : "alert"} className={`auth-msg ${noticeOk ? "ok" : "err"}`}>{notice}</div>}
      <button className="btn primary" style={{ padding: "20px 0", fontSize: 17, borderRadius: 20, lineHeight: 1.4 }} onClick={() => setMode("admin")}>
        Administrador<br /><span style={{ fontSize: 12, fontWeight: 400, opacity: .75 }}>Correo y contraseña</span>
      </button>
      <button className="btn ghost" style={{ padding: "20px 0", fontSize: 17, borderRadius: 20, lineHeight: 1.4, background: "rgba(255,255,255,.09)", border: "1px solid rgba(255,255,255,.22)", color: "#fff7ed" }} onClick={() => setMode("employee")}>
        Soy empleado<br /><span style={{ fontSize: 12, fontWeight: 400, color: "var(--muted)" }}>Ingresa con tu PIN</span>
      </button>
    </AuthShell>
  );
}

function PinGate({ onAuth, onBack }) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const reject = (msg = "PIN incorrecto") => {
    setError(msg);
    setTimeout(() => { setDigits(""); setError(""); }, 1200);
  };

  // The PIN never leaves as a comparison the browser can do: it is checked
  // server-side and comes back as a session, not as a list of staff.
  const verifyPin = async (pin) => {
    setChecking(true);
    try {
      const result = await staffPinLogin(getRestaurantId(), pin);
      if (result?.staff?.id) {
        onAuth({
          id: result.staff.id,
          name: result.staff.name,
          role: result.staff.role,
          shift: result.staff.shift || "",
          avatar: (result.staff.name || "?")[0].toUpperCase(),
          photoUrl: result.staff.avatar_url || "",
        }, result.session);
        return;
      }
      reject();
    } catch (e) {
      if (e.message === "too_many_attempts") {
        setBlocked(true);
        setTimeout(() => { setBlocked(false); setDigits(""); }, 5000);
        return;
      }
      console.error("[holu admin] staff login:", e.message);
      reject("Error de conexión. Intenta de nuevo.");
    } finally {
      setChecking(false);
    }
  };

  const handleDigit = (d) => {
    if (digits.length >= 4 || checking) return;
    const next = digits + d;
    setDigits(next);
    if (next.length === 4) verifyPin(next);
  };

  const handleDel = () => setDigits((d) => d.slice(0, -1));

  return (
    <AuthShell>
      <div className="brand-slot"><BrandMark size={52} /></div>
      <div role="status" style={{ fontSize: 14, textAlign: "center", color: blocked ? "#fca5a5" : "var(--muted)" }}>
        {blocked ? "Demasiados intentos. Espera unos minutos." : "Ingresa tu PIN de empleado"}
      </div>
      <div style={{ display: "flex", gap: 14, justifyContent: "center" }}>
        {[0,1,2,3].map((i) => (
          <div key={i} style={{ width: 16, height: 16, borderRadius: "50%", background: digits.length > i ? (error ? "#ef4444" : "#f7d37b") : "rgba(255,255,255,.22)", transition: "background .15s" }} />
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 72px)", gap: 12, justifyContent: "center" }}>
        {["1","2","3","4","5","6","7","8","9","","0","⌫"].map((k, i) => (
          <button key={i} type="button" className="pin-key" disabled={!k} aria-label={k === "⌫" ? "Borrar" : k || undefined} onClick={() => k === "⌫" ? handleDel() : k ? handleDigit(k) : null}>{k}</button>
        ))}
      </div>
      {error && <div role="alert" className="auth-msg err">{error}</div>}
      {onBack && <button type="button" className="auth-link quiet" onClick={onBack}>← Volver</button>}
    </AuthShell>
  );
}

// Los precios viven acá solo para mostrarse. El monto que se cobra de verdad lo deciden los nodos
// "Prepare Resubscription" y "Prepare Plan Change" en n8n (n8n/holu-resubscribe-prepare.code.js y
// n8n/holu-plan-change.code.js), así que una página alterada no puede suscribir por un peso.
// Si cambias un precio, cambia también landing/src/components/holu/data.ts.
const PLAN_PRICES = { basico: 14900, completo: 19900 };
const PLAN_INFO = {
  basico: { name: "Básico", blurb: "Carta QR, cocina y administración (caja, equipo y boleta)." },
  completo: { name: "Completo", blurb: "Todo lo del Básico, más delivery con pago por MercadoPago." },
};

// Lo que hace cada botón de plan: cambiar el plan de una suscripción activa, o suscribirse (prueba / vencida).
const postPlan = async (path, body) => {
  const res = await fetch(buildWebhookUrl(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error("sin respuesta");
  return data;
};

// "Mi plan" en Ajustes: ver el plan, subir a Completo o volver a Básico.
function PlanPanel({ authToken, email, onPlanChanged }) {
  const [info, setInfo] = useState(undefined); // undefined = cargando · null = no se pudo leer
  const [confirm, setConfirm] = useState(null); // plan al que se quiere pasar
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    try { const r = await supaRpc("access_state", {}, authToken); setInfo((Array.isArray(r) ? r[0] : r) || null); }
    catch { setInfo(null); }
  };
  useEffect(() => { load(); }, []);

  const sub = info?.subscription_status;
  const subscribed = sub === "authorized";
  const current = subscribed ? (info?.plan === "completo" ? "completo" : "basico") : null;
  const manual = info && !subscribed && sub !== "pending" && info.state === "active";
  const onTrial = info && info.state === "trial" && !subscribed && sub !== "pending";

  const change = async (plan) => {
    setBusy(true); setMsg(null);
    try {
      const d = await postPlan("subscription-change-plan", { plan, access_token: await freshToken(authToken) });
      if (!d.ok) throw new Error("rechazado");
      setConfirm(null);
      setMsg({ ok: true, text: d.changed === false ? "Ya estabas en ese plan." : `Listo: ahora estás en el plan ${PLAN_INFO[plan].name}.` });
      await load();
      if (d.changed !== false && onPlanChanged) onPlanChanged(plan);
    } catch { setMsg({ ok: false, text: "No se pudo cambiar el plan. Inténtalo de nuevo o escríbenos por WhatsApp." }); }
    setBusy(false);
  };

  const subscribe = async (plan) => {
    setBusy(true); setMsg(null);
    try {
      const d = await postPlan("subscription-resubscribe", { restaurant_id: getRestaurantId(), payer_email: email, plan, access_token: await freshToken(authToken) });
      if (!d.init_point) throw new Error("sin enlace");
      window.location.href = d.init_point;
    } catch { setMsg({ ok: false, text: "No se pudo abrir el pago. Inténtalo de nuevo o escríbenos por WhatsApp." }); setBusy(false); }
  };

  const wa = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent("Hola! Quiero cambiar mi plan de HOLU")}`;
  const nextPay = info?.next_payment_date ? new Date(info.next_payment_date).toLocaleDateString("es-CL", { day: "numeric", month: "long" }) : null;

  return (
    <div className="panel" id="mi-plan" style={{ marginBottom: 14 }}>
      <div className="panel-head"><h2>Mi plan</h2>{subscribed && <span className="badge green">Activo</span>}{onTrial && <span className="badge">Prueba gratis · {info.days_left} {Number(info.days_left) === 1 ? "día" : "días"}</span>}</div>
      {info === undefined && <p style={{ color: "var(--muted)", margin: 0 }}>Cargando…</p>}
      {info === null && <p style={{ color: "var(--muted)", margin: 0 }}>No se pudo leer tu plan ahora. Recarga la página en un momento.</p>}
      {manual && <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>Tu cuenta fue activada por el equipo de HOLU. Para cambiar de plan escríbenos por <a href={wa} target="_blank" rel="noreferrer" style={{ color: "var(--gold2)" }}>WhatsApp</a>.</p>}
      {sub === "pending" && <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>Tienes una suscripción esperando confirmación de MercadoPago. En cuanto se apruebe, aquí verás tu plan.</p>}
      {(subscribed || onTrial) && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 12 }}>
            {["basico", "completo"].map((k) => {
              const isCur = current === k;
              return (
                <div key={k} style={{ border: `1px solid ${isCur ? "rgba(247,211,123,.55)" : "var(--line)"}`, background: isCur ? "rgba(247,211,123,.08)" : "rgba(var(--surface-rgb),.03)", borderRadius: 16, padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                    <strong style={{ fontSize: 16 }}>{PLAN_INFO[k].name}</strong>
                    {isCur && <span className="badge green" style={{ fontSize: 11 }}>Tu plan</span>}
                  </div>
                  <div style={{ fontWeight: 900, fontSize: 22, color: "var(--gold2)" }}>{money(PLAN_PRICES[k])}<small style={{ color: "var(--muted)", fontWeight: 600, fontSize: 12 }}>/mes</small></div>
                  <div style={{ color: "var(--muted)", fontSize: 12.5, lineHeight: 1.5, flex: 1 }}>{PLAN_INFO[k].blurb}</div>
                  {subscribed && !isCur && confirm !== k && <button className={`btn ${k === "completo" ? "primary" : "ghost"}`} disabled={busy} onClick={() => { setConfirm(k); setMsg(null); }}>{k === "completo" ? "Pasar a Completo" : "Volver a Básico"}</button>}
                  {subscribed && !isCur && confirm === k && (
                    <div style={{ display: "grid", gap: 8 }}>
                      <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
                        {k === "completo"
                          ? <>Delivery se activa <b>ahora</b>. Tu suscripción pasa a <b>{money(PLAN_PRICES.completo)}/mes</b> desde tu próximo cobro{nextPay ? ` (${nextPay})` : ""}.</>
                          : <>Delivery se <b>desactiva ahora</b>. Tu suscripción baja a <b>{money(PLAN_PRICES.basico)}/mes</b> desde tu próximo cobro{nextPay ? ` (${nextPay})` : ""}.</>}
                      </p>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn primary" style={{ flex: 1, minHeight: 44 }} disabled={busy} onClick={() => change(k)}>{busy ? "Cambiando..." : "Confirmar"}</button>
                        <button className="btn ghost" style={{ minHeight: 44 }} disabled={busy} onClick={() => setConfirm(null)}>Cancelar</button>
                      </div>
                    </div>
                  )}
                  {onTrial && <button className={`btn ${k === "completo" ? "primary" : "ghost"}`} disabled={busy} onClick={() => subscribe(k)}>{busy ? "Abriendo MercadoPago..." : `Suscribirme al ${PLAN_INFO[k].name}`}</button>}
                </div>
              );
            })}
          </div>
          {onTrial && <p style={{ color: "var(--dim)", fontSize: 12, margin: "10px 0 0" }}>Hoy estás en la prueba gratis (con las funciones del plan Básico). Cobro mensual automático; cancelas cuando quieras desde MercadoPago.</p>}
        </>
      )}
      {msg && <div role={msg.ok ? "status" : "alert"} style={{ marginTop: 12, borderRadius: 12, padding: "10px 14px", fontSize: 13, background: msg.ok ? "rgba(52,211,153,.12)" : "rgba(239,68,68,.12)", border: `1px solid ${msg.ok ? "rgba(52,211,153,.3)" : "rgba(239,68,68,.3)"}`, color: msg.ok ? "var(--green)" : "var(--red2)" }}>{msg.text}</div>}
    </div>
  );
}

function TrialBlockedScreen({ restaurantName, onActivate, ownerEmail, subscriptionStatus, accessToken }) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [plan, setPlan] = useState("basico");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setLoading(true); setError("");
    const ok = await onActivate(code.trim().toUpperCase());
    if (!ok) setError("Código incorrecto. Escríbenos por WhatsApp para obtenerlo.");
    setLoading(false);
  };

  // Hands off to MercadoPago's checkout. Access only opens once MercadoPago
  // calls back to say the subscription is authorized, never on returning here.
  const startSubscription = async () => {
    setPaying(true); setPayError("");
    try {
      const res = await fetch(buildWebhookUrl("subscription-resubscribe"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurant_id: getRestaurantId(), payer_email: ownerEmail, plan, access_token: await freshToken(accessToken) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.init_point) throw new Error("sin enlace de pago");
      window.location.href = data.init_point;
    } catch (e) {
      setPayError("No se pudo abrir el pago. Intenta de nuevo o escríbenos por WhatsApp.");
      setPaying(false);
    }
  };

  const waText = encodeURIComponent(`Hola! Quiero activar mi cuenta Holu - Restaurante: ${restaurantName}`);
  const base = { minHeight:"100vh", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", background:"var(--bg)", gap:24, padding:20 };

  return (
    <div style={base}>
      <style>{CSS}</style>
      <BrandMark size={64} sub="BACKOFFICE" />
      <div style={{ width:"min(400px,100%)", background:"rgba(var(--surface-rgb),.04)", border:"1px solid rgba(var(--surface-rgb),.1)", borderRadius:16, padding:28, display:"flex", flexDirection:"column", gap:16, textAlign:"center" }}>
        <div style={{ fontSize:40 }}>🔒</div>
        <div>
          <div style={{ fontSize:18, fontWeight:700, marginBottom:6 }}>Período de prueba terminado</div>
          <div style={{ color:"var(--muted)", fontSize:13, lineHeight:1.6 }}>
            Los 30 días gratuitos de <strong>{restaurantName || "tu restaurante"}</strong> han vencido.<br />
            Activa tu cuenta y sigue usando HOLU hoy mismo.
          </div>
        </div>

        {subscriptionStatus === "pending" && (
          <div style={{ background:"rgba(251,191,36,.12)", border:"1px solid rgba(251,191,36,.3)", borderRadius:10, padding:"10px 14px", fontSize:12.5, lineHeight:1.5, color:"var(--muted)" }}>
            Ya tienes una suscripción esperando confirmación de MercadoPago. En cuanto se apruebe el cobro, tu cuenta se abre sola.
          </div>
        )}

        <div role="radiogroup" aria-label="Elige tu plan" style={{ display:"grid", gap:8 }}>
          {["basico", "completo"].map((k) => (
            <button key={k} type="button" role="radio" aria-checked={plan === k} onClick={() => setPlan(k)}
              style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, padding:"14px 16px", borderRadius:12, textAlign:"left", cursor:"pointer", color:"inherit", font:"inherit",
                background: plan === k ? "rgba(247,211,123,.12)" : "rgba(var(--surface-rgb),.04)", border: `1px solid ${plan === k ? "rgba(247,211,123,.55)" : "rgba(var(--surface-rgb),.14)"}` }}>
              <span>
                <strong style={{ display:"block", fontSize:14 }}><span aria-hidden="true">{plan === k ? "● " : "○ "}</span>{PLAN_INFO[k].name}</strong>
                <small style={{ color:"var(--muted)", fontSize:11.5, lineHeight:1.4 }}>{PLAN_INFO[k].blurb}</small>
              </span>
              <span style={{ whiteSpace:"nowrap", fontWeight:900, color:"var(--gold2)" }}>{money(PLAN_PRICES[k])}<small style={{ color:"var(--muted)", fontWeight:600 }}>/mes</small></span>
            </button>
          ))}
        </div>

        {payError && <div style={{ color:"var(--red2)", fontSize:13 }}>{payError}</div>}
        <button className="btn primary" onClick={startSubscription} disabled={paying} style={{ padding:"14px 20px", fontSize:15 }}>
          {paying ? "Abriendo MercadoPago..." : "Suscribirme con MercadoPago"}
        </button>
        <div style={{ color:"var(--dim)", fontSize:11.5, lineHeight:1.5 }}>
          Cobro mensual automático. Puedes cancelarlo cuando quieras desde MercadoPago.
        </div>

        <div style={{ borderTop:"1px solid rgba(var(--surface-rgb),.1)", paddingTop:16, display:"flex", flexDirection:"column", gap:12 }}>
        <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${waText}`} target="_blank" rel="noreferrer"
           style={{ background:"#25d366", color:"#fff", padding:"12px 20px", borderRadius:10, fontWeight:700, fontSize:14, textDecoration:"none", display:"block" }}>
          Contactar por WhatsApp →
        </a>
        <form onSubmit={handleSubmit} style={{ display:"flex", flexDirection:"column", gap:10 }}>
          <div className="field">
            <label>Código de activación</label>
            <input className="input" value={code} onChange={e => setCode(e.target.value)}
              placeholder="HOLU-XXXX" autoCapitalize="characters"
              style={{ textAlign:"center", letterSpacing:".1em", fontSize:16 }} />
          </div>
          {error && <div style={{ color:"var(--red2)", fontSize:13 }}>{error}</div>}
          <button className="btn primary" type="submit" disabled={loading || !code.trim()}>
            {loading ? "Verificando..." : "Activar cuenta"}
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}

function EmailUnverifiedScreen({ restaurantName, ownerEmail }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleResend = async () => {
    setSending(true); setError(""); setSent(false);
    try {
      const res = await fetch(buildWebhookUrl("resend-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurant_id: getRestaurantId() }),
      });
      if (!res.ok) throw new Error("fail");
      setSent(true);
    } catch {
      setError("No pudimos reenviar el correo. Intenta de nuevo en un momento.");
    } finally {
      setSending(false);
    }
  };

  const base = { minHeight:"100vh", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", background:"var(--bg)", gap:24, padding:20 };

  return (
    <div style={base}>
      <style>{CSS}</style>
      <BrandMark size={64} sub="BACKOFFICE" />
      <div style={{ width:"min(400px,100%)", background:"rgba(var(--surface-rgb),.04)", border:"1px solid rgba(var(--surface-rgb),.1)", borderRadius:16, padding:28, display:"flex", flexDirection:"column", gap:16, textAlign:"center" }}>
        <div style={{ fontSize:40 }}>✉️</div>
        <div>
          <div style={{ fontSize:18, fontWeight:700, marginBottom:6 }}>Confirma tu correo para entrar</div>
          <div style={{ color:"var(--muted)", fontSize:13, lineHeight:1.6 }}>
            Te mandamos un correo a <strong>{ownerEmail || "tu casilla"}</strong> con un link para activar
            el acceso de <strong>{restaurantName || "tu restaurante"}</strong>. Ábrelo y confirma — el panel
            se habilita al instante.
          </div>
        </div>
        {sent && <div style={{ color:"var(--green)", fontSize:13 }}>Listo, te reenviamos el correo. Revisa tu bandeja (y spam).</div>}
        {error && <div style={{ color:"var(--red2)", fontSize:13 }}>{error}</div>}
        <button className="btn primary" onClick={handleResend} disabled={sending}>
          {sending ? "Reenviando..." : "Reenviar correo"}
        </button>
        <div style={{ color:"var(--dim)", fontSize:11.5, lineHeight:1.5 }}>
          ¿No te llega? Puedes pedir que te reenvíen el link cada 2 minutos.
        </div>
      </div>
    </div>
  );
}

export default function HoluAdmin() {
  const [session, setSession] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem("holu:session") || "null");
      if (!s) return null;
      // Validate the session belongs to this Supabase project. The ref lives in
      // the decoded iss claim, not in the raw (base64) token text.
      const payload = JSON.parse(atob(s.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      const projectRef = SUPABASE_URL.replace(/^https?:\/\//, "").split(".")[0];
      const issuedHere = payload.iss === "supabase" || String(payload.iss || "").includes(projectRef);
      if (!issuedHere) {
        localStorage.removeItem("holu:session");
        return null;
      }
      // Tokens issued before restaurant_id moved to app_metadata don't carry it:
      // RLS would return empty lists for them, so send them back to the login.
      if (!payload.app_metadata?.restaurant_id) {
        localStorage.removeItem("holu:session");
        return null;
      }
      s.restaurant_id = payload.app_metadata.restaurant_id;
      // El vencimiento sale del propio token (la sesión de empleados guarda segundos y la de
      // administradores milisegundos). Una sesión vencida con refresh_token se renueva sola.
      s.expires_at = jwtExpMs(s.access_token) || s.expires_at;
      if (s.expires_at && s.expires_at < Date.now() && !s.refresh_token) {
        localStorage.removeItem("holu:session");
        return null;
      }
      if (s.restaurant_id) setRestaurantId(s.restaurant_id);
      setLiveSession(s);
      return s;
    } catch { localStorage.removeItem("holu:session"); return null; }
  });
  const [authed, setAuthed] = useState(() => {
    try {
      const staff = JSON.parse(sessionStorage.getItem("holu:staff") || "null");
      return staff || null;
    } catch { return null; }
  });
  const [role, setRole] = useState(authed?.role || "camarero");
  const [staffId, setStaffId] = useState(authed?.id || null);
  const [tab, setTab] = useState("dashboard");
  const [restaurantName, setRestaurantName] = useState("");
  const [trialInfo, setTrialInfo] = useState(null);
  // undefined = still loading, null = confirmed unverified, string = verified.
  // Only an explicit null blocks the panel — never the loading state, or every
  // owner would flash the "confirm your email" screen on each page refresh.
  const [emailVerifiedAt, setEmailVerifiedAt] = useState(undefined);
  // Delivery is a paid "a medida" extra, not part of the base plan — the
  // Delivery tab only shows up for restaurants that actually have it
  // configured, so a base-plan restaurant doesn't see a feature it never
  // bought sitting idle in its own sidebar.
  const [deliveryEnabled, setDeliveryEnabled] = useState(false);
  const state = useBackofficeState(session?.access_token || null);
  const logoutRef = useRef(null);
  const [loginNotice, setLoginNotice] = useState(INITIAL_NOTICE);
  const [recovery, setRecovery] = useState(INITIAL_RECOVERY?.token ? INITIAL_RECOVERY : null);

  // Renovación de la sesión: el panel se queda abierto todo el turno y el token dura 1 hora.
  useEffect(() => {
    SESSION_HOOKS.onRefreshed = (next) => setSession(next);
    SESSION_HOOKS.onLost = () => { if (logoutRef.current) logoutRef.current("Tu sesión venció. Vuelve a entrar."); };
    return () => { SESSION_HOOKS.onRefreshed = null; SESSION_HOOKS.onLost = null; };
  }, []);
  useEffect(() => {
    if (!session?.access_token) return undefined;
    const token = session.access_token;
    const check = () => {
      const exp = jwtExpMs(latestToken(token));
      if (exp && exp - Date.now() < 5 * 60_000) refreshSession(token);
    };
    const exp = jwtExpMs(token);
    const timer = setTimeout(check, exp ? Math.max(5_000, exp - Date.now() - 5 * 60_000) : 30 * 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    check();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, [session?.access_token]);

  // Load restaurant name + trial status as soon as we have an auth token.
  // The restaurants table is no longer readable with the anon key, so the login
  // screen gets the name from restaurant_public(), which exposes only branding.
  useEffect(() => {
    if (session?.access_token) {
      supaFetch(`restaurants?id=eq.${getRestaurantId()}&select=name,legal_name,rut,address,phone,website,google_review_url,trial_ends_at,activated_at,settings,email_verified_at&limit=1`, {}, session.access_token)
        .then((rows) => {
          const r = Array.isArray(rows) ? rows[0] : null;
          if (!r) return;
          if (r.name) setRestaurantName(r.name);
          setEmailVerifiedAt(r.email_verified_at || null);
          setDeliveryEnabled(!!r.settings?.delivery?.enabled);
          // Receipts and the cash-closing report read this, so it has to be the
          // restaurant's own legal identity, never a placeholder.
          setLiveRestaurant({
            name: r.name || "",
            legalName: r.legal_name || "",
            rut: r.rut || "",
            address: r.address || "",
            phone: r.phone || "",
            website: r.website || "",
            googleReviewUrl: r.google_review_url || "",
          });
        })
        .catch(() => {});
      // Whether the restaurant may work today is decided in the database, which
      // weighs the trial, a live MercadoPago subscription and manual activation
      // together. Computing it here from trial_ends_at alone would keep letting
      // in a restaurant whose subscription was cancelled.
      supaRpc("access_state", {}, session.access_token)
        .then((rows) => {
          const a = Array.isArray(rows) ? rows[0] : rows;
          if (a) setTrialInfo(a);
        })
        .catch(() => {});
      return;
    }
    supaRpc("restaurant_public", { p_id: getRestaurantId() }, null)
      .then((rows) => {
        const row = Array.isArray(rows) ? rows[0] : rows;
        if (row?.name) setRestaurantName(row.name);
      })
      .catch(() => {});
  }, [session?.access_token]);

  const trialStatus = useMemo(() => {
    if (!trialInfo) return { blocked: false, daysLeft: null, state: null };
    const state = trialInfo.state;
    return {
      state,
      blocked: state === "expired",
      // Only a running trial has a countdown worth showing.
      daysLeft: state === "trial" ? Number(trialInfo.days_left ?? 0) : null,
      subscriptionStatus: trialInfo.subscription_status || null,
    };
  }, [trialInfo]);

  // Driven by the same ROLE_TABS table the sidebar renders from: a role can
  // only land on a tab it was actually given a button for.
  const allowedTabIds = new Set(
    (ROLE_TABS[role] || WAITER_TABS)
      .filter(([id]) => id !== "delivery" || deliveryEnabled)
      .map(([id]) => id)
  );
  const safeTab = role === "cocina" ? "kitchen" : (allowedTabIds.has(tab) ? tab : (ROLE_HOME[role] || "dashboard"));

  // useMemo MUST be before any conditional return (Rules of Hooks)
  const content = useMemo(() => {
    switch (safeTab) {
      case "tables": return <TablesView role={role} staffId={staffId} state={state} onGoToQr={() => setTab("qr")} />;
      case "orders": return <OrdersView role={role} staffId={staffId} state={state} />;
      case "kitchen": return <KitchenView state={state} />;
      case "calls": return <CallsView role={role} staffId={staffId} state={state} />;
      case "messages": return <MessagesView role={role} staffId={staffId} state={state} />;
      case "sales": return <CashClosingView state={state} staffId={staffId} role={role} />;
      case "revenue": return <SalesView authToken={state.authToken} />;
      case "profit": return <ProfitView state={state} rpc={supaRpc} money={money} />;
      case "staff": return <StaffView state={state} />;
      case "inventory": return <InventoryView state={state} />;
      case "qr": return <QRView state={state} />;
      case "menu": return <MenuView state={state} />;
      case "delivery": return <DeliveryView authToken={state.authToken} />;
      case "reviews": return <ReviewsView role={role} staffId={staffId} authToken={state.authToken} />;
      case "settings": return <SettingsView state={state} role={role} canChangePassword={authed?.id === "a1"} accountEmail={session?.email || ""} onRestaurantNameChange={setRestaurantName} onDeliveryEnabledChange={setDeliveryEnabled} />;
      default: return <Dashboard role={role} staffId={staffId} state={state} onGoToCaja={() => setTab("sales")} onGoToProfit={() => setTab("profit")} />;
    }
  }, [safeTab, role, staffId, state]);

  const handleSessionAuth = (sess) => {
    // The restaurant_id in the admin's JWT wins over the build-time default.
    if (sess?.restaurant_id) setRestaurantId(sess.restaurant_id);
    if (sess?.access_token) sess = { ...sess, expires_at: jwtExpMs(sess.access_token) || sess.expires_at };
    setLiveSession(sess);
    try { localStorage.setItem("holu:session", JSON.stringify(sess)); } catch {}
    setSession(sess);
  };

  const handleStaffAuth = (staff, staffSession = null) => {
    // A PIN login now carries a real Supabase session, so the employee's own
    // restaurant_id claim drives every query they make from here on.
    if (staffSession?.access_token) handleSessionAuth(staffSession);
    else if (!session?.access_token) {
      // Sin sesión de Supabase el panel quedaría como visitante anónimo: listas vacías y
      // todo lo que se guarda rechazado sin avisar. Mejor no entrar y decirlo.
      setLoginNotice("No se pudo iniciar una sesión segura. Inténtalo de nuevo en un momento.");
      return;
    }
    setLoginNotice("");
    try { sessionStorage.setItem("holu:staff", JSON.stringify(staff)); } catch {}
    setAuthed(staff);
    setRole(staff.role);
    setStaffId(staff.id);
    setTab(ROLE_HOME[staff.role] || "dashboard");
  };

  const handleAdminAuth = (sess) => {
    const adminStaff = { id: "a1", name: "Admin", role: "admin", shift: "Full", avatar: "A", photoUrl: "" };
    // La sesión viaja junto con el usuario: handleStaffAuth la guarda y exige que exista.
    handleStaffAuth(adminStaff, sess);
  };

  const handleLogout = (msg) => {
    setLiveSession(null);
    setLoginNotice(typeof msg === "string" ? msg : "");
    try {
      localStorage.removeItem("holu:session");
      sessionStorage.removeItem("holu:staff");
      sessionStorage.removeItem("holu:restaurant");
    } catch {}
    setRestaurantId(DEFAULT_RESTAURANT_ID);
    setSession(null);
    setAuthed(null);
    setRole("camarero");
    setStaffId(null);
  };

  logoutRef.current = handleLogout;
  useEffect(() => {
    if (authed && !session?.access_token) {
      try { sessionStorage.removeItem("holu:staff"); } catch {}
      setAuthed(null);
      setLoginNotice((n) => n || "Tu sesión venció. Vuelve a entrar.");
    }
  }, [authed, session]);

  const handleActivate = async (code) => {
    try {
      const result = await supaRpc("activate_restaurant", { p_code: code }, session?.access_token);
      const ok = result === true || result?.[0] === true;
      if (ok) setTrialInfo((prev) => ({ ...prev, activated_at: new Date().toISOString() }));
      return ok;
    } catch { return false; }
  };

  // Sin sesión de Supabase no hay panel: antes, si el token vencía y la página se recargaba, el
  // panel seguía abierto "como" el usuario pero hablando como anónimo (sin datos, sin poder
  // guardar nada y sin avisar).
  // Enlace del correo "Olvidé mi contraseña": primero se elige la clave nueva, aunque haya otra sesión abierta.
  if (recovery?.token) return <ResetPassword token={recovery.token} onDone={() => {
    try {
      localStorage.removeItem("holu:session"); sessionStorage.removeItem("holu:staff");
      sessionStorage.setItem("holu:flash", "Contraseña actualizada. Ya puedes ingresar con la nueva.");
    } catch {}
    window.location.replace("/");
  }} />;

  if (!authed || !session?.access_token) return <LoginEntry notice={loginNotice} noticeOk={loginNotice.startsWith("Contraseña actualizada")} onAdminAuth={handleAdminAuth} onStaffAuth={handleStaffAuth} />;

  if (session && emailVerifiedAt === null) {
    return <EmailUnverifiedScreen restaurantName={restaurantName} ownerEmail={session?.email || ""} />;
  }

  if (session && trialStatus.blocked) {
    return <TrialBlockedScreen restaurantName={restaurantName} onActivate={handleActivate} ownerEmail={session?.email || ""} subscriptionStatus={trialStatus.subscriptionStatus} accessToken={session?.access_token} />;
  }

  const trialBanner = session && trialStatus.daysLeft !== null && !trialStatus.blocked && trialStatus.daysLeft <= 7
    ? <div style={{ background: trialStatus.daysLeft <= 3 ? "rgba(239,68,68,.15)" : "rgba(251,191,36,.12)", border:`1px solid ${trialStatus.daysLeft<=3?"rgba(239,68,68,.3)":"rgba(251,191,36,.3)"}`, borderRadius:10, padding:"10px 16px", fontSize:13, display:"flex", alignItems:"center", gap:12, margin:"0 0 12px" }}>
        <span>⚠️</span>
        <span>Tu prueba gratuita vence en <strong>{trialStatus.daysLeft} {trialStatus.daysLeft === 1 ? "día" : "días"}</strong>. <a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noreferrer" style={{ color:"var(--gold2)" }}>Activa tu cuenta →</a></span>
      </div>
    : null;

  return <Layout role={role} staffId={staffId} tab={safeTab} setTab={setTab} onLogout={handleLogout} authed={authed} restaurantName={restaurantName} deliveryEnabled={deliveryEnabled}>
    <Topbar role={role} staffId={staffId} authed={authed} restaurantName={restaurantName} />
    {trialBanner}
    {content}
  </Layout>;
}
