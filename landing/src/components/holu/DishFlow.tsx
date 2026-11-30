"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { DISHES, clp } from "./data";

/** Coverflow de platos: arrastrar, deslizar, flechas del teclado o botones. Sin autoplay (ahorra CPU y no distrae). */
export default function DishFlow() {
  const [active, setActive] = useState(1);
  const start = useRef<number | null>(null);
  const n = DISHES.length;
  const move = (d: number) => setActive((a) => (a + d + n) % n);

  return (
    <div className="h-flow-wrap">
      <div
        className="h-flow"
        role="group"
        aria-roledescription="carrusel"
        aria-label="Carta de ejemplo"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); move(1); } if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); } }}
        onPointerDown={(e) => { start.current = e.clientX; }}
        onPointerUp={(e) => { if (start.current === null) return; const dx = e.clientX - start.current; start.current = null; if (Math.abs(dx) > 40) move(dx < 0 ? 1 : -1); }}
        onPointerCancel={() => { start.current = null; }}
      >
        {DISHES.map((d, i) => {
          let off = i - active;
          if (off > n / 2) off -= n;
          if (off < -n / 2) off += n;
          const abs = Math.abs(off);
          return (
            <button
              key={d.id}
              type="button"
              className="h-card"
              data-active={off === 0}
              aria-label={`${d.name}, ${clp(d.price)}`}
              aria-current={off === 0 ? "true" : undefined}
              tabIndex={-1}
              onClick={() => setActive(i)}
              style={{
                transform: `translateX(calc(${off} * var(--h-step))) scale(${1 - Math.min(abs, 3) * 0.12}) rotateY(${off * -6}deg)`,
                zIndex: 10 - abs,
                opacity: abs > 2 ? 0 : 1,
                pointerEvents: abs > 2 ? "none" : undefined,
              }}
            >
              <Image src={`/platos/${d.id}.jpg`} alt="" fill sizes="(max-width: 760px) 62vw, 300px" quality={78} style={{ objectFit: "cover" }} draggable={false} />
              <span className="h-card-info">
                <b>{d.name}</b>
                <small>{d.desc}</small>
                <em>{clp(d.price)}</em>
              </span>
            </button>
          );
        })}
      </div>
      <div className="h-flow-nav">
        <button type="button" className="h-iconbtn" aria-label="Plato anterior" onClick={() => move(-1)}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M11 4L6 9l5 5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div className="h-pager" aria-hidden="true">{DISHES.map((d, i) => <span key={d.id} data-on={i === active} />)}</div>
        <button type="button" className="h-iconbtn" aria-label="Plato siguiente" onClick={() => move(1)}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M7 4l5 5-5 5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      <p className="h-sr" aria-live="polite">{DISHES[active].name}, {clp(DISHES[active].price)}</p>
    </div>
  );
}
