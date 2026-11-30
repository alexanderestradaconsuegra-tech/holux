"use client";

import { useState } from "react";

type State = "idle" | "loading" | "done";

/**
 * Registro gratis. Misma lógica que antes: /api/subscribe valida, aplica honeypot (`website`),
 * tiempo mínimo (`elapsed`) y límite de intentos, y llama al webhook signup-free de n8n.
 */
export default function RegisterForm() {
  const [form, setForm] = useState({ name: "", restaurant: "", email: "", phone: "", plan: "pro", website: "" });
  const [openedAt] = useState(() => Date.now());
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState("");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("loading");
    setError("");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, elapsed: Date.now() - openedAt }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        setError("Recibimos muchos intentos desde tu conexión. Espera un rato o escríbenos por WhatsApp.");
        setState("idle");
        return;
      }
      if (!res.ok || !data?.ok) throw new Error("sin cuenta creada");
      setState("done");
    } catch {
      setError("No pudimos crear tu cuenta. Revisa los datos e inténtalo de nuevo.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <div className="h-form h-form-done" role="status">
        <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21" fill="currentColor" opacity=".12" /><path d="M13 22.5l6 6 12-12.5" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <h3>Cuenta creada</h3>
        <p>Te enviamos tu usuario y contraseña al correo que registraste. Con eso entras a <b>app.holu.pro</b>: tu restaurante ya está creado, con 30 días gratis para probarlo.</p>
        <a className="h-btn h-btn-accent h-btn-block" href="https://app.holu.pro" target="_blank" rel="noopener noreferrer">Entrar a mi cuenta</a>
      </div>
    );
  }

  return (
    <form className="h-form" onSubmit={submit} noValidate={false}>
      <h3>Crea tu cuenta</h3>
      <p>30 días gratis, sin tarjeta. Te llegan tus claves por correo y ya puedes entrar.</p>
      <div className="h-honey" aria-hidden="true">
        <label>No completar este campo<input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} /></label>
      </div>
      <label className="h-field"><span>Nombre del restaurante</span>
        <input type="text" name="restaurant" autoComplete="organization" placeholder="Ej: La Picada del Puerto" required value={form.restaurant} onChange={set("restaurant")} /></label>
      <label className="h-field"><span>Tu nombre</span>
        <input type="text" name="name" autoComplete="name" placeholder="Tu nombre" required value={form.name} onChange={set("name")} /></label>
      <label className="h-field"><span>Correo electrónico</span>
        <input type="email" name="email" autoComplete="email" inputMode="email" placeholder="tu@correo.cl" required value={form.email} onChange={set("email")} /></label>
      <label className="h-field"><span>WhatsApp <em>(opcional)</em></span>
        <input type="tel" name="phone" autoComplete="tel" inputMode="tel" placeholder="+56 9 1234 5678" value={form.phone} onChange={set("phone")} /></label>
      {error && <p className="h-form-error" role="alert">{error}</p>}
      <button type="submit" className="h-btn h-btn-accent h-btn-block" disabled={state === "loading"}>
        {state === "loading" ? "Creando tu cuenta…" : "Crear mi cuenta gratis"}
      </button>
    </form>
  );
}
