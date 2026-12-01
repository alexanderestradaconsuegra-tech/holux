-- Dividir la cuenta por plato.
--
-- Cada pago por plato queda registrado en `table_item_payments` (qué unidades de qué plato se cobraron).
-- El dinero sigue pasando por `pay_table_part` (caja, propina, cierre de mesa y boleta no cambian):
-- `pay_table_items` solo calcula el monto desde la base —nunca desde el navegador— y lo delega.
--
-- Una fila de `table_item_payments` deja de importar sola cuando la mesa se cierra, porque su pedido
-- queda con `paid_at`; no hace falta tocar `pay_table_part`.

create table if not exists public.table_item_payments (
  id            bigserial primary key,
  restaurant_id text    not null,
  table_id      integer not null,
  order_item_id integer not null references public.order_items(id) on delete cascade,
  qty           integer not null check (qty > 0),
  staff_id      uuid,
  created_at    timestamptz not null default now()
);
create index if not exists table_item_payments_item_idx  on public.table_item_payments (order_item_id);
create index if not exists table_item_payments_table_idx on public.table_item_payments (restaurant_id, table_id);

-- Sin políticas a propósito: solo se toca a través de las funciones de abajo (SECURITY DEFINER).
alter table public.table_item_payments enable row level security;
revoke all on public.table_item_payments from anon, authenticated;
revoke all on sequence public.table_item_payments_id_seq from anon, authenticated;

-- Platos por cobrar de una mesa: cuántas unidades tiene cada línea y cuántas ya se cobraron.
create or replace function public.table_items_status(p_table_id integer)
returns table (order_item_id integer, order_id text, dish_name text, unit_price integer,
               qty integer, paid_qty integer, left_qty integer)
language sql stable security definer
set search_path to 'public'
as $$
  select oi.id, oi.order_id, oi.dish_name, oi.unit_price, oi.qty,
         coalesce(sum(ip.qty), 0)::integer,
         (oi.qty - coalesce(sum(ip.qty), 0))::integer
    from orders o
    join order_items oi on oi.order_id = o.id
    left join table_item_payments ip on ip.order_item_id = oi.id
   where o.restaurant_id = get_user_restaurant_id()
     and o.table_id = p_table_id
     and o.paid_at is null
     and o.status <> 'cancelled'
   group by oi.id, o.created_at
   order by o.created_at, oi.id;
$$;

-- p_items: [{"id": <order_item_id>, "qty": <unidades>}, ...]
create or replace function public.pay_table_items(
  p_table_id integer,
  p_items    jsonb,
  p_tip      integer default 0,
  p_method   text    default 'Efectivo',
  p_staff_id uuid    default null
)
returns table (paid integer, remaining integer, settled boolean, ticket_id uuid)
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_rid       text := get_user_restaurant_id();
  v_bill      integer;
  v_paid      integer;
  v_item_paid integer;
  v_sum       integer := 0;
  v_amount    integer;
  v_left_all  integer;
  v_unit      integer;
  v_left      integer;
  r           record;
begin
  if v_rid is null or v_rid = '' then
    raise exception 'Sesión inválida';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige al menos un plato';
  end if;

  -- Mismo candado que pay_table_part: dos cobros a la vez en una mesa se atienden uno tras otro.
  select bill_total into v_bill
    from tables
   where id = p_table_id and restaurant_id = v_rid
   for update;
  if not found then
    raise exception 'Mesa no encontrada';
  end if;

  -- No se mezcla con la división por monto: no sabríamos qué platos cubre ese dinero.
  select coalesce(sum(tp.amount), 0) into v_paid
    from table_payments tp
   where tp.restaurant_id = v_rid and tp.table_id = p_table_id and tp.settled_at is null;
  select coalesce(sum(ip.qty * oi.unit_price), 0) into v_item_paid
    from table_item_payments ip
    join order_items oi on oi.id = ip.order_item_id
    join orders o on o.id = oi.order_id
   where ip.restaurant_id = v_rid and ip.table_id = p_table_id and o.paid_at is null;
  if v_paid > v_item_paid then
    raise exception 'Esta mesa ya tiene pagos por monto. Termina de cobrarla por monto.';
  end if;

  if p_staff_id is not null and not exists (
    select 1 from staff where id = p_staff_id and restaurant_id = v_rid
  ) then
    p_staff_id := null;
  end if;

  for r in
    select (e->>'id')::integer as id, sum((e->>'qty')::integer)::integer as qty
      from jsonb_array_elements(p_items) e
     group by 1
  loop
    if r.qty is null or r.qty <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select oi.unit_price,
           oi.qty - coalesce((select sum(ip.qty) from table_item_payments ip where ip.order_item_id = oi.id), 0)
      into v_unit, v_left
      from order_items oi
      join orders o on o.id = oi.order_id
     where oi.id = r.id
       and o.restaurant_id = v_rid and o.table_id = p_table_id
       and o.paid_at is null and o.status <> 'cancelled';
    if not found then
      raise exception 'Ese plato no está en esta cuenta';
    end if;
    if r.qty > v_left then
      raise exception 'Ya se cobró parte de ese plato: quedan % por cobrar', v_left;
    end if;

    v_sum := v_sum + r.qty * v_unit;
    insert into table_item_payments (restaurant_id, table_id, order_item_id, qty, staff_id)
    values (v_rid, p_table_id, r.id, r.qty, p_staff_id);
  end loop;

  -- Si ya no queda ninguna unidad por cobrar, este pago salda el resto de la cuenta (absorbe
  -- cualquier diferencia entre el total del pedido y la suma de sus platos). Si no, nunca más
  -- de lo que falta.
  select coalesce(sum(oi.qty - coalesce((select sum(ip.qty) from table_item_payments ip where ip.order_item_id = oi.id), 0)), 0)
    into v_left_all
    from orders o
    join order_items oi on oi.order_id = o.id
   where o.restaurant_id = v_rid and o.table_id = p_table_id
     and o.paid_at is null and o.status <> 'cancelled';

  v_amount := case when v_left_all <= 0 then v_bill - v_paid else least(v_sum, v_bill - v_paid) end;
  if v_amount <= 0 then
    raise exception 'Esta mesa no tiene nada pendiente por cobrar';
  end if;

  return query
    select pt.paid, pt.remaining, pt.settled, pt.ticket_id
      from pay_table_part(p_table_id, v_amount, p_tip, p_method, p_staff_id) pt;
end;
$$;

revoke all on function public.table_items_status(integer) from public, anon;
revoke all on function public.pay_table_items(integer, jsonb, integer, text, uuid) from public, anon;
grant execute on function public.table_items_status(integer) to authenticated;
grant execute on function public.pay_table_items(integer, jsonb, integer, text, uuid) to authenticated;
