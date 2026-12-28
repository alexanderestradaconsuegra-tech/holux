-- Carta con foto: tope de lecturas. Cada foto leída cuesta plata (API de IA), así que se cuenta por
-- restaurante y en total. Solo la usa n8n (service_role); el navegador no puede verla ni tocarla.
create table if not exists public.menu_photo_reads (
  id bigint generated always as identity primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists menu_photo_reads_rid_idx on public.menu_photo_reads (restaurant_id, created_at);
create index if not exists menu_photo_reads_created_idx on public.menu_photo_reads (created_at);
alter table public.menu_photo_reads enable row level security;
revoke all on public.menu_photo_reads from anon, authenticated;

-- Devuelve el id de la lectura reservada, o null si se llegó al tope (24 h: 30 por restaurante, 10 en el demo
-- que es público; 30 días: 120 por restaurante; 24 h entre todos: 600).
create or replace function public.claim_menu_photo_read(p_restaurant_id text)
returns bigint language plpgsql security definer
set search_path to 'public'
as $$
declare v_id bigint; v_dia integer := case when p_restaurant_id = 'demo' then 10 else 30 end;
begin
  perform pg_advisory_xact_lock(hashtext('menu_photo_reads'));
  if (select count(*) from menu_photo_reads where created_at > now() - interval '1 day') >= 600
     or (select count(*) from menu_photo_reads where restaurant_id = p_restaurant_id and created_at > now() - interval '1 day') >= v_dia
     or (select count(*) from menu_photo_reads where restaurant_id = p_restaurant_id and created_at > now() - interval '30 days') >= 120
  then return null; end if;
  insert into menu_photo_reads (restaurant_id) values (p_restaurant_id) returning id into v_id;
  return v_id;
end;
$$;

-- Si la lectura falló por culpa nuestra o del proveedor, no se le descuenta al restaurante.
create or replace function public.release_menu_photo_read(p_id bigint)
returns void language sql security definer
set search_path to 'public'
as $$ delete from menu_photo_reads where id = p_id $$;

revoke all on function public.claim_menu_photo_read(text) from public, anon, authenticated;
revoke all on function public.release_menu_photo_read(bigint) from public, anon, authenticated;
grant execute on function public.claim_menu_photo_read(text) to service_role;
grant execute on function public.release_menu_photo_read(bigint) to service_role;
