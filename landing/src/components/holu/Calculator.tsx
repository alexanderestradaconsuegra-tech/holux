"use client";

import { useState } from "react";
import { PLAN, clp } from "./data";

/** "Haz la cuenta tú mismo": solo aritmética con el ticket que escribe el dueño. No promete ventas. */
export default function Calculator() {
  const [raw, setRaw] = useState("12000");
  const ticket = Math.max(0, parseInt(raw.replace(/\D/g, ""), 10) || 0);
  const valid = ticket >= 1000;
  const monthlyOrders = valid ? Math.ceil(PLAN.monthly / ticket) : 0;
  const annualOrders = valid ? Math.ceil(PLAN.annualMonthly / ticket) : 0;
  const perDay = Math.round(PLAN.monthly / 30);
  const perDayAnnual = Math.round(PLAN.annualMonthly / 30);

  return (
    <div className="h-calc">
      <label className="h-calc-field">
        <span>¿Cuánto vale, en promedio, un pedido en tu local?</span>
        <div className="h-calc-input">
          <b aria-hidden="true">$</b>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={ticket ? ticket.toLocaleString("es-CL") : ""}
            onChange={(e) => setRaw(e.target.value)}
            aria-describedby="h-calc-help"
            placeholder="12.000"
          />
        </div>
        <small id="h-calc-help">Ejemplo con $12.000. Cámbialo por el de tu restaurante.</small>
      </label>
      <div className="h-calc-out" aria-live="polite">
        {valid ? (
          <>
            <p className="h-calc-big"><strong>{monthlyOrders}</strong> {monthlyOrders === 1 ? "pedido" : "pedidos"} <span>al mes y HOLU ya se pagó</span></p>
            <ul>
              <li><b>{clp(perDay)}</b><span>al día en el plan mensual ({clp(PLAN.monthly)})</span></li>
              <li><b>{clp(perDayAnnual)}</b><span>al día pagando el año ({annualOrders} {annualOrders === 1 ? "pedido" : "pedidos"} al mes)</span></li>
            </ul>
          </>
        ) : (
          <p className="h-calc-big"><span>Escribe un valor desde $1.000 para ver la cuenta.</span></p>
        )}
      </div>
    </div>
  );
}
