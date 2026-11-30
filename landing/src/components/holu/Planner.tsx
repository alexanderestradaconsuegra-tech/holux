"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { STEPS } from "./data";

/**
 * Recorrido en 3 pasos con un teléfono que muestra pantallas reales de la app de mesa.
 * Escritorio: la escena se queda fija (position: sticky) y el scroll avanza los pasos.
 * Móvil o "reducir movimiento": las pestañas cambian al tocarlas, sin escena fija.
 * Sin GSAP: un solo listener de scroll con requestAnimationFrame.
 */
export default function Planner() {
  const track = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [fill, setFill] = useState(0);
  const [ind, setInd] = useState({ left: 4, width: 0 });
  const [scrub, setScrub] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 961px) and (prefers-reduced-motion: no-preference)");
    const sync = () => setScrub(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!scrub) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = track.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const span = r.height - window.innerHeight;
        const p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
        const x = p * STEPS.length;
        const i = Math.min(STEPS.length - 1, Math.floor(x));
        setActive(i);
        setFill(Math.min(1, x - i));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(raf); };
  }, [scrub]);

  useEffect(() => {
    const b = tabs.current[active];
    if (b) setInd({ left: b.offsetLeft, width: b.offsetWidth });
  }, [active]);

  const go = (i: number) => {
    if (!scrub || !track.current) { setActive(i); setFill(0); return; }
    const el = track.current;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + span * ((i + 0.08) / STEPS.length), behavior: "smooth" });
  };

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = STEPS.length;
    const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : -1;
    if (next < 0) return;
    e.preventDefault();
    tabs.current[next]?.focus();
    go(next);
  };

  return (
    <section id="como" className="h-plan-outer" aria-labelledby="como-title">
      <div className="h-plan-track" ref={track} data-scrub={scrub}>
        <div className="h-plan">
          <h2 id="como-title" className="h-sr">Cómo funciona HOLU</h2>
          <div className="h-tabs" role="tablist" aria-label="Pasos">
            <span className="h-tab-ind" style={{ left: ind.left, width: ind.width, ["--tp" as string]: scrub ? fill : 0 }} aria-hidden="true"><i /></span>
            {STEPS.map((s, i) => (
              <button key={s.tab} ref={(el) => { tabs.current[i] = el; }} className="h-tab" role="tab" type="button"
                id={`h-tab-${i}`} aria-controls={`h-pane-${i}`} aria-selected={active === i} tabIndex={active === i ? 0 : -1}
                onClick={() => go(i)} onKeyDown={(e) => onKey(e, i)}>{s.tab}</button>
            ))}
          </div>
          <div className="h-plan-grid">
            <div className="h-plan-copy">
              {STEPS.map((s, i) => (
                <div key={s.tab} className="h-plan-pane" id={`h-pane-${i}`} role="tabpanel" aria-labelledby={`h-tab-${i}`} data-on={active === i} aria-hidden={active !== i}>
                  <p className="h-eyebrow"><i />{s.eyebrow}</p>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                  <ul className="h-points">
                    {s.points.map((pt) => (
                      <li key={pt}>
                        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="currentColor" opacity=".14" /><path d="M5.5 9.2l2.3 2.2 4.7-4.8" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        {pt}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <div className="h-plan-progress" aria-hidden="true">
                {STEPS.map((s, i) => <span key={s.tab}><i style={{ transform: `scaleX(${i < active ? 1 : i === active ? (scrub ? fill : 1) : 0})` }} /></span>)}
              </div>
            </div>
            <div className="h-phone" aria-hidden="false">
              <div className="h-screen">
                {STEPS.map((s, i) => (
                  <div key={s.screen} className="h-scr" data-on={active === i}>
                    <Image src={s.screen} alt={active === i ? s.alt : ""} fill sizes="(max-width: 760px) 300px, 360px" quality={86} style={{ objectFit: "cover", objectPosition: "top" }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
