"use client";

import { useEffect, useState } from "react";

const LINKS = [
  ["#como", "Cómo funciona"],
  ["#carta", "Carta"],
  ["#equipo", "Equipo"],
  ["#precios", "Precios"],
  ["#faq", "Preguntas"],
] as const;

/** Píldora transparente sobre el hero que se compacta en barra esmerilada al bajar. */
export default function Nav() {
  const [compact, setCompact] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setCompact(window.scrollY > window.innerHeight * 0.55));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="h-navwrap">
      <nav className="h-nav" data-compact={compact || open} aria-label="Principal">
        <a className="h-logo" href="#top" aria-label="HOLU, inicio">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/holu-logo-256.png" alt="" width={30} height={30} />
          <span>HOLU</span>
        </a>
        <div className="h-nav-links">
          {LINKS.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        </div>
        <div className="h-nav-end">
          <a className="h-btn h-btn-accent h-nav-cta" href="#registro">Prueba gratis</a>
          <button className="h-menu-btn" type="button" aria-expanded={open} aria-controls="h-menu" aria-label={open ? "Cerrar menú" : "Abrir menú"} onClick={() => setOpen((v) => !v)}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              {open ? <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                : <path d="M3 7h14M3 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
            </svg>
          </button>
        </div>
        {open && (
          <div className="h-sheet" id="h-menu">
            {LINKS.map(([href, label]) => <a key={href} href={href} onClick={() => setOpen(false)}>{label}</a>)}
            <a className="h-btn h-btn-accent" href="#registro" onClick={() => setOpen(false)}>Prueba 30 días gratis</a>
          </div>
        )}
      </nav>
    </div>
  );
}
