"use client";

import { useState, useEffect, useRef } from "react";
import { faqs } from "@/lib/faqs";

const Icons = {
  phone: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/></svg>,
  users: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  chef: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 1.05-1.54 5 5 0 0 1 7.08 0A5.11 5.11 0 0 1 16.59 6 4 4 0 0 1 18 13.87V21H6Z"/><line x1="6" y1="17" x2="18" y2="17"/></svg>,
  monitor: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>,
  check: <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="2,7 5.5,10.5 12,3"/></svg>,
  gift: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>,
  message: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
  success: <svg width="52" height="52" viewBox="0 0 52 52" fill="none"><circle cx="26" cy="26" r="24" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2"/><path d="M15 26l8 8 14-14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  delivery: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/></svg>,
  telegram: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>,
  server: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><line x1="6" y1="7" x2="6.01" y2="7"/><line x1="6" y1="17" x2="6.01" y2="17"/></svg>,
};

const metrics = [
  ["30 días", "gratis, sin tarjeta"],
  ["$19.990", "al mes, todo incluido"],
  ["3 en 1", "carta QR, cocina y administración"],
];

const benefits = [
  "Tus clientes piden solos desde el QR de la mesa: menos esperas y menos errores al tomar el pedido.",
  "Una carta con fotos, alérgenos y notas por plato que cambias al instante, sin reimprimir nada.",
  "La cocina recibe cada pedido al instante, sin papelitos ni gritos.",
  "Si un cliente no usa el QR, el camarero le toma el pedido desde su celular; en el mostrador cobras en el momento.",
  "Caja con turnos, propinas, cuenta dividida y cuadre de efectivo. Boleta electrónica con tu propia cuenta de Tuu.",
  "Cada persona del equipo entra con su PIN y ve solo lo suyo.",
];

// Precio único de la sección "#precios" (activación manual por WhatsApp).
// Es el MISMO monto que cobra n8n de verdad al reactivar una cuenta vencida
// (nodo "Prepare Resubscription") — en CLP, sin convertir, para que coincida
// con lo que se ve al pagar. Si cambias este número, cambia también el de
// n8n y el de admin.jsx (PLAN_PRICE).
const PLAN = {
  name: "HOLU Completo",
  monthly: 19990,
  annual: 199900, // 10 meses de 12 = "2 meses gratis"
  blurb: "Carta QR, cocina y administración: todo tu restaurante en un solo sistema.",
  features: [
    "Mesas con QR y carta digital con fotos, alérgenos y notas por plato",
    "Camareros con su PIN, sus mesas y toma de pedidos desde el celular",
    "Pantalla de cocina en vivo, sin papel",
    "Caja con turnos, propinas, cuenta dividida y cuadre de efectivo",
    "Boleta electrónica con tu propia cuenta de Tuu",
    "Venta de mostrador para clientes sin mesa",
    "Administración: carta, inventario, reportes y equipo",
  ],
};


function clp(n: number) {
  return `$${n.toLocaleString("es-CL")}`;
}

// Imagen de un plato. Se usa la foto /platos/<nombre>.jpg; si el archivo no existe (o falla),
// cae a la ilustración /platos/<nombre>.svg. Sin sondeos ni parpadeo al cargar.
function DishImg({ name, alt }: { name: string; alt: string }) {
  const [src, setSrc] = useState(`/platos/${name}.jpg`);
  const ref = useRef<HTMLImageElement>(null);
  // El error puede ocurrir antes o después de hidratar (y con loading="lazy" ocurre al hacer scroll),
  // así que se escucha el evento directo en el elemento y también se revisa si ya falló.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fallback = () => setSrc(`/platos/${name}.svg`);
    if (el.complete && el.naturalWidth === 0 && el.currentSrc) fallback();
    el.addEventListener("error", fallback);
    return () => el.removeEventListener("error", fallback);
  }, [name]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt={alt} loading="lazy" width={800} height={800} />;
}

// Videos de "Míralo en acción". Se suben a landing/public/videos/ (mp4 corto, sin audio o con
// subtítulos grabados). Mientras un archivo no exista, la tarjeta muestra "Video en preparación".
const VIDEOS = [
  { src: "/videos/mesa-qr.mp4", poster: "/videos/mesa-qr.jpg", ratio: "tall", eyebrow: "Tu cliente", title: "Escanea, mira la carta y pide", desc: "El cliente escanea el QR de su mesa, ve tu carta con fotos y alérgenos, agrega sus platos y los envía a cocina. Sin esperar al camarero." },
  { src: "/videos/camarero.mp4", poster: "/videos/camarero.jpg", ratio: "wide", eyebrow: "Tu equipo", title: "El camarero toma el pedido en segundos", desc: "Para quien no usa el QR: eliges la mesa, tocas los platos, agregas una nota y se envía a cocina. También sirve para vender en el mostrador." },
  { src: "/videos/cocina.mp4", poster: "/videos/cocina.jpg", ratio: "wide", eyebrow: "Cocina", title: "La cocina lo ve al instante", desc: "Los pedidos llegan a la pantalla de cocina en vivo, con las notas de cada plato. Sin papelitos y sin gritar la comanda." },
  { src: "/videos/caja.mp4", poster: "/videos/caja.jpg", ratio: "wide", eyebrow: "Caja", title: "Cobra, divide la cuenta y cierra el turno", desc: "Abres la caja, cobras en efectivo, tarjeta o transferencia, divides la cuenta entre varios y cierras el turno con el cuadre de efectivo." },
];

function VideoCard({ v, i }: { v: (typeof VIDEOS)[number]; i: number }) {
  // El video se pide directo (poster + preload liviano). Solo si el navegador no
  // puede cargarlo se muestra "Video en preparación".
  const [failed, setFailed] = useState(false);
  return (
    <article className="video-card reveal" style={{ ["--d" as string]: i }}>
      <div className="video-frame">
        {!failed ? (
          <video src={v.src} poster={v.poster} autoPlay muted loop playsInline preload="metadata" aria-label={v.title} onError={() => setFailed(true)} />
        ) : (
          <div className="video-ph">
            <span className="video-play" aria-hidden="true">▶</span>
            <b>Video en preparación</b>
            <small>{v.title}</small>
          </div>
        )}
      </div>
      <div className="video-info">
        <span className="label">{v.eyebrow}</span>
        <h3>{v.title}</h3>
        <p>{v.desc}</p>
      </div>
    </article>
  );
}

// Sección con foto de fondo (una por cada pieza del producto). La foto es una <img> real
// (alt para SEO, carga diferida) detrás de un degradado que deja el texto legible.
function PhotoSection({ id, photo, alt, pos = "center", side = "left", children }: { id: string; photo: string; alt: string; pos?: string; side?: "left" | "right"; children: React.ReactNode }) {
  return (
    <section id={id} className="photo-section">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="photo-bg" src={`/fotos/${photo}.webp`} alt={alt} loading="lazy" decoding="async" width={1254} height={1254} style={{ objectPosition: pos }} />
      <div className={`photo-shade ${side}`} />
      <div className={`container photo-in ${side}`}>{children}</div>
    </section>
  );
}

