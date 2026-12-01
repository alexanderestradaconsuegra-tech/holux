-- Delivery pasó a ser del plan Completo (de pago): el dueño no puede encenderlo editando su propia
-- configuración. `restaurants` deja que el administrador actualice su fila (incluido `settings`), así que
-- con el panel (o la API) podía poner settings.delivery.enabled = true sin pagar.
--
-- Ahora, para quien entra con sesión de usuario, `delivery.enabled` y `delivery.managed_by` conservan
-- siempre su valor anterior; el resto de la configuración de delivery (envío, zonas...) se edita normal.
-- Solo los cambia el plan (trigger de subscriptions), n8n (service_role) o el administrador de HOLU a mano.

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
       or new.mp_access_token is distinct from old.mp_access_token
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
