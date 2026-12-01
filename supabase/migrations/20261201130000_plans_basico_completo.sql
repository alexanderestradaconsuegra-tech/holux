-- Dos planes: Básico ($14.900) y Completo ($19.900, incluye delivery).
--
-- El plan vive en `subscriptions.plan` ('basico' | 'completo'); el precio lo decide n8n en el servidor.
-- Delivery se enciende y apaga SOLO con el plan: un trigger pone `settings.delivery.enabled`
-- cuando hay una suscripción Completo autorizada, y lo apaga cuando deja de estarlo. Para no pisar
-- activaciones manuales (clientes "A Medida"), solo se apaga lo que el propio plan encendió
-- (`settings.delivery.managed_by = 'plan'`).

-- 1) Cualquier valor antiguo ('pro', 'ia', ...) cuenta como Básico.
create or replace function public.normalize_subscription_plan()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.plan := case when new.plan = 'completo' then 'completo' else 'basico' end;
  return new;
end;
$$;

drop trigger if exists subscriptions_normalize_plan on public.subscriptions;
create trigger subscriptions_normalize_plan
  before insert or update of plan on public.subscriptions
  for each row execute function public.normalize_subscription_plan();

update public.subscriptions set plan = 'basico' where plan not in ('basico', 'completo');
alter table public.subscriptions alter column plan set default 'basico';

-- 2) Delivery sigue al plan.
create or replace function public.sync_delivery_with_plan()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cur jsonb;
begin
  select coalesce(settings->'delivery', '{}'::jsonb) into v_cur
    from restaurants where id = new.restaurant_id;
  if not found then
    return new;
  end if;

  if new.plan = 'completo' and new.status = 'authorized' then
    update restaurants
       set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{delivery}',
                                v_cur || jsonb_build_object('enabled', true, 'managed_by', 'plan'))
     where id = new.restaurant_id;
  elsif coalesce(v_cur->>'managed_by', '') = 'plan'
        and not exists (select 1 from subscriptions s
                         where s.restaurant_id = new.restaurant_id
                           and s.plan = 'completo' and s.status = 'authorized'
                           and s.id <> new.id) then
    update restaurants
       set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{delivery}',
                                v_cur || jsonb_build_object('enabled', false))
     where id = new.restaurant_id;
  end if;
  return new;
end;
$$;

drop trigger if exists subscriptions_sync_delivery on public.subscriptions;
create trigger subscriptions_sync_delivery
  after insert or update of plan, status on public.subscriptions
  for each row execute function public.sync_delivery_with_plan();

-- 3) Cambio de plan de una suscripción ya autorizada. Lo llama solo n8n (service_role), después de
-- haber cambiado el monto en MercadoPago.
create or replace function public.change_subscription_plan(p_restaurant_id text, p_plan text, p_amount integer)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_plan text := case when p_plan = 'completo' then 'completo' else 'basico' end;
begin
  update subscriptions
     set plan = v_plan, amount = p_amount
   where restaurant_id = p_restaurant_id and status = 'authorized';
  if not found then
    raise exception 'No hay una suscripción activa para cambiar';
  end if;
  return v_plan;
end;
$$;

revoke all on function public.change_subscription_plan(text, text, integer) from public, anon, authenticated;
grant execute on function public.change_subscription_plan(text, text, integer) to service_role;

-- 4) El panel necesita saber el plan: access_state ahora lo devuelve (null = activación manual o prueba).
drop function if exists public.access_state();
create function public.access_state()
returns table(state text, days_left integer, trial_ends_at timestamptz,
              subscription_status text, next_payment_date timestamptz, amount integer, plan text)
language sql
stable
set search_path to 'public'
as $function$
  with r as (
    select * from restaurants where id = get_user_restaurant_id()
  ),
  s as (
    select * from subscriptions
    where restaurant_id = get_user_restaurant_id()
    order by case status when 'authorized' then 0 when 'pending' then 1 else 2 end,
             created_at desc
    limit 1
  )
  select
    case
      when (select status from s) = 'authorized'                        then 'active'
      when (select activated_at from r) is not null                     then 'active'
      when coalesce((select trial_ends_at from r), '-infinity') > now() then 'trial'
      else 'expired'
    end,
    greatest(0, ceil(extract(epoch from (coalesce((select trial_ends_at from r), now()) - now())) / 86400)::integer),
    (select trial_ends_at from r),
    (select status from s),
    (select next_payment_date from s),
    (select amount from s),
    (select plan from s where status = 'authorized');
$function$;

revoke all on function public.access_state() from public, anon;
grant execute on function public.access_state() to authenticated;
