// Landing de HOLU con el lenguaje editorial de la plantilla "Fuelplate" (MIT, Kedhareswer Naidu):
// papel cálido, serif Instrument, píldoras salvia, fotos reales de platos y un teléfono con
// pantallas reales de la app de mesa en modo claro.
//
// Rendimiento: este archivo es un componente de SERVIDOR (no manda JavaScript). Solo son
// interactivos los componentes cliente chicos: Nav, Planner, DishFlow, BillSplit, Pricing,
// RegisterForm y PageFx. Sin GSAP; imágenes con next/image (AVIF/WebP, tamaños por pantalla).
import Image, { getImageProps } from "next/image";
import "./landing.css";
import { faqs } from "@/lib/faqs";
import { BEFORE_AFTER, GAINS, SIGNALS, PLAN, WA, clp } from "./data";
import Nav from "./Nav";
import Planner from "./Planner";
import DishFlow from "./DishFlow";
import BillSplit from "./BillSplit";
import Calculator from "./Calculator";
import Pricing from "./Pricing";
import RegisterForm from "./RegisterForm";
import PageFx from "./PageFx";

function HeroImage() {
  const common = { alt: "Un cliente escanea el QR de la mesa; el pedido aparece en la tablet de la camarera, en la pantalla de cocina y en la caja", sizes: "100vw", quality: 78 };
  const { props: { srcSet: desktop } } = getImageProps({ ...common, src: "/hero/hero-escritorio.webp", width: 1800, height: 1200 });
  const { props: { srcSet: mobile, ...rest } } = getImageProps({ ...common, src: "/hero/hero-movil.webp", width: 910, height: 1127 });
  return (
    <picture>
      <source media="(min-width: 761px)" srcSet={desktop} />
      <source media="(max-width: 760px)" srcSet={mobile} />
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      <img {...rest} className="h-hero-img" loading="eager" fetchPriority="high" decoding="async" />
    </picture>
  );
}

