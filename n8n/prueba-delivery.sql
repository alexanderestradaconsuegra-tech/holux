-- Restaurante de prueba para el delivery ("prueba-delivery"). Pegar en el editor SQL de Supabase.
-- Está aparte de la demo a propósito: la demo se reinicia cada 30 minutos (reset_demo) y borraría pedidos a medio pago.

-- ── 1) Crear / restaurar el restaurante y su carta (idempotente) ───────────────────────────────
insert into restaurants (id, name, settings, activated_at, email_verified_at, trial_ends_at)
values ('prueba-delivery', 'Prueba Delivery',
        '{"concept":"Restaurante de prueba para el delivery","delivery":{"enabled":true,"fee":1500,"min_order":3000,"eta_minutes":40,"zones":"Solo pruebas"}}'::jsonb,
        now(), now(), now() + interval '365 days')
on conflict (id) do update set name = excluded.name, settings = excluded.settings;

insert into menu_items (id, restaurant_id, name, subtitle, category, price, avg_prep_minutes, stock_status, available, visible_client, tags, sort_order) values
  ('pd-1','prueba-delivery','Empanada de pino','Plato de prueba','Entradas',   2500, 8,'OK',true,true,'{}',1),
  ('pd-2','prueba-delivery','Lomo a lo pobre', 'Plato de prueba','Principales',3500,20,'OK',true,true,'{}',2),
  ('pd-3','prueba-delivery','Pastel de choclo','Plato de prueba','Principales',3000,20,'OK',true,true,'{}',3),
  ('pd-4','prueba-delivery','Limonada',        'Plato de prueba','Bebidas',    1500, 3,'OK',true,true,'{}',4)
on conflict (id) do update set price = excluded.price, available = true, visible_client = true;

-- ── 2) Poner el token de PRUEBAS del vendedor (tú, en el editor; nunca por chat) ────────────────
-- update restaurants set mp_access_token = 'APP_USR-...pega-aqui-el-access-token-de-prueba...' where id = 'prueba-delivery';

-- ── 3) Ver cómo va la prueba ────────────────────────────────────────────────────────────────────
-- Pedidos (delivery_requests: pending = esperando pago, paid = pagado y ya en cocina)
select r.id, r.status, r.total, r.mp_payment_id, r.order_id, r.track_token, r.created_at
  from delivery_requests r where r.restaurant_id = 'prueba-delivery' order by r.created_at desc limit 10;
-- Pedido en cocina y reparto
select o.id, o.status as cocina, o.channel, o.total, o.paid_at, d.status as reparto, d.track_token
  from orders o left join deliveries d on d.order_id = o.id
 where o.restaurant_id = 'prueba-delivery' order by o.created_at desc limit 10;
-- Un mismo pago no debe haber creado dos pedidos (esto debe devolver 0 filas)
select mp_payment_id, count(*) from delivery_requests
 where restaurant_id = 'prueba-delivery' and mp_payment_id is not null group by 1 having count(*) > 1;

-- ── 4) Limpiar al terminar (deja el restaurante y la carta, borra pedidos y el token) ────────────
-- delete from deliveries        where restaurant_id = 'prueba-delivery';
-- delete from delivery_requests where restaurant_id = 'prueba-delivery';
-- delete from order_items where order_id in (select id from orders where restaurant_id = 'prueba-delivery');
-- delete from orders            where restaurant_id = 'prueba-delivery';
-- update restaurants set mp_access_token = null where id = 'prueba-delivery';
