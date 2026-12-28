-- El panel (Agregar mesas y QR) crea la mesa sin `label`, que es NOT NULL: agregar una mesa fallaba siempre.
create or replace function public.tables_default_label()
returns trigger language plpgsql set search_path to 'public'
as $$
begin
  if coalesce(btrim(new.label), '') = '' then new.label := 'Mesa ' || new.table_number; end if;
  return new;
end;
$$;
drop trigger if exists tables_default_label on public.tables;
create trigger tables_default_label before insert on public.tables
  for each row execute function tables_default_label();
