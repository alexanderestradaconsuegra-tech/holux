"use client";

import { useState } from "react";
import { PLANS, WA, annualSaving, annualTotal, clp, type Plan } from "./data";

const Check = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.3l2.7 2.6 6-6.2" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

function PlanCard({ plan, annual, featured }: { plan: Plan; annual: boolean; featured?: boolean }) {
  const price = annual ? plan.annualMonthly : plan.monthly;
  return (
    <article className={`h-price-card${featured ? " is-featured" : ""}`} data-hide-sticky>
      <div className="h-price-head">
        <span className="h-chip">{featured ? "Incluye delivery" : "30 días gratis · sin tarjeta"}</span>
        <h3>{plan.name}</h3>
        <p>{plan.tagline}</p>
      </div>
      <div className="h-price-num">
        <strong>{clp(price)}</strong><span>/ mes</span>
      </div>
      <p className="h-price-note" aria-live="polite">
        {annual ? <>Pagas {clp(annualTotal(plan))} por el año completo.</> : <>Sin permanencia: pagas mes a mes.</>}
      </p>
      <ul className="h-price-list">
        {plan.features.map((f) => (
          <li key={f}><Check />{f}</li>
        ))}
      </ul>
      <a className={`h-btn ${featured ? "h-btn-accent" : "h-btn-ghost"} h-btn-block`} href="#registro">Probar 30 días gratis</a>
      {annual && (
        <a className="h-btn h-btn-ghost h-btn-block" href={`${WA}?text=${encodeURIComponent(`Hola, quiero activar ${plan.name} con el plan anual (${clp(annualTotal(plan))})`)}`} target="_blank" rel="noopener noreferrer">
          Activar plan anual por WhatsApp
        </a>
      )}
    </article>
  );
}

export default function Pricing() {
  const [annual, setAnnual] = useState(false);

  return (
    <div className="h-price-wrap">
      <div className="h-toggle" role="radiogroup" aria-label="Forma de pago">
        <button type="button" role="radio" aria-checked={!annual} onClick={() => setAnnual(false)}>Mensual</button>
        <button type="button" role="radio" aria-checked={annual} onClick={() => setAnnual(true)}>Anual <span className="h-save">Ahorra hasta {clp(annualSaving(PLANS.completo))}</span></button>
      </div>
      <div className="h-price-grid">
        <PlanCard plan={PLANS.basico} annual={annual} />
        <PlanCard plan={PLANS.completo} annual={annual} featured />
      </div>
      <p className="h-price-foot">Los 30 días gratis valen para los dos planes y los empiezas con las funciones del Básico. Para cobrar delivery cada restaurante conecta su propia cuenta de MercadoPago. Puedes subir o bajar de plan cuando quieras desde tu panel.</p>
    </div>
  );
}