// Sección con captura real del producto (en vez de foto de stock): texto a un lado y la
// pantalla de HOLU enmarcada al otro. `flip` invierte los lados para variar el ritmo.
function ShotSection({ id, shot, alt, flip = false, children }: { id: string; shot: string; alt: string; flip?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} className={`shot-section${flip ? " flip" : ""}`}>
      <div className="container shot-grid">
        {children}
        <figure className="shot-frame reveal">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <picture>
            {/* En móvil se usa un recorte de la zona útil para que el texto de la pantalla se lea. */}
            <source media="(max-width:760px)" srcSet={`/capturas/${shot}-m.webp`} />
            <img src={`/capturas/${shot}.webp`} alt={alt} loading="lazy" decoding="async" width={1280} height={680} />
          </picture>
        </figure>
      </div>
    </section>
  );
}

// Carta de ejemplo de la sección "Una carta que da hambre".
const DISHES = [
  { img: "ceviche", name: "Ceviche de reineta", desc: "Cítricos, cebolla morada y cilantro", price: 9900, tag: "TOP" },
  { img: "empanada", name: "Empanada de pino", desc: "Masa casera, horno de barro", price: 4500, tag: "" },
  { img: "lomo", name: "Lomo a lo pobre", desc: "Papas fritas, cebolla y huevo", price: 15900, tag: "TOP" },
  { img: "pastel", name: "Pastel de choclo", desc: "En greda, con pino tradicional", price: 13900, tag: "CHEF" },
  { img: "leche", name: "Leche asada", desc: "Caramelo natural", price: 5500, tag: "" },
  { img: "pisco", name: "Pisco sour", desc: "Pisco 35°, limón de pica", price: 6900, tag: "TOP" },
];

const flow = [
  ["1", "Cliente escanea QR",                 "El cliente entra automáticamente a la experiencia de su mesa."],
  ["2", "Cliente pide o llama al camarero",   "Los pedidos, llamados y solicitudes llegan al instante."],
  ["3", "Cocina y equipo reciben en vivo",    "La cocina recibe pedidos organizados automáticamente y actualiza el estado del plato en segundos."],
  ["4", "Administración controla todo",       "Ventas, propinas, caja, cocina y operación conectados desde cualquier dispositivo."],
];

const ORDERS = [
  { id: "ORD-0042", mesa: "Mesa 5", items: "2 hamburguesas · 1 limonada", status: "Preparando", c: "#b3781c" },
  { id: "ORD-0041", mesa: "Mesa 2", items: "1 pasta · 2 aguas",           status: "Listo ✓",    c: "#0f9d63" },
  { id: "ORD-0040", mesa: "Mesa 7", items: "3 tacos · 1 cerveza",         status: "Servido",     c: "#2f6fe0" },
  { id: "ORD-0039", mesa: "Mesa 1", items: "1 salmón · 1 vino tinto",     status: "Cobrado",     c: "#6b5c47" },
];

// Ciclo de vida del primer pedido en el mockup del hero: se anima solo,
// mostrando cómo entra un pedido y cómo termina cobrado.
const HERO_DEMO_STEPS = [
  { status: "Nuevo pedido", c: "#2f6fe0" },
  { status: "Preparando",   c: "#b3781c" },
  { status: "Listo ✓",      c: "#0f9d63" },
  { status: "Cobrado ✓",    c: "#6b5c47" },
];

const TABLES = [
  { n: 1, s: "Libre",   bg: "rgba(36,26,12,.035)",  tc: "#8a7a63" },
  { n: 2, s: "Activa",  bg: "rgba(179,120,28,.1)",  tc: "#b3781c" },
  { n: 3, s: "Libre",   bg: "rgba(36,26,12,.035)",  tc: "#8a7a63" },
  { n: 4, s: "Cuenta",  bg: "rgba(15,157,99,.09)",  tc: "#0f9d63" },
  { n: 5, s: "Activa",  bg: "rgba(179,120,28,.1)",  tc: "#b3781c" },
  { n: 6, s: "Libre",   bg: "rgba(36,26,12,.035)",  tc: "#8a7a63" },
  { n: 7, s: "Activa",  bg: "rgba(179,120,28,.1)",  tc: "#b3781c" },
  { n: 8, s: "Libre",   bg: "rgba(36,26,12,.035)",  tc: "#8a7a63" },
];

