-- Leer fotos cuesta plata: solo para quien paga el plan Completo. Se usa `settings.delivery.enabled` porque es el
-- dato que enciende el plan (o nosotros a mano, en el pago anual y A Medida) y que el dueño no puede editar.
-- Devuelve -1 si el plan no lo incluye, null si llegó al tope (20 al día, 30 cada 30 días; 200 al día entre todos).
create or replace function public.claim_menu_photo_read(p_restaurant_id text)
returns bigint language plpgsql security definer
set search_path to 'public'
as $$
declare v_id bigint;
begin
  if p_restaurant_id = 'demo' or not exists (
    select 1 from restaurants where id = p_restaurant_id and settings->'delivery'->>'enabled' = 'true'
  ) then return -1; end if;

  perform pg_advisory_xact_lock(hashtext('menu_photo_reads'));
  if (select count(*) from menu_photo_reads where created_at > now() - interval '1 day') >= 200
     or (select count(*) from menu_photo_reads where restaurant_id = p_restaurant_id and created_at > now() - interval '1 day') >= 20
     or (select count(*) from menu_photo_reads where restaurant_id = p_restaurant_id and created_at > now() - interval '30 days') >= 30
  then return null; end if;
  insert into menu_photo_reads (restaurant_id) values (p_restaurant_id) returning id into v_id;
  return v_id;
end;
$$;
