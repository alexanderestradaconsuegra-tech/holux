"use client";

import { useEffect, useState } from "react";

/**
 * Efectos livianos de toda la página, en un solo componente:
 *  - Aparición al hacer scroll: solo para elementos que están BAJO el primer pantallazo
 *    al cargar (así lo visible nunca parpadea). Sin "reducir movimiento" no se anima nada.
 *  - Botón fijo "Prueba gratis" en móvil, oculto cuando ya hay otro botón de registro a la vista.
 */
export default function PageFx() {
  const [sticky, setSticky] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = reduce ? null : new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.remove("h-pre"); io?.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    if (io) {
      document.querySelectorAll<HTMLElement>("[data-rv]").forEach((el) => {
        if (el.getBoundingClientRect().top > window.innerHeight) { el.classList.add("h-pre"); io.observe(el); }
      });
    }

    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-hide-sticky]"));
    const visible = new Set<Element>();
    const update = () => setSticky(window.scrollY > window.innerHeight * 0.8 && visible.size === 0);
    const io2 = new IntersectionObserver((es) => {
      es.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
      update();
    });
    targets.forEach((t) => io2.observe(t));
    window.addEventListener("scroll", update, { passive: true });
    update();
    return () => { io?.disconnect(); io2.disconnect(); window.removeEventListener("scroll", update); };
  }, []);

  return (
    <div className={`h-sticky${sticky ? " on" : ""}`} aria-hidden={!sticky}>
      <a className="h-btn h-btn-accent h-btn-block" href="#registro" tabIndex={sticky ? 0 : -1}>Prueba 30 días gratis</a>
    </div>
  );
}
