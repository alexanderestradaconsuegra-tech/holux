-- "Ganancias": cuánto deja cada plato, no solo cuánto vende.
--
-- El costo va en tabla aparte (no en menu_items) porque menu_items la lee cualquiera con la carta QR.
create table if not exists public.dish_costs (
  menu_item_id  text primary key references public.menu_items(id) on delete cascade,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  cost          integer not null check (cost > 0),
  updated_at    timestamptz not null default now()
);
create index if not exists dish_costs_restaurant_idx on public.dish_costs (restaurant_id);
alter table public.dish_costs enable row level security;
revoke all on public.dish_costs from anon, authenticated;
grant select on public.dish_costs to authenticated;
drop policy if exists dish_costs_admin on public.dish_costs;
create policy dish_costs_admin on public.dish_costs for select to authenticated
  using (restaurant_id = get_user_restaurant_id() and is_restaurant_admin());

-- Guardar el costo de un plato (null = borrar y volver a usar la receta).
create or replace function public.save_dish_cost(p_menu_item_id text, p_cost integer)
returns void language plpgsql security definer
set search_path to 'public'
as $$
declare v_rid text := get_user_restaurant_id();
begin
  if coalesce(v_rid, '') = '' or not is_restaurant_admin() then raise exception 'No autorizado'; end if;
  if not exists (select 1 from menu_items where id = p_menu_item_id and restaurant_id = v_rid) then
    raise exception 'Ese plato no está en tu carta';
  end if;
  if p_cost is null then
    delete from dish_costs where menu_item_id = p_menu_item_id;
  elsif p_cost <= 0 or p_cost > 10000000 then
    raise exception 'Ingresa un costo válido';
  else
    insert into dish_costs (menu_item_id, restaurant_id, cost) values (p_menu_item_id, v_rid, p_cost)
    on conflict (menu_item_id) do update set cost = excluded.cost, updated_at = now();
  end if;
end;
$$;

-- Una fila por plato de la carta: ventas cobradas del período y costo por unidad.
-- El costo es el que escribió el dueño; si no hay, la suma de su receta (solo si TODOS los insumos tienen precio).
create or replace function public.dish_profit(p_days integer default 30)
returns table (menu_item_id text, dish_name text, category text, price integer, tags text[], available boolean,
               sold bigint, revenue bigint, cost integer, cost_source text)
language plpgsql stable security definer
set search_path to 'public'
as $$
declare v_rid text := get_user_restaurant_id();
begin
  if coalesce(v_rid, '') = '' or not is_restaurant_admin() then raise exception 'No autorizado'; end if;
  return query
  with ventas as (
    select oi.menu_item_id mid, sum(oi.qty)::bigint q, sum(oi.qty * oi.unit_price)::bigint t
      from orders o join order_items oi on oi.order_id = o.id
     where o.restaurant_id = v_rid and o.paid_at is not null and o.status <> 'cancelled'
       and o.paid_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
     group by 1
  ), receta as (
    select ri.menu_item_id mid, round(sum(ri.qty_per_unit * i.cost_price))::integer c,
           bool_and(coalesce(i.cost_price, 0) > 0) completa
      from recipe_items ri join inventory i on i.id = ri.inventory_id
     where ri.restaurant_id = v_rid group by 1
  )
  select m.id, m.name, coalesce(m.category, 'Sin categoría'), m.price, m.tags, m.available,
         coalesce(v.q, 0), coalesce(v.t, 0),
         coalesce(d.cost, case when r.completa and r.c > 0 then r.c end),
         case when d.cost is not null then 'manual' when r.completa and r.c > 0 then 'receta' end
    from menu_items m
    left join ventas v on v.mid = m.id
    left join receta r on r.mid = m.id
    left join dish_costs d on d.menu_item_id = m.id
   where m.restaurant_id = v_rid
   order by coalesce(v.t, 0) desc, m.name;
end;
$$;
revoke all on function public.save_dish_cost(text, integer) from public, anon;
revoke all on function public.dish_profit(integer) from public, anon;
grant execute on function public.save_dish_cost(text, integer) to authenticated;
grant execute on function public.dish_profit(integer) to authenticated;
create index if not exists orders_restaurant_paid_idx on public.orders (restaurant_id, paid_at) where paid_at is not null;

-- Demo: costos y 30 días de ventas inventadas, para que Ventas y Ganancias muestren algo. Se llama ANTES de
-- cargar el inventario y las recetas, así estas ventas viejas no descuentan stock.
create or replace function public.seed_demo_history()
returns void language plpgsql security definer
set search_path to 'public'
as $$
begin
  insert into dish_costs (menu_item_id, restaurant_id, cost)
  select v.id, 'demo', v.c from (values
    ('demo-d1',3200),('demo-d2',1900),('demo-d3',4300),('demo-d4',7900),('demo-d5',9800),('demo-d6',3900),
    ('demo-d7',5200),('demo-d8',900),('demo-b1',1500),('demo-b2',2900),('demo-b3',800)) v(id, c)
  on conflict (menu_item_id) do update set cost = excluded.cost;

  insert into orders (id, restaurant_id, status, channel, eta_minutes, total, created_at, paid_at)
  select format('DEMO-H-%s-%s', d, n), 'demo', 'served', 'QR Mesa', 0, 0, ts - interval '50 minutes', ts
    from (select d, n, ((now() at time zone 'America/Santiago')::date - d + time '13:00' + (n * interval '95 minutes'))
                       at time zone 'America/Santiago' ts
            from generate_series(1, 29) d, generate_series(1, 6) n) x;

  insert into order_items (order_id, menu_item_id, dish_name, qty, unit_price)
  select o.id, m.id, m.name, 1 + (abs(hashtext(o.id || m.id)) % 2), m.price
    from orders o
    join (values ('demo-d1',30),('demo-d2',55),('demo-d3',8),('demo-d4',60),('demo-d5',9),('demo-d6',38),('demo-d7',10),
                 ('demo-d8',12),('demo-d9',28),('demo-b1',45),('demo-b2',40),('demo-b3',14)) p(id, pct)
      on abs(hashtext(p.id || o.id)) % 100 < p.pct
    join menu_items m on m.id = p.id
   where o.restaurant_id = 'demo' and o.id like 'DEMO-H-%';

  update orders o set total = s.t
    from (select order_id, sum(qty * unit_price)::integer t from order_items where order_id like 'DEMO-H-%' group by 1) s
   where s.order_id = o.id;
  delete from orders where restaurant_id = 'demo' and id like 'DEMO-H-%' and total = 0;
end;
$$;
revoke all on function public.seed_demo_history() from public, anon, authenticated;

do $$
declare v text := pg_get_functiondef('public.reset_demo()'::regprocedure);
begin
  if v not like '%seed_demo_history%' then
    if v not like '%insert into inventory (id,%' then raise exception 'reset_demo cambió: no encuentro dónde agregar el historial'; end if;
    execute replace(v, 'insert into inventory (id,', E'perform seed_demo_history();\n\n  insert into inventory (id,');
  end if;
end $$;