const ArtQR = () => (
  <svg width="150" height="112" viewBox="0 0 150 112" aria-hidden="true">
    <ellipse cx="75" cy="60" rx="62" ry="46" fill="var(--h-peach)" />
    <rect x="44" y="22" width="62" height="68" rx="10" fill="var(--h-card)" stroke="var(--h-ink)" strokeWidth="1.6" />
    <g fill="var(--h-ink)">
      <rect x="53" y="31" width="14" height="14" rx="2.5" /><rect x="83" y="31" width="14" height="14" rx="2.5" /><rect x="53" y="61" width="14" height="14" rx="2.5" />
      <rect x="72" y="50" width="5" height="5" rx="1" /><rect x="80" y="58" width="5" height="5" rx="1" /><rect x="88" y="66" width="5" height="5" rx="1" /><rect x="72" y="66" width="5" height="5" rx="1" /><rect x="88" y="50" width="5" height="5" rx="1" />
    </g>
    <path d="M66 98h18" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="116" cy="28" r="9" fill="var(--h-accent)" /><path d="M112 28.5l3 3 5-6" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ArtKitchen = () => (
  <svg width="150" height="112" viewBox="0 0 150 112" aria-hidden="true">
    <ellipse cx="75" cy="60" rx="62" ry="46" fill="var(--h-sage)" />
    <path d="M48 26h54v62l-6-4-6 4-6-4-6 4-6-4-6 4-6-4-6 4z" fill="var(--h-card)" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M57 40h20M57 50h34M57 60h28" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinecap="round" />
    <rect x="57" y="68" width="22" height="7" rx="3.5" fill="var(--h-accent)" />
    <path d="M110 34c0-6 4-10 9-10s9 4 9 10v6h-18z" fill="var(--h-card)" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M107 40h24M119 20v4" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
const ArtReceipt = () => (
  <svg width="150" height="112" viewBox="0 0 150 112" aria-hidden="true">
    <ellipse cx="75" cy="60" rx="62" ry="46" fill="var(--h-sky)" />
    <path d="M52 20h46v70l-5.75-4-5.75 4-5.75-4-5.75 4-5.75-4-5.75 4-5.75-4-5.75 4z" fill="var(--h-card)" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M61 34h28M61 44h20M61 54h24" stroke="var(--h-ink)" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M61 68h28" stroke="var(--h-ink)" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="108" cy="78" r="14" fill="var(--h-card)" stroke="var(--h-ink)" strokeWidth="1.6" /><path d="M108 71v14M104 74.5c1-1.5 7-2 7 1s-7 2-7 5 6 2.5 7 1" stroke="var(--h-ink)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
  </svg>
);

const Check = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.3l2.7 2.6 6-6.2" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

export default function Landing() {
  return (
    <div className="h-root" id="top">
      <a className="h-skip" href="#contenido">Saltar al contenido</a>
      <Nav />

      <header className="h-hero">
        <div className="h-hero-card">
          <HeroImage />
          <div className="h-hero-copy">
            <p className="h-pill">Carta QR · Cocina · Caja</p>
            <h1>Tus clientes piden <em>desde la mesa.</em></h1>
            <p>Carta con fotos en el celular, pedido directo a cocina, aviso al camarero cuando el plato está listo, llamado desde la mesa y reseñas de Google. Todo en un solo sistema, desde {clp(PLAN.annualMonthly)} al mes.</p>
            <div className="h-hero-cta">
              <a className="h-btn h-btn-accent" href="#registro">Prueba 30 días gratis</a>
              <a className="h-btn h-btn-light" href="#como">Ver cómo funciona</a>
            </div>
          </div>
          <aside className="h-plate" aria-label="Ejemplo de pedido">
            <div className="h-plate-head"><b>Mesa 7</b><span className="h-live"><i />En cocina</span></div>
            <div className="h-plate-item">
              <Image src="/platos/ceviche.jpg" alt="" width={40} height={40} quality={70} />
              <span>Ceviche de reineta</span><em>{clp(9900)}</em>
            </div>
            <div className="h-plate-item">
              <Image src="/platos/lomo.jpg" alt="" width={40} height={40} quality={70} />
              <span>Lomo a lo pobre</span><em>{clp(15900)}</em>
            </div>
            <div className="h-plate-total"><span>Total</span><b>{clp(25800)}</b></div>
            <div className="h-plate-bar" aria-hidden="true"><i /></div>
          </aside>
        </div>
      </header>

      <main id="contenido">
        <ul className="h-trust h-wrap" aria-label="Por qué confiar en HOLU">
          {["30 días gratis, sin tarjeta", "Sin instalar nada: funciona en el navegador", "Boleta electrónica con tu cuenta de Tuu", "Servicio operado desde Chile"].map((t) => (
            <li key={t}><Check />{t}</li>
          ))}
        </ul>

        <section className="h-sec h-wrap" aria-labelledby="dolor-title">
          <div className="h-center">
            <p className="h-pill h-pill-dark" data-rv>Lo que pasa hoy en muchos salones</p>
            <h2 id="dolor-title" className="h-h2" data-rv>Cada vuelta de más cuesta tiempo y plata.</h2>
            <p className="h-lede" data-rv>Pedidos que esperan, comandas mal leídas, cocina a ciegas y cuentas lentas. HOLU ordena ese recorrido de punta a punta.</p>
          </div>
          <div className="h-ba" role="table" aria-label="Antes y con HOLU">
            <div className="h-ba-head" role="row"><span role="columnheader">Hoy</span><span role="columnheader">Con HOLU</span></div>
            {BEFORE_AFTER.map((r) => (
              <div className="h-ba-row" role="row" key={r.before} data-rv>
                <p className="h-ba-before" role="cell"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="currentColor" opacity=".14" /><path d="M6 6l6 6M12 6l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>{r.before}</p>
                <p className="h-ba-after" role="cell"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="currentColor" opacity=".16" /><path d="M5.5 9.2l2.3 2.2 4.7-4.8" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>{r.after}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="h-wrap h-feats" aria-label="Qué incluye">
          <article className="h-feat" data-rv><div className="h-feat-art"><ArtQR /><span className="h-tag" style={{ left: 2, top: 14 }}>Sin descargar nada</span></div><h3>Carta QR con fotos</h3><p>Tu carta en el celular del cliente, con fotos, alérgenos y notas por plato.</p></article>
          <article className="h-feat" data-rv><div className="h-feat-art"><ArtKitchen /><span className="h-tag" style={{ right: 0, bottom: 8 }}>En vivo</span></div><h3>Cocina sin papelitos</h3><p>Cada pedido llega a la pantalla de cocina al instante, con sus notas.</p></article>
          <article className="h-feat" data-rv><div className="h-feat-art"><ArtReceipt /><span className="h-tag" style={{ left: 0, bottom: 10 }}>Propina 10%</span></div><h3>Caja y boleta</h3><p>Cobras, divides la cuenta y emites la boleta con tu propia cuenta de Tuu.</p></article>
        </section>

        <Planner />

        <section className="h-sec h-wrap h-gains" aria-labelledby="ganas-title">
          <figure className="h-gains-photo" data-rv>
            <Image src="/hero/carta-qr.webp" alt="Un cliente abre la carta de HOLU en su celular, junto al QR de la mesa" fill sizes="(max-width: 960px) 100vw, 560px" quality={80} style={{ objectFit: "cover", objectPosition: "72% 50%" }} />
            <span className="h-gains-chip h-gc1"><i />Mesa 7 · pedido enviado</span>
            <span className="h-gains-chip h-gc2">Sin descargar ninguna app</span>
          </figure>
          <div className="h-gains-copy">
            <h2 id="ganas-title" className="h-h2" data-rv>Lo que ganas desde la primera semana.</h2>
            <ul>
              {GAINS.map((g) => (
                <li key={g.title} data-rv>
                  <span className="h-gain-ic" aria-hidden="true"><Check /></span>
                  <div><h3>{g.title}</h3><p>{g.text}</p></div>
                </li>
              ))}
            </ul>
            <a className="h-btn h-btn-accent" href="#registro">Quiero probarlo gratis</a>
          </div>
        </section>

        <section className="h-sec h-wrap h-signals" aria-labelledby="signals-title">
          <p className="h-eyebrow" data-rv>Lo que lo hace distinto</p>
          <h2 id="signals-title" className="h-h2" data-rv>Cocina, mesa y equipo hablan entre sí.</h2>
          <p className="h-sub" data-rv>No es solo una carta con QR. Cada paso avisa al siguiente, sin gritos ni papelitos.</p>
          <ol className="h-sig-grid">
            {SIGNALS.map((g, i) => (
              <li key={g.tag} className="h-sig" data-rv>
                <Image className="h-sig-bg" src={g.bg} alt="" fill sizes="(max-width: 960px) 100vw, 600px" quality={78} />
                <div className="h-sig-media" data-wide={g.img.includes("cocina")}>
                  <Image src={g.img} alt={g.alt} width={g.img.includes("cocina") ? 1440 : 540} height={g.img.includes("cocina") ? 900 : 1168} sizes="(max-width: 760px) 80vw, 300px" quality={86} />
                </div>
                <div className="h-sig-copy">
                  <span className="h-sig-n">{String(i + 1).padStart(2, "0")} · {g.tag}</span>
                  <h3>{g.title}</h3>
                  <p>{g.text}</p>
                  <ul>{g.chips.map((c) => <li key={c}>{c}</li>)}</ul>
                </div>
              </li>
            ))}
          </ol>
          <a className="h-btn h-btn-accent" href="#registro">Probar todo esto gratis</a>
        </section>

        <section id="carta" className="h-sec h-wrap h-center" aria-labelledby="carta-title">
          <h2 id="carta-title" className="h-h2" data-rv>Una carta que da hambre.</h2>
          <p className="h-lede" data-rv>Sube la foto de cada plato desde tu celular y aparece al tiro en todas las mesas. Cambias precios y disponibilidad cuando quieras.</p>
          <DishFlow />
          <p className="h-note">Carta de ejemplo con imágenes referenciales. En tu cuenta subes las fotos de tus propios platos.</p>
        </section>

        <section id="equipo" className="h-sec h-wrap" aria-labelledby="equipo-title">
          <div className="h-center">
            <h2 id="equipo-title" className="h-h2" data-rv>Todo el salón, en un solo lugar.</h2>
            <p className="h-lede" data-rv>Lo que pide la mesa llega a cocina, al camarero y a caja al mismo tiempo. Cada persona ve lo suyo.</p>
          </div>
          <div className="h-bento">
            <figure className="h-tile h-tile-wide h-tile-shot" data-rv>
              <div className="h-shot">
                <Image src="/app/cocina.webp" alt="Pantalla de cocina de HOLU en modo claro: pedidos recibidos y en preparación por mesa" width={1440} height={900} sizes="(max-width: 960px) 100vw, 760px" quality={80} />
              </div>
              <figcaption><b>Pantalla de cocina</b><span>Recibido, preparando, listo y servido, con las notas de cada plato. En la tablet o pantalla que ya tienes.</span></figcaption>
            </figure>
            <div className="h-tile h-tile-peach" data-rv>
              <h3>Divide la cuenta</h3>
              <p>Pruébalo: la misma cuenta del pedido de arriba.</p>
              <BillSplit />
            </div>
            <div className="h-tile" data-rv>
              <h3>El camarero, a un toque</h3>
              <p>La mesa llama al camarero o pide la cuenta desde el celular.</p>
              <div className="h-chips">
                {["Más agua", "Retirar platos", "Tengo una alergia", "La cuenta, por favor"].map((c) => <span key={c} className="h-chip">{c}</span>)}
              </div>
            </div>
            <div className="h-tile h-tile-sage" data-rv>
              <h3>Cada persona con su PIN</h3>
              <p>Camareros, cocina y caja entran con su propio PIN y ven solo lo suyo.</p>
              <div className="h-pin" aria-hidden="true"><i /><i /><i /><i /></div>
              <div className="h-chips">{["Camarero", "Cocina", "Caja", "Administrador"].map((c) => <span key={c} className="h-chip">{c}</span>)}</div>
            </div>
            <div className="h-tile h-tile-sky" data-rv>
              <h3>Boleta electrónica</h3>
              <p>Al cerrar la mesa, emites la boleta con tu propia cuenta de Tuu.</p>
              <div className="h-chips">{["Efectivo", "Tarjeta", "Transferencia"].map((c) => <span key={c} className="h-chip">{c}</span>)}</div>
            </div>
          </div>
        </section>

        <section className="h-sec h-wrap h-center" aria-labelledby="cuenta-title">
          <h2 id="cuenta-title" className="h-h2" data-rv>Haz la cuenta tú mismo.</h2>
          <p className="h-lede" data-rv>No te prometemos ventas: te mostramos cuántos pedidos necesitas para que HOLU se pague solo.</p>
          <Calculator />
        </section>

        <section id="precios" className="h-sec h-wrap h-center" aria-labelledby="precios-title">
          <h2 id="precios-title" className="h-h2" data-rv>Dos planes. Elige el que necesitas.</h2>
          <p className="h-lede" data-rv>Carta QR, cocina y administración en los dos. Con el plan Completo, además, delivery. 30 días gratis para probarlo en tu restaurante.</p>
          <Pricing />
        </section>

        <section id="registro" className="h-sec h-wrap h-reg" aria-labelledby="registro-title" data-hide-sticky>
          <div className="h-reg-copy" data-rv>
            <h2 id="registro-title" className="h-h2">Pruébalo en tu restaurante.</h2>
            <p className="h-lede">En minutos tienes tu carta cargada y el QR de cada mesa listo para imprimir.</p>
            <ol className="h-steps">
              <li><b>1</b><span>Creas tu cuenta y te llegan tus claves por correo.</span></li>
              <li><b>2</b><span>Cargas tu carta con fotos, precios y alérgenos.</span></li>
              <li><b>3</b><span>Descargas el QR de cada mesa y empiezas a recibir pedidos.</span></li>
            </ol>
          </div>
          <RegisterForm />
        </section>

        <section id="faq" className="h-sec h-wrap h-faq" aria-labelledby="faq-title">
          <h2 id="faq-title" className="h-h2" data-rv>Preguntas frecuentes</h2>
          <div className="h-faq-list">
            {faqs.map((f, i) => (
              <details key={f.q} open={i === 0}>
                <summary>{f.q}<span aria-hidden="true" /></summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="h-final" aria-labelledby="final-title">
          <div className="h-final-card">
            <Image src="/hero/restaurante.webp" alt="" fill sizes="100vw" quality={78} style={{ objectFit: "cover" }} />
            <div className="h-final-shade" aria-hidden="true" />
            <div className="h-final-copy">
              <p className="h-pill">Empieza hoy</p>
              <h2 id="final-title">Tu próxima mesa puede <em>pedir sola.</em></h2>
              <p>Crea tu cuenta, carga tu carta y descarga el QR de cada mesa. En minutos tu restaurante está funcionando, con 30 días gratis para probarlo.</p>
              <div className="h-hero-cta">
                <a className="h-btn h-btn-accent" href="#registro" data-hide-sticky>Prueba 30 días gratis</a>
                <a className="h-btn h-btn-light" href={WA} target="_blank" rel="noopener noreferrer">Hablar por WhatsApp</a>
              </div>
              <ul className="h-final-chips">
                {["Sin tarjeta", "Sin instalar nada", "Desde " + clp(PLAN.annualMonthly) + " al mes"].map((t) => <li key={t}><Check />{t}</li>)}
              </ul>
            </div>
            <div className="h-final-phone" aria-hidden="true">
              <div className="h-phone"><div className="h-screen"><Image src="/app/carta.webp" alt="" fill sizes="270px" quality={80} style={{ objectFit: "cover", objectPosition: "top" }} /></div></div>
            </div>
          </div>
        </section>
      </main>

      <footer className="h-footer">
        <div className="h-wrap">
          <div className="h-foot-top">
            <div>
              <p className="h-foot-kicker">¿Dudas antes de empezar?</p>
              <p className="h-foot-title">Escríbenos y lo armamos contigo.</p>
            </div>
            <a className="h-btn h-btn-light" href={WA} target="_blank" rel="noopener noreferrer">Hablar por WhatsApp</a>
          </div>
          <div className="h-foot-cols">
            <div><b>Producto</b><a href="#como">Cómo funciona</a><a href="#carta">Carta QR</a><a href="#equipo">Cocina y caja</a><a href="#precios">Precios</a></div>
            <div><b>Ayuda</b><a href="#faq">Preguntas</a><a href={WA} target="_blank" rel="noopener noreferrer">WhatsApp</a><a href="https://app.holu.pro" target="_blank" rel="noopener noreferrer">Entrar a mi cuenta</a></div>
            <div><b>Legal</b><a href="/terminos">Términos y condiciones</a><a href="/privacidad">Privacidad y uso de IA</a></div>
          </div>
          <p className="h-wordmark" aria-hidden="true">HOLU</p>
          <p className="h-foot-note">© {new Date().getFullYear()} HOLU · Servicio operado desde Chile · Ley N° 21.719 de Protección de Datos Personales</p>
        </div>
      </footer>
      <PageFx />
    </div>
  );
}
