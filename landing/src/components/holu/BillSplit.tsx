"use client";

import { useState } from "react";
import { clp } from "./data";

const SUBTOTAL = 25800; // ceviche 9.900 + lomo 15.900, el mismo pedido del recorrido

/** Demo real del cálculo de la cuenta: propina sugerida del 10% y división entre personas. */
export default function BillSplit() {
  const [people, setPeople] = useState(2);
  const [tip, setTip] = useState(true);
  const tipAmount = tip ? Math.round(SUBTOTAL * 0.1) : 0;
  const total = SUBTOTAL + tipAmount;
  const each = Math.ceil(total / people);

  return (
    <div className="h-bill">
      <div className="h-bill-row"><span>Subtotal · Mesa 7</span><b>{clp(SUBTOTAL)}</b></div>
      <button type="button" className="h-switch" role="switch" aria-checked={tip} onClick={() => setTip((v) => !v)}>
        <span>Propina sugerida 10%</span>
        <span className="h-switch-ui" aria-hidden="true"><i /></span>
        <b>{clp(tipAmount)}</b>
      </button>
      <div className="h-bill-row h-bill-total"><span>Total</span><b>{clp(total)}</b></div>
      <div className="h-stepper" role="group" aria-label="Dividir la cuenta">
        <span>Dividir entre</span>
        <button type="button" aria-label="Una persona menos" disabled={people <= 1} onClick={() => setPeople((p) => Math.max(1, p - 1))}>−</button>
        <output aria-live="polite">{people} {people === 1 ? "persona" : "personas"}</output>
        <button type="button" aria-label="Una persona más" disabled={people >= 8} onClick={() => setPeople((p) => Math.min(8, p + 1))}>+</button>
      </div>
      <div className="h-bill-each"><span>Cada uno paga</span><strong>{clp(each)}</strong></div>
    </div>
  );
}
