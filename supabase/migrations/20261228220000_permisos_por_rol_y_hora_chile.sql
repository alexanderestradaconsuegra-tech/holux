-- Auditoría 28 dic. 2026.
--
-- 1) Las reglas (RLS) separaban un restaurante de otro, pero no al dueño de su personal: un camarero con su PIN
--    podía, llamando a la API, cambiar precios, ascenderse a administrador o dejar la cuenta de una mesa en $1 y
--    cobrarla. La pantalla no lo ofrecía, pero la base lo aceptaba.
-- 2) increment_cash_session (vieja, sin uso) la podía llamar cualquiera SIN sesión e inflar la caja de cualquier
--    restaurante; staff_login permitía probar PIN sin el límite de intentos de la función staff-login.
-- 3) El código de activación leía user_metadata (editable por el usuario) y además chocaba con el candado de
--    facturación: nunca activaba una cuenta.
-- 4) "Ventas del día" cortaba a medianoche UTC: a las 21:00 en Chile volvía a cero, en plena cena.

-- ── 1) permisos por rol ─────────────────────────────────────────────────────
create or replace function public.is_restaurant_admin()
returns boolean language sql stable
set search_path to 'public'
as $$ select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' $$;

-- Políticas RESTRICTIVAS: se suman (AND) a las de aislamiento por restaurante que ya existen.
do $$
declare t text; c text;
begin
  foreach t in array array['menu_items','staff','inventory','recipe_items','restaurants'] loop
    foreach c in array array['insert','update','delete'] loop
      execute format('drop policy if exists solo_admin_%s on public.%I', c, t);
      execute format('create policy solo_admin_%s on public.%I as restrictive for %s to authenticated %s',
        c, t, c,
        case c when 'insert' then 'with check (is_restaurant_admin())'
               when 'delete' then 'using (is_restaurant_admin())'
               else 'using (is_restaurant_admin()) with check (is_restaurant_admin())' end);
    end loop;
  end loop;
  -- Mesas: crear y borrar es del dueño; el personal sí las actualiza (tomar mesa, propina).
  foreach c in array array['insert','delete'] loop
    execute format('drop policy if exists solo_admin_%s on public.tables', c);
    execute format('create policy solo_admin_%s on public.tables as restrictive for %s to authenticated %s',
      c, c, case c when 'insert' then 'with check (is_restaurant_admin())' else 'using (is_restaurant_admin())' end);
  end loop;
end $$;

-- Nadie crea ni borra restaurantes, pedidos o platos de un pedido directamente: eso pasa por funciones.
revoke insert, delete on public.restaurants from authenticated, anon;
revoke insert, delete on public.orders from authenticated, anon;
revoke insert, update, delete on public.order_items from authenticated, anon;
revoke update, delete on public.cash_movements from authenticated, anon;
revoke delete on public.cash_sessions from authenticated, anon;

-- Columnas de dinero: solo las mueven las funciones (que corren como dueñas de la base, no como 'authenticated').
create or replace function public.guard_money_columns()
returns trigger language plpgsql
set search_path to 'public'
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_table_name = 'tables' then
    if new.bill_total is distinct from old.bill_total then
      raise exception 'La cuenta de la mesa la calcula el sistema.';
    end if;
    if (new.qr_token is distinct from old.qr_token or new.active is distinct from old.active)
       and not is_restaurant_admin() then
      raise exception 'Solo el administrador puede cambiar el QR de una mesa.';
    end if;
  elsif tg_table_name = 'orders' then
    if new.total is distinct from old.total or new.paid_at is distinct from old.paid_at
       or new.table_id is distinct from old.table_id then
      raise exception 'El total y el pago de un pedido los calcula el sistema.';
    end if;
    if new.status is distinct from old.status and 'cancelled' in (new.status, old.status) then
      raise exception 'Para anular un pedido se necesita un motivo.';
    end if;
  elsif tg_table_name = 'cash_sessions' then
    if tg_op = 'INSERT' then
      if new.status <> 'open' or new.cash_total <> 0 or new.card_total <> 0 or new.transfer_total <> 0
         or new.tips_total <> 0 or new.expenses_total <> 0 then
        raise exception 'La caja se abre en cero.';
      end if;
    elsif (to_jsonb(new) - 'turn') is distinct from (to_jsonb(old) - 'turn') then
      raise exception 'Los montos de la caja los calcula el sistema.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_money on public.tables;
create trigger guard_money before update on public.tables for each row execute function guard_money_columns();
drop trigger if exists guard_money on public.orders;
create trigger guard_money before update on public.orders for each row execute function guard_money_columns();
drop trigger if exists guard_money on public.cash_sessions;
create trigger guard_money before insert or update on public.cash_sessions for each row execute function guard_money_columns();

-- ── 2) funciones abiertas ───────────────────────────────────────────────────
drop function if exists public.increment_cash_session(text, integer, integer);
drop function if exists public.increment_cash_session(text, integer, integer, text);
revoke all on function public.staff_login(text, text) from public, anon, authenticated;
grant execute on function public.staff_login(text, text) to service_role;

-- ── 3) código de activación ─────────────────────────────────────────────────
create or replace function public.reject_billing_column_tampering()
returns trigger
language plpgsql
as $function$
declare
  v_delivery jsonb;
begin
  if auth.role() = 'authenticated' then
    if (new.activated_at is distinct from old.activated_at
           and coalesce(current_setting('holu.allow_activation', true), '') <> 'on')
       or new.trial_ends_at is distinct from old.trial_ends_at
       or new.activation_code is distinct from old.activation_code
       or (new.mp_access_token is distinct from old.mp_access_token
           and coalesce(current_setting('holu.allow_mp_token', true), '') <> 'on')
       or new.email_verified_at is distinct from old.email_verified_at
       or new.email_verify_token is distinct from old.email_verify_token then
      raise exception 'Estas columnas no se pueden modificar desde el panel.';
    end if;

    v_delivery := case when jsonb_typeof(new.settings->'delivery') = 'object'
                       then new.settings->'delivery' else '{}'::jsonb end;
    new.settings := jsonb_set(
      coalesce(new.settings, '{}'::jsonb), '{delivery}',
      (v_delivery - 'enabled' - 'managed_by')
        || jsonb_strip_nulls(jsonb_build_object(
             'enabled',    old.settings #> '{delivery,enabled}',
             'managed_by', old.settings #> '{delivery,managed_by}')));
  end if;
  return new;
end;
$function$;

create or replace function public.activate_restaurant(p_code text)
returns boolean language plpgsql security definer
set search_path to 'public'
as $$
declare v_rid text := get_user_restaurant_id(); v_count int;
begin
  if coalesce(v_rid, '') = '' or not is_restaurant_admin() or coalesce(btrim(p_code), '') = '' then
    return false;
  end if;
  perform set_config('holu.allow_activation', 'on', true);
  update restaurants set activated_at = now()
   where id = v_rid and upper(activation_code) = upper(btrim(p_code)) and activated_at is null;
  get diagnostics v_count = row_count;
  perform set_config('holu.allow_activation', 'off', true);
  return v_count > 0;
end;
$$;
revoke all on function public.activate_restaurant(text) from public, anon;
grant execute on function public.activate_restaurant(text) to authenticated;

-- ── 4) el día empieza a medianoche de Chile ─────────────────────────────────
create or replace function public.period_start(p_period text)
returns timestamptz language sql stable
as $$
  select date_trunc(case lower(coalesce(p_period, 'day')) when 'year' then 'year' when 'month' then 'month' else 'day' end,
                    now() at time zone 'America/Santiago') at time zone 'America/Santiago';
$$;
