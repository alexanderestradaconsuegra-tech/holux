// Cálculo de "Ganancias" (sin pantalla, para poder probarlo: node tests/ganancias-calc.test.mjs).
//
// Precio de carta en Chile = con IVA. El 19% no es del restaurante, así que la ganancia de un plato es
//   precio / 1,19 − costo (el costo se ingresa sin IVA).
// Los platos se comparan SOLO con los de su categoría: una bebida siempre deja menos pesos que un fondo.
export const IVA = 0.19;
export const net = (price) => (Number(price) || 0) / (1 + IVA);

export const MAX_RAISE = 0.08; // nunca sugerir más de 8% de una vez
const roundUp100 = (n) => Math.ceil(n / 100) * 100;

// Sube hasta acercar la ganancia al promedio de su categoría, con tope de 8% y redondeado a $100.
export function suggestPrice(price, margin, target) {
  const wanted = price + Math.max(0, target - margin) * (1 + IVA);
  const cap = Math.floor((price * (1 + MAX_RAISE)) / 100) * 100;
  const next = Math.min(roundUp100(wanted), cap);
  return next > price ? next : null;
}

export function analyze(rows, days = 30) {
  const perMonth = 30 / days;
  const dishes = (rows || []).map((r) => {
    const price = Number(r.price) || 0, sold = Number(r.sold) || 0, revenue = Number(r.revenue) || 0;
    const cost = r.cost == null ? null : Number(r.cost);
    const margin = cost == null ? null : net(price) - cost;
    return {
      id: r.menu_item_id, name: r.dish_name, category: r.category, tags: r.tags || [], available: r.available !== false,
      price, sold, revenue, cost, source: r.cost_source || null, margin,
      costPct: cost == null || !price ? null : cost / net(price),
      profit: cost == null ? null : net(revenue) - cost * sold,
    };
  });

  const byCat = {};
  dishes.forEach((d) => { if (d.cost != null && d.available) (byCat[d.category] ||= []).push(d); });

  Object.values(byCat).forEach((list) => {
    const sold = list.reduce((a, d) => a + d.sold, 0);
    const avg = sold ? list.reduce((a, d) => a + d.margin * d.sold, 0) / sold : 0;
    list.forEach((d) => {
      // Se vende bien = al menos 70% de lo que le tocaría si todos los de su categoría vendieran igual.
      const popular = sold > 0 && d.sold >= (0.7 * sold) / list.length;
      if (d.margin <= 0) d.action = "loses";
      else if (list.length < 2 || sold < 10) d.action = "wait"; // sin con qué comparar, no se aconseja
      else if (popular) d.action = d.margin >= avg ? "star" : "raise";
      else d.action = d.margin >= avg ? "promote" : "review";
      if (d.action === "loses" || d.action === "raise") {
        d.newPrice = d.action === "loses" ? roundUp100((d.cost / 0.7) * (1 + IVA)) : suggestPrice(d.price, d.margin, avg);
        if (!d.newPrice) d.action = "star";
        else d.gain = Math.round((net(d.newPrice) - net(d.price)) * d.sold * perMonth);
      }
    });
  });

  const costed = dishes.filter((d) => d.cost != null);
  const missing = dishes.filter((d) => d.cost == null).sort((a, b) => b.revenue - a.revenue);
  const revenue = dishes.reduce((a, d) => a + d.revenue, 0);
  const costedRevenue = costed.reduce((a, d) => a + d.revenue, 0);
  return {
    dishes, missing,
    profit: Math.round(costed.reduce((a, d) => a + d.profit, 0)),
    revenue,
    coverage: revenue ? costedRevenue / revenue : 0,
    opportunity: dishes.reduce((a, d) => a + (d.gain || 0), 0),
    ranking: [...costed].sort((a, b) => b.profit - a.profit),
  };
}
