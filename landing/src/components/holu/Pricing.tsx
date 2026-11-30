"use client";

import { useState } from "react";
import { ANNUAL_SAVING, ANNUAL_TOTAL, PLAN, WA, clp } from "./data";

export default function Pricing() {
  const [annual, setAnnual] = useState(false);
  const price = annual ? PLAN.annualMonthly : PLAN.monthly;

  return (
    <div className="h-price-wrap">
      <div className="h-toggle" role="radiogroup" aria-label="Forma de pago">
        <button type="button" role="radio" aria-checked={!annual} onClick={() => setAnnual(false)}>Mensual</button>
        <button type="button" role="radio" aria-checked={annual} onClick={() => setAnnual(true)}>Anual <span className="h-save">Ahorra {clp(ANNUAL_SAVING)}</span></button>
      </div>
      <article className="h-price-card" data-hide-sticky>
        <div className="h-price-head">
          <span className="h-chip">30 días gratis · sin tarjeta</span>
          <h3>{PLAN.name}</h3>
          <p>Carta QR, cocina y administración. Un solo plan, sin niveles.</p>
        </div>
        <div className="h-price-num">
          <strong>{clp(price)}</strong><span>/ mes</span>
        </div>
        <p className="h-price-note" aria-live="polite">
          {annual ? <>Pagas {clp(ANNUAL_TOTAL)} por el año completo.</> : <>Sin permanencia: pagas mes a mes.</>}
        </p>
        <ul className="h-price-list">
          {PLAN.features.map((f) => (
            <li key={f}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.3l2.7 2.6 6-6.2" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
              {f}
            </li>
          ))}
        </ul>
        <a className="h-btn h-btn-accent h-btn-block" href="#registro">Crear mi cuenta gratis</a>
        {annual && (
          <a className="h-btn h-btn-ghost h-btn-block" href={`${WA}?text=${encodeURIComponent(`Hola, quiero activar HOLU con el plan anual (${clp(ANNUAL_TOTAL)})`)}`} target="_blank" rel="noopener noreferrer">
            Activar plan anual por WhatsApp
          </a>
        )}
      </article>
    </div>
  );
}