const WA = "https://wa.me/56992103974";

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap');
:root{--bg:#060605;--line:rgba(255,255,255,.1);--text:#fff8ed;--muted:#b0a396;--dim:#6a6058;--gold:#c8a96b;--gold2:#f0d48d;--green:#34d399;--shadow:0 28px 90px rgba(20,13,5,.55)}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(circle at 12% -8%,rgba(200,169,107,.18),transparent 32%),radial-gradient(circle at 100% 18%,rgba(255,255,255,.05),transparent 28%),#050504;color:var(--text);font-family:Manrope,system-ui,sans-serif;font-size:16px;line-height:1.5}
a{color:inherit;text-decoration:none}
.page{overflow:hidden;position:relative}
.page::after{content:'';position:fixed;inset:0;z-index:999;pointer-events:none;opacity:.035;mix-blend-mode:overlay;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}
.container{width:min(1160px,calc(100% - 40px));margin:auto}

.nav{position:sticky;top:0;z-index:40;background:rgba(6,6,5,.88);backdrop-filter:blur(18px);border-bottom:1px solid var(--line)}
.nav-in{height:110px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.nav-links{display:flex;align-items:center;gap:22px;color:var(--muted);font-weight:500;font-size:14px}
.nav-links a:not(.btn):hover{color:var(--text)}

.btn{border:0;border-radius:14px;padding:12px 20px;font-weight:600;font-size:14px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:.2s ease}
.btn.primary{background:linear-gradient(135deg,var(--gold),var(--gold2));color:#160f02;box-shadow:0 12px 32px rgba(200,169,107,.2)}
.btn.primary:hover{box-shadow:0 16px 44px rgba(200,169,107,.34);transform:translateY(-1px)}
.btn.primary:active{transform:translateY(0) scale(.97);box-shadow:0 8px 20px rgba(200,169,107,.26)}
.btn.ghost{background:rgba(255,255,255,.07);border:1px solid var(--line);color:var(--text)}
.btn.ghost:hover{background:rgba(255,255,255,.11)}
.btn.ghost:active{transform:scale(.97);background:rgba(255,255,255,.14)}
.btn.wa{background:linear-gradient(135deg,#25d366,#128c48);color:#fff;box-shadow:0 10px 28px rgba(37,211,102,.22)}
.btn.wa:hover{box-shadow:0 14px 36px rgba(37,211,102,.34);transform:translateY(-1px)}
.btn.wa:active{transform:translateY(0) scale(.97);box-shadow:0 6px 16px rgba(37,211,102,.3)}

.hero{position:relative;padding:80px 0 52px}
.hero-grid{display:grid;grid-template-columns:1.15fr .85fr;gap:48px;align-items:center}
.eyebrow{color:var(--gold2);font-weight:600;letter-spacing:.12em;font-size:11px;text-transform:uppercase}
.hero h1{font-size:clamp(46px,5.2vw,72px);font-weight:800;line-height:.95;letter-spacing:-.06em;margin:14px 0 18px;color:#fff;text-wrap:balance}
.hero p{color:var(--muted);font-size:17px;line-height:1.75;max-width:520px}
.cta-row{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}
.trust{display:flex;gap:18px;flex-wrap:wrap;margin-top:22px;color:var(--dim);font-size:13px;font-weight:500}
.trust span{display:flex;gap:7px;align-items:center}
.dot{width:7px;height:7px;border-radius:50%;background:var(--green);box-shadow:0 0 0 4px rgba(52,211,153,.12);flex:0 0 auto}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:22px}
.metric{padding:16px;border-radius:18px;background:rgba(255,255,255,.04);border:1px solid var(--line)}
.metric b{display:block;font-size:28px;font-weight:700;color:var(--gold2);line-height:1}
.metric span{display:block;color:var(--muted);margin-top:6px;line-height:1.4;font-size:13px}

/* TABLET */
.tablet-outer{display:flex;justify-content:center;align-items:flex-start;perspective:1600px}
.tablet-frame{
  position:relative;width:440px;
  border-radius:38px;
  background:linear-gradient(165deg,#56565a 0%,#28282c 40%,#1c1c1e 100%);
  padding:18px 13px 22px;
  box-shadow:
    0 0 0 1px rgba(255,255,255,.1),
    inset 0 1px 0 rgba(255,255,255,.16),
    inset 0 -1px 0 rgba(0,0,0,.5),
    inset 1px 0 0 rgba(255,255,255,.07),
    inset -1px 0 0 rgba(0,0,0,.4),
    0 60px 140px rgba(0,0,0,.72),
    0 24px 48px rgba(0,0,0,.38);
  transform:rotateY(-7deg) rotateX(3deg);
}
.tablet-camera{width:9px;height:9px;border-radius:50%;background:#0a0a0c;box-shadow:0 0 0 1.5px rgba(255,255,255,.08),inset 0 0 4px rgba(80,160,255,.35);margin:0 auto 10px}
.tablet-home{width:72px;height:4px;border-radius:4px;background:rgba(255,255,255,.16);margin:10px auto 0}
.tablet-screen{
  --ts-bg:#f8f2e4;--ts-panel:rgba(36,26,12,.04);--ts-line:rgba(36,26,12,.09);
  --ts-text:#241a0c;--ts-muted:#6b5c47;--ts-dim:#8a7a63;--ts-gold:#b3781c;--ts-gold2:#8a5a12;
  border-radius:24px;background:var(--ts-bg);color:var(--ts-text);overflow:hidden;border:1px solid rgba(0,0,0,.12)
}
.tablet-btn-right{position:absolute;right:-3px;top:110px;width:3px;height:52px;border-radius:0 3px 3px 0;background:linear-gradient(180deg,#3a3a3c,#2a2a2c);box-shadow:2px 0 4px rgba(0,0,0,.4)}
.tablet-btn-vol1{position:absolute;left:-3px;top:100px;width:3px;height:38px;border-radius:3px 0 0 3px;background:linear-gradient(180deg,#3a3a3c,#2a2a2c);box-shadow:-2px 0 4px rgba(0,0,0,.4)}
.tablet-btn-vol2{position:absolute;left:-3px;top:148px;width:3px;height:38px;border-radius:3px 0 0 3px;background:linear-gradient(180deg,#3a3a3c,#2a2a2c);box-shadow:-2px 0 4px rgba(0,0,0,.4)}
.tab-topbar{background:linear-gradient(135deg,#fffaf0,#f1e1bd);padding:14px 16px 12px;border-bottom:1px solid var(--ts-line)}
.tab-topbar-row{display:flex;justify-content:space-between;align-items:center}
.tab-brand{font-size:15px;font-weight:700;letter-spacing:-.04em;color:var(--ts-text)}
.tab-live{font-size:10px;color:#0a7a4c;background:rgba(15,157,99,.12);border:1px solid rgba(15,157,99,.24);border-radius:999px;padding:4px 9px;font-weight:600;animation:pulse 2.4s infinite}
.tab-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-top:10px}
.tab-stat{background:var(--ts-panel);border:1px solid var(--ts-line);border-radius:10px;padding:8px 10px}
.tab-stat b{display:block;font-size:15px;font-weight:700;color:var(--ts-gold2);line-height:1}
.tab-stat span{display:block;font-size:10px;color:var(--ts-muted);margin-top:3px}
.tab-section{padding:12px 14px}
.tab-label{font-size:10px;color:var(--ts-gold);letter-spacing:.1em;text-transform:uppercase;font-weight:600;margin-bottom:8px}
.tab-order{display:flex;justify-content:space-between;align-items:center;padding:9px 11px;border-radius:10px;background:var(--ts-panel);border:1px solid var(--ts-line);margin-bottom:5px}
.tab-order-info b{font-size:12px;font-weight:600;display:block;color:var(--ts-text)}
.tab-order-info span{font-size:10px;color:var(--ts-muted);display:block;margin-top:2px}
.tab-badge{font-size:10px;border-radius:999px;padding:3px 8px;font-weight:600;white-space:nowrap}
.tab-tables{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}
.tab-table{border:1px solid var(--ts-line);border-radius:9px;padding:7px 4px;text-align:center}
.tab-table b{display:block;font-size:13px;font-weight:700;line-height:1;color:var(--ts-text)}
.tab-table span{display:block;font-size:9px;margin-top:3px}
.tab-footer{padding:10px 14px;border-top:1px solid var(--ts-line);display:flex;gap:6px}
.tab-footbtn{flex:1;border-radius:10px;padding:9px 6px;font-size:11px;font-weight:600;text-align:center;cursor:pointer;border:1px solid var(--ts-line);background:var(--ts-panel);color:var(--ts-muted)}
.tab-footbtn.active{background:linear-gradient(135deg,rgba(179,120,28,.2),rgba(255,255,255,.5));border-color:rgba(179,120,28,.32);color:var(--ts-gold2)}
.tab-order.demo-live{animation:tabOrderIn .45s ease,tabOrderFlash 1.4s ease}
@keyframes tabOrderIn{0%{opacity:0;transform:translateY(-5px)}100%{opacity:1;transform:translateY(0)}}
@keyframes tabOrderFlash{0%{background:rgba(179,120,28,.22)}100%{background:var(--ts-panel)}}

/* STATS */

.section{padding:72px 0}
.section-head{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;margin-bottom:28px}
.section h2{font-size:clamp(36px,5vw,58px);font-weight:700;line-height:.92;letter-spacing:-.05em;margin:0;text-wrap:balance}
.section-head p{color:var(--muted);max-width:440px;line-height:1.7;font-size:15px}

/* Bento asimétrico: Administración es el núcleo (tarjeta grande) — rompe el
   grid de 3 columnas iguales sin tocar la paleta. Las demás quedan chicas
   alrededor, como corresponde a módulos que se conectan al núcleo en vez de
   competir con él en tamaño. */
.card{border-radius:22px;background:linear-gradient(145deg,rgba(255,255,255,.06),rgba(255,255,255,.02));border:1px solid var(--line);padding:22px;transition:.2s ease}
.card:hover{transform:translateY(-2px);border-color:rgba(240,212,141,.18)}
.card .label{font-size:10px;color:var(--gold2);letter-spacing:.14em;text-transform:uppercase;font-weight:600}
.card h3{font-size:19px;margin:10px 0 8px;font-weight:600;letter-spacing:-.03em}
.card p{color:var(--muted);line-height:1.6;font-size:14px;margin:0}


.split{display:grid;grid-template-columns:.95fr 1.05fr;gap:16px;align-items:start}
.benefits{display:grid;gap:8px}
.benefit{display:flex;gap:12px;align-items:flex-start;border-radius:16px;background:rgba(255,255,255,.04);border:1px solid var(--line);padding:14px;color:#e2d8cb;line-height:1.55;font-size:15px}
.check{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:rgba(52,211,153,.12);color:var(--green);font-weight:700;flex:0 0 auto;font-size:13px}

.demo-panel{border-radius:28px;background:linear-gradient(145deg,rgba(255,255,255,.06),rgba(255,255,255,.02));border:1px solid var(--line);padding:28px;box-shadow:var(--shadow)}
.flow-track{display:grid;gap:12px;margin-top:22px;grid-template-columns:repeat(2,1fr)}
.flow-card{display:grid;grid-template-columns:50px 1fr;gap:16px;align-items:flex-start;padding:0 0 16px;border-bottom:1px solid rgba(255,255,255,.06)}
.flow-card:last-child{padding-bottom:0;border-bottom:0}
.flow-number{width:50px;height:50px;border-radius:16px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);display:grid;place-items:center;font-size:17px;font-weight:700;color:var(--gold2);position:relative;top:2px}
.flow-content b{display:block;font-size:16px;font-weight:600;letter-spacing:-.02em;margin-bottom:5px}
.flow-content span{display:block;color:var(--muted);font-size:14px;line-height:1.6}

/* HUB — Admin como núcleo + todo lo que se le conecta (v2, sistema vivo) */





/* PLANS */
.plan.highlight{border-color:rgba(240,212,141,.32);background:linear-gradient(145deg,rgba(200,169,107,.1),rgba(255,255,255,.03))}
.tag{position:absolute;top:14px;right:14px;border-radius:999px;background:rgba(52,211,153,.12);color:var(--green);font-size:11px;padding:6px 10px;font-weight:600;letter-spacing:.04em}
.price{font-size:30px;font-weight:700;color:var(--gold2);margin:12px 0}
.features{display:grid;gap:8px;margin:16px 0}
.features div{color:var(--muted);font-size:14px;line-height:1.4}

/* TIER GRID — un solo plan, centrado, + el plan a medida aparte */
.tier-grid{display:flex;justify-content:center;max-width:760px;margin:0 auto}
.tier-card{position:relative;display:flex;flex-direction:column;width:min(440px,100%);border-radius:24px;padding:30px 28px;background:linear-gradient(160deg,rgba(200,169,107,.14),rgba(255,255,255,.03));border:1px solid rgba(240,212,141,.4);box-shadow:0 22px 60px rgba(200,169,107,.14)}
.tier-name{font-size:19px;font-weight:700;letter-spacing:-.02em;margin:6px 0 6px}
.tier-blurb{color:var(--muted);font-size:13px;line-height:1.55;margin:0 0 14px}
.tier-price{font-size:38px;font-weight:700;color:var(--gold2);line-height:1;margin-bottom:2px}
.tier-price small{font-size:13px;color:var(--muted);font-weight:500}
.tier-annual-note{color:var(--green);font-size:12px;font-weight:600;margin:0 0 14px}
.tier-features{display:grid;gap:8px;margin:14px 0 20px;flex:1}
.tier-features div{display:flex;gap:8px;align-items:flex-start;color:var(--muted);font-size:13.5px;line-height:1.5}
.tier-roi{color:var(--muted);font-size:12.5px;line-height:1.55;margin:0 0 16px;padding:11px 13px;border-radius:12px;background:rgba(52,211,153,.08);border:1px solid rgba(52,211,153,.18)}









/* REGISTER FORM */
.register-section{padding:80px 0;background:radial-gradient(circle at 50% 50%,rgba(200,169,107,.06),transparent 60%)}
.register-wrap{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center}
.register-form-box{border-radius:28px;background:linear-gradient(145deg,rgba(255,255,255,.07),rgba(255,255,255,.025));border:1px solid var(--line);padding:32px;box-shadow:var(--shadow)}
.form-field{margin-bottom:14px}
.form-field label{display:block;font-size:13px;font-weight:600;color:var(--muted);margin-bottom:6px}
.form-field input{width:100%;background:rgba(255,255,255,.06);border:1px solid var(--line);border-radius:12px;padding:13px 16px;color:var(--text);font-size:15px;font-family:inherit;outline:none;transition:.2s ease}
.form-field input:focus{border-color:rgba(240,212,141,.4);background:rgba(255,255,255,.08)}
.form-field input::placeholder{color:var(--dim)}
.form-success{text-align:center;padding:24px 0}
.form-success .success-icon{display:flex;justify-content:center;margin-bottom:16px}
.form-success h4{font-size:22px;font-weight:700;margin:0 0 8px}
.form-success p{color:var(--muted);font-size:14px;line-height:1.7;margin:0 0 20px}
.register-benefits{display:grid;gap:10px;margin-top:24px}
.reg-benefit{display:flex;gap:10px;align-items:flex-start;color:#c8bba8;font-size:15px;line-height:1.5}
.reg-check{color:var(--green);font-size:16px;flex:0 0 auto;margin-top:1px}

/* FAQ — lista editorial sin marco de tarjeta, para que no se sienta como
   otra caja más repitiendo el mismo look que módulos, showcase y hub. */
.faq-accordion{display:flex;flex-direction:column;border-top:1px solid var(--line)}
.faq-item{border-bottom:1px solid var(--line)}
button{font-family:inherit}
.faq-btn{width:100%;font-family:inherit;background:none;border:0;color:var(--text);display:flex;justify-content:space-between;align-items:center;padding:22px 2px;font-size:16px;font-weight:600;cursor:pointer;text-align:left;gap:16px;transition:.2s ease}
.faq-btn:hover{color:var(--gold2)}
.faq-answer{padding:0 2px 22px;color:var(--muted);line-height:1.75;font-size:14px;max-width:680px}
.faq-icon{font-size:20px;color:var(--gold2);flex:0 0 auto;line-height:1}

.final{padding:80px 0 96px;text-align:center}
.final-box{position:relative;overflow:hidden;border-radius:36px;background:radial-gradient(circle at 50% 0,rgba(200,169,107,.2),transparent 44%),linear-gradient(145deg,rgba(255,255,255,.07),rgba(255,255,255,.02));border:1px solid var(--line);padding:64px 24px;box-shadow:var(--shadow)}
.final-box::before{content:'';position:absolute;inset:0;background:radial-gradient(circle at top right,rgba(240,212,141,.1),transparent 32%);pointer-events:none}
.final-box h2{font-size:clamp(44px,6.5vw,96px);font-weight:800;line-height:.86;letter-spacing:-.07em;margin:12px auto 16px;position:relative;z-index:1;text-wrap:balance}
.final-box p{color:var(--muted);max-width:640px;margin:0 auto 28px;line-height:1.8;position:relative;z-index:1}
.final-btns{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;position:relative;z-index:1}

.footer{border-top:1px solid var(--line);padding:26px 0;color:var(--dim);font-size:13px}
.footer-in{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.footer-legal{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:14px;padding-top:14px;border-top:1px solid var(--line);color:var(--dim);font-size:12px}
.footer-legal-links{display:flex;gap:16px}
.footer-legal-links a{color:var(--dim);display:inline-flex;align-items:center;min-height:44px}
.footer-legal-links a:hover{color:var(--muted)}

@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.82;transform:scale(1.03)}}
@keyframes spin{to{transform:rotate(360deg)}}
.spinner{width:18px;height:18px;border:2px solid rgba(0,0,0,.2);border-top-color:#160f02;border-radius:50%;animation:spin .7s linear infinite}

/* SCROLL REVEAL — le da vida a toda la página al bajar, no solo al hero */
/* SECCIONES CON FOTO */
.photo-section{position:relative;isolation:isolate;overflow:hidden;padding:104px 0;background:#080705}
.photo-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}
.photo-shade{position:absolute;inset:0;z-index:-1}
.photo-shade.left{background:linear-gradient(90deg,rgba(6,6,5,.94) 0%,rgba(6,6,5,.84) 36%,rgba(6,6,5,.42) 66%,rgba(6,6,5,.2) 100%)}
.photo-shade.right{background:linear-gradient(270deg,rgba(6,6,5,.94) 0%,rgba(6,6,5,.84) 36%,rgba(6,6,5,.42) 66%,rgba(6,6,5,.2) 100%)}
.photo-in.right{display:flex;flex-direction:column;align-items:flex-end}
.shot-section{position:relative;isolation:isolate;overflow:hidden;padding:96px 0;background:#080705}
.shot-section::before{content:"";position:absolute;top:50%;right:-12%;width:min(60vw,820px);aspect-ratio:1;transform:translateY(-50%);border-radius:50%;background:radial-gradient(circle,rgba(200,169,107,.14),transparent 65%);z-index:-1}
.shot-section.flip::before{right:auto;left:-12%}
.shot-grid{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:56px;align-items:center}
.shot-section.flip .shot-grid{grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr)}
.shot-section.flip .photo-copy{order:2}
.shot-frame{margin:0;border-radius:18px;overflow:hidden;border:1px solid var(--line);box-shadow:0 34px 90px rgba(0,0,0,.6),0 0 0 1px rgba(240,212,141,.06)}
.shot-frame img{display:block;width:100%;height:auto}
@media(max-width:900px){
  .shot-section{padding:72px 0}
  .shot-grid,.shot-section.flip .shot-grid{grid-template-columns:1fr;gap:32px}
  .shot-section.flip .photo-copy{order:0}
}
.photo-copy{max-width:520px}
.photo-copy h2{font-size:clamp(32px,4.2vw,50px);line-height:1.02;letter-spacing:-.045em;margin:12px 0 16px}
.photo-copy p{color:#d6cabb;line-height:1.75;font-size:16px;margin:0 0 22px}
.photo-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.photo-list li{display:flex;gap:12px;align-items:flex-start;color:var(--text);font-size:15px;line-height:1.5}
.dish-strip{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin-top:44px}
.dish-chip{border-radius:18px;padding:8px 8px 12px;background:rgba(10,8,6,.62);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(10px);display:flex;flex-direction:column;gap:2px}
.dish-chip-photo{aspect-ratio:1;border-radius:12px;overflow:hidden;margin-bottom:8px;background:#120c07}
.dish-chip-photo img{width:100%;height:100%;object-fit:cover;display:block}
.dish-chip b{font-size:13px;letter-spacing:-.02em}
.dish-chip span{color:var(--gold2);font-weight:800;font-size:14px}
@media(max-width:900px){.dish-strip{grid-template-columns:repeat(3,1fr)}}
@media(max-width:760px){
  .photo-section{padding:72px 0}
  .photo-shade.left,.photo-shade.right{background:linear-gradient(180deg,rgba(6,6,5,.86),rgba(6,6,5,.78))}
  .photo-in.right{align-items:stretch}
  .dish-strip{grid-template-columns:repeat(2,1fr)}
}
/* VIDEOS + CARTA CON IMÁGENES */
.video-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:18px}
.video-card{border-radius:24px;overflow:hidden;background:linear-gradient(145deg,rgba(255,255,255,.06),rgba(255,255,255,.02));border:1px solid var(--line);display:flex;flex-direction:column}
.video-frame{position:relative;background:#0c0a07;display:grid;place-items:center;overflow:hidden}
.video-frame{aspect-ratio:16/10}
.video-frame video{width:100%;height:100%;object-fit:contain;display:block;background:#0c0a07}
.video-ph{display:grid;gap:8px;justify-items:center;text-align:center;padding:24px;color:var(--muted)}
.video-ph b{color:var(--text);font-size:15px}
.video-ph small{font-size:12px;color:var(--dim);max-width:260px;line-height:1.5}
.video-play{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;background:rgba(240,212,141,.14);border:1px solid rgba(240,212,141,.35);color:var(--gold2);font-size:18px;padding-left:3px}
.video-info{padding:18px 20px 22px}
.video-info .label{font-size:10px;color:var(--gold2);letter-spacing:.14em;text-transform:uppercase;font-weight:700}
.video-info h3{font-size:20px;margin:8px 0 6px;letter-spacing:-.03em;font-weight:700}
.video-info p{margin:0;color:var(--muted);font-size:14px;line-height:1.65}
.dish-note{color:var(--dim);font-size:12px;margin:12px 4px 0}
@media(max-width:760px){
  .video-grid{grid-template-columns:1fr}
}
.reveal{opacity:0;transform:translateY(28px);transition:opacity .7s cubic-bezier(.16,1,.3,1),transform .7s cubic-bezier(.16,1,.3,1);transition-delay:calc(var(--d,0) * 70ms)}
.reveal.in-view{opacity:1;transform:translateY(0)}
.sticky-cta{display:none}
@media(max-width:760px){
  .sticky-cta{display:block;position:fixed;left:0;right:0;bottom:0;z-index:40;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(to top,rgba(5,5,4,.97) 62%,rgba(5,5,4,0));transform:translateY(110%);transition:transform .35s cubic-bezier(.16,1,.3,1)}
  .sticky-cta.on{transform:none}
  .sticky-cta .btn{width:100%;justify-content:center;font-size:15px;padding:14px 20px}
  .footer{padding-bottom:84px}
}
@media(prefers-reduced-motion:reduce){.reveal{opacity:1;transform:none;transition:none}}

a:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid var(--gold2);outline-offset:3px;border-radius:6px}
.nav-links a:not(.btn){min-height:44px;display:inline-flex;align-items:center;padding:0 6px}
@media(prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;transition-duration:.01ms!important}}

@media(max-width:960px){
  .nav-links a:not(.btn){display:none}
  .nav-in{height:80px}
  .hero{padding:48px 0 28px}
  .hero-grid,.split,.register-wrap{grid-template-columns:1fr}
  .hero h1{font-size:clamp(40px,9vw,62px)}
  .hero p{font-size:15px}
  .trust{display:none}
  .metrics{display:none}
  .cta-row{margin-top:20px}
  .metrics,.flow-track{grid-template-columns:1fr}
  .section{padding:52px 0}
  .section-head{display:block}
  .tablet-outer{display:flex;justify-content:center;margin-top:24px;perspective:none}
  .tablet-frame{width:100%;max-width:400px;transform:none;border-radius:28px;padding:12px 10px 16px}
  .tab-tables{grid-template-columns:repeat(4,1fr)}
  .register-section{padding:52px 0}
}
`;

export default function Landing({ adminUrl }: { n8nBase?: string; adminUrl?: string }) {
  const [openFaq, setOpenFaq] = useState(0);
  const [form, setForm] = useState({ name: "", restaurant: "", email: "", phone: "", plan: "pro", website: "" });
  const [openedAt] = useState(() => Date.now());
  const [formState, setFormState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [formError, setFormError] = useState("");
  const [billing, setBilling] = useState<"monthly" | "annual">("monthly");

  // Barra fija de conversión en móvil: aparece al pasar el primer pantallazo y se oculta
  // mientras el formulario de registro está a la vista.
  const [sticky, setSticky] = useState(false);
  useEffect(() => {
    // Se oculta cuando ya hay otro CTA de crear cuenta a la vista (formulario o tarjeta de precios).
    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-hide-sticky]"));
    const visible = new Set<Element>();
    const update = () => setSticky(window.scrollY > 700 && visible.size === 0);
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
      update();
    });
    targets.forEach((t) => io.observe(t));
    window.addEventListener("scroll", update, { passive: true });
    update();
    return () => { io.disconnect(); window.removeEventListener("scroll", update); };
  }, []);

  const [demoStep, setDemoStep] = useState(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setDemoStep((s) => (s + 1) % HERO_DEMO_STEPS.length), 2400);
    return () => clearInterval(t);
  }, []);

  // Anima cada sección al entrar en pantalla mientras el usuario baja,
  // en vez de que todo aparezca estático de una — le da vida al resto
  // de la página, no solo al tablet animado del hero.
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>(".reveal");
    if (!els.length) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      els.forEach((el) => el.classList.add("in-view"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in-view");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15, rootMargin: "0px 0px -60px 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _ = adminUrl;

  // Registering creates the restaurant right away — no payment step. The
  // account gets a real 30-day trial (trial_ends_at defaults on signup);
  // MercadoPago only re-enters if that trial expires and the owner
  // reactivates from the panel.
  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setFormState("loading");
    setFormError("");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, elapsed: Date.now() - openedAt }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        setFormError("Recibimos muchos intentos desde tu conexión. Espera un rato o escríbenos por WhatsApp.");
        setFormState("idle");
        return;
      }
      if (!res.ok || !data?.ok) throw new Error("sin cuenta creada");
      setFormState("done");
    } catch {
      setFormError("No pudimos crear tu cuenta. Revisa los datos e inténtalo de nuevo.");
      setFormState("idle");
    }
  }

  return (
    <div className="page">
      <style>{CSS}</style>

      <nav className="nav">
        <div className="container nav-in">
          <a href="#top">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/holu-logo-256.png" alt="HOLU" style={{ height: 64, width: "auto", display: "block" }} />
          </a>
          <div className="nav-links">
            <a href="#videos">Míralo en acción</a>
            <a href="#carta">Carta QR</a>
            <a href="#cocina">Cocina</a>
            <a href="#administracion">Administración</a>
            <a href="#precios">Planes</a>
            <a href="#faq">Preguntas</a>
            <a className="btn primary" href="#registro">Crear cuenta gratis</a>
          </div>
        </div>
      </nav>

      <header id="top" className="hero">
        <div className="container hero-grid">
          <div>
            <div className="eyebrow">Para restaurantes, cafés y bares</div>
            <h1>Tu restaurante, <span style={{ color: "var(--gold2)" }}>conectado</span> de la mesa a la caja.</h1>
            <p>Tus clientes piden desde un QR con una carta con fotos, la cocina recibe el pedido al instante y tú cobras y emites la boleta desde el mismo sistema. Sin instalar nada y desde $19.990 al mes.</p>
            <div className="cta-row">
              <a className="btn primary" href="#registro">Crear mi cuenta gratis</a>
              <a className="btn ghost" href="#videos">Ver cómo funciona</a>
            </div>
            <div className="trust">
              <span><i className="dot" />30 días gratis · Sin tarjeta</span>
              <span><i className="dot" />Listo en minutos, desde el navegador</span>
              <span><i className="dot" />Carta QR, cocina y administración incluidas</span>
            </div>
            <div className="metrics">{metrics.map(([value, label]) => <div className="metric" key={value}><b>{value}</b><span>{label}</span></div>)}</div>
          </div>

          <div className="tablet-outer">
            <div className="tablet-frame">
              <div className="tablet-btn-right" />
              <div className="tablet-btn-vol1" />
              <div className="tablet-btn-vol2" />
              <div className="tablet-camera" />
              <div className="tablet-screen">
                <div className="tab-topbar">
                  <div className="tab-topbar-row">
                    <span className="tab-brand">HOLU Admin</span>
                    <span className="tab-live">● En vivo</span>
                  </div>
                  <div className="tab-stats">
                    <div className="tab-stat"><b>$184.500</b><span>Ventas hoy</span></div>
                    <div className="tab-stat"><b>12</b><span>Pedidos</span></div>
                    <div className="tab-stat"><b>4</b><span>Mesas activas</span></div>
                  </div>
                </div>
                <div className="tab-section">
                  <div className="tab-label">Pedidos activos</div>
                  {ORDERS.map((o, i) => {
                    const live = i === 0 ? HERO_DEMO_STEPS[demoStep] : null;
                    const status = live?.status ?? o.status;
                    const color = live?.c ?? o.c;
                    return (
                      <div className={`tab-order${live ? " demo-live" : ""}`} key={live ? `${o.id}-${demoStep}` : o.id}>
                        <div className="tab-order-info">
                          <b>{o.id} · {o.mesa}</b>
                          <span>{o.items}</span>
                        </div>
                        <span className="tab-badge" style={{ color, background: `${color}18`, border: `1px solid ${color}30` }}>{status}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="tab-section" style={{ paddingTop: 0 }}>
                  <div className="tab-label">Mesas</div>
                  <div className="tab-tables">
                    {TABLES.map(t => (
                      <div className="tab-table" key={t.n} style={{ background: t.bg }}>
                        <b>M{t.n}</b>
                        <span style={{ color: t.tc }}>{t.s}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="tab-footer">
                  <div className="tab-footbtn active">Pedidos</div>
                  <div className="tab-footbtn">Mesas</div>
                  <div className="tab-footbtn">Cocina</div>
                  <div className="tab-footbtn">Caja</div>
                </div>
              </div>
              <div className="tablet-home" />
            </div>
          </div>
        </div>

      </header>

      <section id="videos" className="section">
        <div className="container">
          <div className="section-head reveal">
            <h2>Míralo funcionando, en menos de 2 minutos.</h2>
            <p>Cuatro videos cortos con el sistema real: lo que ve tu cliente, lo que hace tu equipo y cómo cobras.</p>
          </div>
          <div className="video-grid">
            {VIDEOS.map((v, i) => <VideoCard v={v} i={i} key={v.src} />)}
          </div>
          <div style={{ textAlign: "center", marginTop: 28 }}>
            <a className="btn primary" href="#registro">Crear mi cuenta gratis</a>
          </div>
        </div>
      </section>

      <PhotoSection id="carta" photo="carta-qr" alt="Cliente de un restaurante mirando la carta con fotos en su celular, junto al QR de la mesa" pos="55% 50%">
        <div className="photo-copy reveal">
          <div className="eyebrow">Carta QR</div>
          <h2>Tus clientes piden solos. Tú vendes más.</h2>
          <p>Pon un QR en cada mesa y tu carta completa aparece en el celular del cliente, con fotos, alérgenos y notas para cocina. Pide cuando quiere, sin esperar al camarero y sin descargar nada.</p>
          <ul className="photo-list">
            {[
              "Una carta con fotos que da hambre y siempre al día",
              "El cliente ve el estado de su pedido en vivo",
              "Llama al camarero o pide la cuenta desde el celular",
              "Cambias precios y disponibilidad al instante",
            ].map((b) => <li key={b}><span className="check">{Icons.check}</span><span>{b}</span></li>)}
          </ul>
        </div>
        <div className="dish-strip reveal">
          {DISHES.map((d) => (
            <article className="dish-chip" key={d.img}>
              <div className="dish-chip-photo"><DishImg name={d.img} alt={d.name} /></div>
              <b>{d.name}</b>
              <span>{clp(d.price)}</span>
            </article>
          ))}
        </div>
        <p className="dish-note">Carta de ejemplo con imágenes referenciales. En tu cuenta subes las fotos de tus propios platos.</p>
      </PhotoSection>

      <ShotSection id="cocina" shot="cocina" alt="Pantalla de cocina de HOLU con los pedidos en columnas: recibido, preparando, listo para servir y servido">
        <div className="photo-copy reveal">
          <div className="eyebrow">Cocina</div>
          <h2>Una cocina que sabe qué hacer, sin gritos ni papelitos.</h2>
          <p>Cada pedido llega a la pantalla de cocina al instante, con las notas de cada plato. Tu equipo lo marca en preparación y listo, y el camarero se entera solo.</p>
          <ul className="photo-list">
            {[
              "Pedidos ordenados: nuevo, preparando y listo",
              "Notas por plato: sin cebolla, punto de la carne",
              "Aviso al camarero cuando el plato está listo",
              "Funciona en una tablet o pantalla que ya tengas",
            ].map((b) => <li key={b}><span className="check">{Icons.check}</span><span>{b}</span></li>)}
          </ul>
        </div>
      </ShotSection>

      <ShotSection id="equipo" shot="mesas" alt="Mapa de mesas de HOLU con el estado, la cuenta y el camarero de cada mesa, y el botón Tomar pedido" flip>
        <div className="photo-copy reveal">
          <div className="eyebrow">Tu equipo</div>
          <h2>Cada persona de tu equipo, con su propia pantalla.</h2>
          <p>Cada camarero entra con su PIN y ve solo sus mesas y sus llamados. Si un cliente no usa el QR, le toma el pedido desde su celular y llega directo a cocina.</p>
          <ul className="photo-list">
            {[
              "Entrada con PIN, sin compartir claves",
              "Sus mesas y sus llamados, nada más",
              "Toma pedidos desde el celular o la tablet",
              "El administrador sabe quién atendió cada pedido",
            ].map((b) => <li key={b}><span className="check">{Icons.check}</span><span>{b}</span></li>)}
          </ul>
        </div>
      </ShotSection>

      <ShotSection id="administracion" shot="caja" alt="Caja de HOLU: apertura de caja con fondo inicial, cambio de turno y gastos del turno">
        <div className="photo-copy reveal">
          <div className="eyebrow">Administración</div>
          <h2>Caja, equipo y números claros desde el primer día.</h2>
          <p>Abre y cierra la caja por turno, cobra en efectivo, tarjeta o transferencia, divide la cuenta entre varios y emite la boleta electrónica con tu propia cuenta de Tuu.</p>
          <ul className="photo-list">
            {[
              "Turnos con cuadre de efectivo",
              "Propinas registradas y cuenta dividida",
              "Venta de mostrador para clientes sin mesa",
              "Carta, inventario, reportes y equipo en un solo lugar",
            ].map((b) => <li key={b}><span className="check">{Icons.check}</span><span>{b}</span></li>)}
          </ul>
        </div>
      </ShotSection>

      <section id="beneficios" className="section">
        <div className="container split">
          <div>
            <div className="eyebrow">Por qué HOLU</div>
            <h2>Diseñado para restaurantes que quieren crecer sin perder el control.</h2>
            <p style={{ color: "var(--muted)", lineHeight: 1.75, fontSize: 15 }}>HOLU fue creado para que cualquier persona pueda operar el restaurante desde el primer día sin capacitación técnica.</p>
          </div>
          <div className="benefits">
            {benefits.map((b, i) => <div className="benefit reveal" style={{ ["--d" as string]: i }} key={b}><span className="check">{Icons.check}</span><span>{b}</span></div>)}
          </div>
        </div>
      </section>

      <section id="demo" className="section">
        <div className="container">
          <div className="demo-panel">
            <div className="eyebrow">Flujo real</div>
            <h2 style={{ fontSize: "clamp(34px,4vw,48px)", letterSpacing: "-.05em", marginTop: 12 }}>De la mesa a la cocina. Sin caos.</h2>
            <div className="flow-track">
              {flow.map(([number, title, text], i) => (
                <div className="flow-card reveal" style={{ ["--d" as string]: i }} key={number}>
                  <div className="flow-number">{number}</div>
                  <div className="flow-content"><b>{title}</b><span>{text}</span></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="registro" className="register-section" data-hide-sticky>
        <div className="container register-wrap">
          <div>
            <div className="eyebrow">Empieza gratis, hoy mismo</div>
            <h2 style={{ fontSize: "clamp(36px,5vw,58px)", fontWeight: 700, lineHeight: .92, letterSpacing: "-.05em", margin: "14px 0 18px" }}>
              Crea tu cuenta.{" "}
              <span style={{ color: "var(--green)" }}>Pruébalo</span> en tu propio{" "}
              <span style={{ color: "var(--gold2)" }}>restaurante</span>.
            </h2>
            <p style={{ color: "var(--muted)", lineHeight: 1.75, fontSize: 16, marginBottom: 24 }}>
              Completa tus datos y en minutos tienes tu restaurante funcionando en HOLU: mesas, camareros, cocina y caja conectados en tiempo real. 30 días gratis, sin tarjeta.
            </p>
            <div className="register-benefits">
              {[
                "Tu restaurante funciona completo desde el día uno",
                "Tu cuenta se crea sola, gratis, sin tarjeta",
                "Sin instalación — funciona desde el navegador",
                "30 días para probarlo antes de pagar nada",
              ].map(b => (
                <div className="reg-benefit" key={b}>
                  <span className="reg-check">{Icons.check}</span>
                  <span>{b}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="register-form-box reveal">
            {formState === "done" ? (
              <div className="form-success">
                <div className="success-icon" style={{ color: "var(--gold2)" }}>{Icons.success}</div>
                <h4>Cuenta creada</h4>
                <p>Te enviamos tu usuario y contraseña a la dirección que registraste. Con eso entras a <span style={{ color: "var(--gold2)" }}>app.holu.pro</span> — tu restaurante ya está creado, con 30 días gratis para probarlo.</p>
                <div style={{ marginTop: 20 }}>
                  <a className="btn primary" href="https://app.holu.pro" target="_blank" rel="noopener noreferrer" style={{ width: "100%", justifyContent: "center" }}>Entrar a mi cuenta →</a>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRegister}>
                <h3 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-.03em", margin: "0 0 6px" }}>Quiero mi cuenta</h3>
                <p style={{ color: "var(--muted)", fontSize: 14, margin: "0 0 22px", lineHeight: 1.6 }}>Completa tus datos y activa tu cuenta gratis por 30 días, sin tarjeta. Te llegan tus claves por correo y ya puedes entrar.</p>
                <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}>
                  <label>No completar este campo<input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} /></label>
                </div>
                <div className="form-field">
                  <label>Nombre del restaurante</label>
                  <input type="text" placeholder="Ej: La Trattoria" required value={form.restaurant} onChange={e => setForm(f => ({ ...f, restaurant: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Tu nombre</label>
                  <input type="text" placeholder="Tu nombre" required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Correo electrónico</label>
                  <input type="email" placeholder="tu@email.com" required value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>WhatsApp <span style={{ color: "var(--dim)", fontWeight: 400 }}>(opcional)</span></label>
                  <input type="tel" placeholder="+56 9 1234 5678" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
                </div>
                {formError && <p style={{ color: "#fca5a5", fontSize: 13, textAlign: "center", margin: "0 0 10px", lineHeight: 1.5 }}>{formError}</p>}
                <button type="submit" className="btn primary" style={{ width: "100%", marginTop: 4, fontSize: 15, padding: "14px 20px", justifyContent: "center" }} disabled={formState === "loading"}>
                  {formState === "loading" ? <><span className="spinner" />Creando tu cuenta...</> : "Crear mi cuenta gratis →"}
                </button>
                <p style={{ color: "var(--dim)", fontSize: 12, textAlign: "center", marginTop: 12 }}>30 días gratis · Sin tarjeta de crédito</p>
              </form>
            )}
          </div>
        </div>
      </section>

      <section id="precios" className="section">
        <div className="container">
          <div className="section-head reveal">
            <h2>Un precio. Todo incluido.</h2>
            <p>Carta QR, cocina y administración, sin niveles ni letra chica. 30 días gratis antes de pagar nada.</p>
          </div>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 32 }}>
            <div style={{ display: "flex", gap: 0, background: "rgba(255,255,255,.06)", border: "1px solid var(--line)", borderRadius: 16, padding: 4 }}>
              <button type="button" onClick={() => setBilling("monthly")} style={{ padding: "10px 24px", borderRadius: 12, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, transition: ".2s ease", background: billing === "monthly" ? "linear-gradient(135deg,var(--gold),var(--gold2))" : "transparent", color: billing === "monthly" ? "#160f02" : "var(--muted)" }}>Mensual</button>
              <button type="button" onClick={() => setBilling("annual")} style={{ padding: "10px 24px", borderRadius: 12, border: 0, cursor: "pointer", fontWeight: 600, fontSize: 14, transition: ".2s ease", background: billing === "annual" ? "linear-gradient(135deg,var(--gold),var(--gold2))" : "transparent", color: billing === "annual" ? "#160f02" : "var(--muted)" }}>Anual&nbsp;<span style={{ fontSize: 12, fontWeight: 700, color: billing === "annual" ? "#064" : "var(--green)" }}>2 meses gratis</span></button>
            </div>
          </div>
          <div className="tier-grid">
            <article className="tier-card reveal">
              <span className="tag" style={{ position: "static", alignSelf: "flex-start", marginBottom: 8, background: "rgba(52,211,153,.16)", color: "var(--green)" }}>30 días gratis, sin tarjeta</span>
              <h3 className="tier-name">{PLAN.name}</h3>
              <p className="tier-blurb">{PLAN.blurb}</p>
              <div className="tier-price">
                {billing === "monthly"
                  ? <>{clp(PLAN.monthly)}<small> / mes</small></>
                  : <>{clp(PLAN.annual)}<small> / año</small></>}
              </div>
              {billing === "annual" && (
                <p className="tier-annual-note">Equivale a {clp(Math.round(PLAN.annual / 12))}/mes</p>
              )}
              <div className="tier-features">
                {PLAN.features.map((f) => (
                  <div key={f} style={{ color: "var(--muted)" }}>
                    <span style={{ color: "var(--green)", flex: "0 0 auto", marginTop: 2 }}>{Icons.check}</span>
                    <span>{f}</span>
                  </div>
                ))}
              </div>
              <p className="tier-roi">Cuenta simple, sin promesas de ventas: con pedidos de {clp(12000)}, los {clp(PLAN.monthly)} del mes se cubren con 2 pedidos.</p>
              <a className="btn primary" href="#registro" data-hide-sticky style={{ width: "100%", justifyContent: "center", fontSize: 15, padding: "14px 20px" }}>Crear mi cuenta gratis</a>
              <a className="btn ghost" href={`${WA}?text=${encodeURIComponent(`Hola, quiero activar HOLU (${billing === "annual" ? `anual ${clp(PLAN.annual)}` : `mensual ${clp(PLAN.monthly)}`})`)}`} target="_blank" rel="noopener noreferrer" style={{ width: "100%", fontSize: 14, padding: "13px 18px", justifyContent: "center", marginTop: 10 }}>{Icons.message} ¿Prefieres que lo activemos juntos? WhatsApp</a>
            </article>
          </div>
          <p style={{ textAlign: "center", color: "var(--dim)", fontSize: 13, margin: "20px 0 0" }}>{Icons.check} 30 días gratis, sin tarjeta, para probar el sistema completo en tu propio restaurante.</p>


        </div>
      </section>

      <section id="faq" className="section">
        <div className="container">
          <div className="section-head reveal">
            <h2>Todo lo que normalmente preguntan antes de usar HOLU.</h2>
            <p>Respondemos las preguntas más comunes sobre operación, instalación, QR, cocina y funcionamiento del sistema.</p>
          </div>
          <div className="faq-accordion">
            {faqs.map((faq, index) => (
              <div className="faq-item reveal" style={{ ["--d" as string]: Math.min(index, 5) }} key={faq.q}>
                <button className="faq-btn" type="button" onClick={() => setOpenFaq(openFaq === index ? -1 : index)}>
                  <span>{faq.q}</span>
                  <span className="faq-icon">{openFaq === index ? "−" : "+"}</span>
                </button>
                {openFaq === index && <div className="faq-answer">{faq.a}</div>}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="final">
        <div className="container">
          <div className="final-box">
            <div className="eyebrow">Todo tu restaurante, en un solo sistema</div>
            <h2>El restaurante moderno funciona con <span style={{ color: "var(--gold2)" }}>HOLU</span>.</h2>
            <p>Carta QR, cocina y administración — todo por $19.990/mes, con 30 días gratis para probarlo.</p>
            <div className="final-btns">
              <a className="btn primary" href="#registro" data-hide-sticky>Crear mi cuenta gratis</a>
              <a className="btn wa" href={WA} target="_blank" rel="noopener noreferrer">{Icons.message} Hablar por WhatsApp</a>
            </div>
          </div>
        </div>
      </section>

      <div className={`sticky-cta${sticky ? " on" : ""}`} aria-hidden={!sticky}>
        <a className="btn primary" href="#registro" tabIndex={sticky ? 0 : -1}>Crear mi cuenta gratis</a>
      </div>

      <footer className="footer">
        <div className="container footer-in">
          <span>© {new Date().getFullYear()} <span style={{ color: "var(--gold2)" }}>HOLU</span> fluye en tiempo real.</span>
          <span>Carta QR · Cocina · Administración</span>
        </div>
        <div className="container footer-legal">
          <span>Servicio operado desde Chile · Ley N° 21.719 de Protección de Datos Personales</span>
          <span className="footer-legal-links">
            <a href="/terminos">Términos y condiciones</a>
            <a href="/privacidad">Privacidad y uso de IA</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
