import { NextRequest, NextResponse } from "next/server";

// Registration creates the account right away: n8n's signup-free webhook
// calls restaurant-onboard, which builds the restaurant, the login and the
// tables, and starts a real 30-day trial (trial_ends_at defaults on that
// table). No MercadoPago step here — that only comes back in if the trial
// expires and the owner activates or resubscribes from the panel.
//
// Anti-abuse (cada envío crea un restaurante real y manda correo):
//  - honeypot `website`: los bots lo llenan, las personas no lo ven.
//  - `elapsed`: un formulario enviado en menos de 3 s no lo llenó una persona.
//  - límite por IP: 5 intentos por hora y 3 por IP+correo en el mismo periodo.
// Los dos primeros responden "ok" sin llamar a n8n, para no darle pistas al bot.
// El límite vive en memoria: sirve con 1 réplica (la configuración actual). Si el
// servicio escala a más réplicas, hay que moverlo a Redis o a n8n.

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_IP = 5;
const MAX_PER_EMAIL = 3;
const hits = new Map<string, number[]>();

function tooMany(key: string, max: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  }
  return false;
}

const clip = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const n8nBase = process.env.N8N_WEBHOOK_BASE_URL;

  if (!n8nBase) {
    return NextResponse.json({ error: "signup_unavailable" }, { status: 503 });
  }

  if (clip(body?.website, 200) !== "" || Number(body?.elapsed) < 3000) {
    return NextResponse.json({ ok: true });
  }

  const email = clip(body?.email, 200).toLowerCase();
  const restaurant = clip(body?.restaurant, 120);
  const owner = clip(body?.name, 120);

  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !restaurant || !owner) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (tooMany(`ip:${ip}`, MAX_PER_IP) || tooMany(`em:${ip}:${email}`, MAX_PER_EMAIL)) {
    return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
  }

  try {
    const res = await fetch(`${n8nBase}/webhook/signup-free`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        restaurant_name: restaurant,
        owner_name: owner,
        owner_email: email,
        phone: clip(body?.phone, 30) || null,
        plan: clip(body?.plan, 20) || "pro",
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return NextResponse.json({ error: "signup_failed" }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "signup_failed" }, { status: 502 });
  }
}
