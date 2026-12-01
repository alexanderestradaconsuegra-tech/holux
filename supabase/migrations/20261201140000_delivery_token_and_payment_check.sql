-- Delivery, dos arreglos de la prueba de punta a punta.
--
-- 1) Guardar el token de MercadoPago del restaurante. El panel lo mandaba con un PATCH a `restaurants`,
--    pero `reject_billing_column_tampering` rechaza cambios de `mp_access_token` desde sesiones de
--    usuario: el dueño no podía configurar delivery. Ahora lo guarda una función que solo el
--    administrador de ESE restaurante puede llamar; el PATCH directo sigue bloqueado.
-- 2) Confirmación de pago más estricta. n8n creaba el pedido pagado con solo el id del pedido que decía
--    MercadoPago, sin comprobar que el pago fuera del mismo restaurante ni que cubriera el total.

-- ── 1) token ────────────────────────────────────────────────────────────────
create or replace function public.reject_billing_column_tampering()
returns trigger
language plpgsql
as $function$
declare
  v_delivery jsonb;
begin
  if auth.role() = 'authenticated' then
    if new.activated_at is distinct from old.activated_at
       or new.trial_ends_at is distinct from old.trial_ends_at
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

-- Guarda (o borra, si va vacío) el token del restaurante de la sesión. Solo administrador.
create or replace function public.save_restaurant_mp_token(p_token text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_rid  text := get_user_restaurant_id();
  v_role text := auth.jwt() -> 'app_metadata' ->> 'role';
begin
  if v_rid is null or v_rid = '' or v_role is distinct from 'admin' then
    raise exception 'No autorizado';
  end if;
  p_token := btrim(coalesce(p_token, ''));
  if p_token <> '' and (length(p_token) < 20 or length(p_token) > 400 or p_token ~ '\s') then
    raise exception 'El token de MercadoPago no parece válido. Cópialo completo, sin espacios.';
  end if;
  perform set_config('holu.allow_mp_token', 'on', true);
  update restaurants set mp_access_token = nullif(p_token, '') where id = v_rid;
  perform set_config('holu.allow_mp_token', 'off', true);
end;
$$;

-- Para que el panel muestre "token guardado" sin leer nunca el token.
create or replace function public.restaurant_has_mp_token()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select mp_access_token is not null and mp_access_token <> ''
                     from restaurants where id = get_user_restaurant_id()), false);
$$;

revoke all on function public.save_restaurant_mp_token(text) from public, anon;
revoke all on function public.restaurant_has_mp_token() from public, anon;
grant execute on function public.save_restaurant_mp_token(text) to authenticated;
grant execute on function public.restaurant_has_mp_token() to authenticated;

-- ── 2) confirmación de pago ────────────────────────────────────────────────
-- Solo n8n (service_role). Falla con excepción (no en silencio) para que el aviso de fallos lo informe.
create or replace function public.claim_delivery_payment_checked(
  p_request_id text, p_mp_payment_id text, p_amount numeric, p_restaurant_id text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r delivery_requests%rowtype;
begin
  select * into r from delivery_requests where id = p_request_id;
  if not found then
    -- Un pedido que ya no existe (p. ej. la demo se reinicia cada 30 min): nada que crear.
    return 'not_found';
  end if;
  if r.restaurant_id is distinct from p_restaurant_id then
    raise exception 'delivery_payment_mismatch: el pago % se verificó con el restaurante % pero el pedido % es de %',
      p_mp_payment_id, p_restaurant_id, p_request_id, r.restaurant_id;
  end if;
  if p_amount is null or round(p_amount) < r.total then
    raise exception 'delivery_payment_mismatch: el pago % es de % y el pedido % vale %',
      p_mp_payment_id, p_amount, p_request_id, r.total;
  end if;
  return claim_delivery_payment(p_request_id, p_mp_payment_id);
end;
$$;

revoke all on function public.claim_delivery_payment_checked(text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.claim_delivery_payment_checked(text, text, numeric, text) to service_role;
