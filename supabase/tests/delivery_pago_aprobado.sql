-- Prueba de la mitad "pago aprobado -> pedido en cocina -> reparto" del delivery, y del guardado del token.
-- Se pega en el editor SQL de Supabase (o execute_sql). Crea restaurantes y pedidos de prueba, comprueba todo y
-- termina con una excepción "TEST OK" para que se DESHAGA TODO. Si algo falla, la excepción dice qué caso fue.
do $$
declare req text; req2 text; tok text; n int; r record; ord text;
begin
  insert into restaurants(id, name, settings) values ('t-d','T delivery','{"delivery":{"enabled":true,"fee":1500}}'::jsonb), ('t-o','T otro','{}'::jsonb);

  -- token: solo el administrador de ese restaurante, y nunca por PATCH directo
  perform set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"restaurant_id":"t-d","role":"admin"}}',true);
  set local role authenticated;
  if restaurant_has_mp_token() then raise exception 'FALLA t0'; end if;
  perform save_restaurant_mp_token('APP_USR-1234567890-abcdefghij-test-token');
  if not restaurant_has_mp_token() then raise exception 'FALLA t1: no guardó'; end if;
  begin perform save_restaurant_mp_token('corto'); raise exception 'FALLA t2';
  exception when others then if sqlerrm not like 'El token de MercadoPago no parece válido%' then raise exception 'FALLA t2: %', sqlerrm; end if; end;
  begin update restaurants set mp_access_token = 'robado-robado-robado-robado' where id='t-d'; raise exception 'FALLA t4: PATCH directo pasó';
  exception when others then if sqlerrm not like 'Estas columnas no se pueden modificar%' then raise exception 'FALLA t4: %', sqlerrm; end if; end;
  perform set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"restaurant_id":"t-d","role":"camarero"}}',true);
  begin perform save_restaurant_mp_token('APP_USR-1234567890-otro-token-largo-xx'); raise exception 'FALLA t5: camarero guardó';
  exception when others then if sqlerrm not like 'No autorizado%' then raise exception 'FALLA t5: %', sqlerrm; end if; end;
  reset role;

  -- pago aprobado
  insert into delivery_requests(restaurant_id, customer_name, phone, address, items, subtotal, delivery_fee, total, status)
  values ('t-d','Ana "Q"','+56 9 1111 2222','Av. Siempre Viva 123','[{"menu_item_id":"x1","dish_name":"Lomo","unit_price":3500,"qty":1}]'::jsonb, 3500, 1500, 5000, 'pending')
  returning id, track_token into req, tok;
  begin perform claim_delivery_payment_checked(req, 'MP-1', 5000, 't-o'); raise exception 'FALLA p1: aceptó otro restaurante';
  exception when others then if sqlerrm not like 'delivery_payment_mismatch%' then raise exception 'FALLA p1: %', sqlerrm; end if; end;
  begin perform claim_delivery_payment_checked(req, 'MP-1', 4999, 't-d'); raise exception 'FALLA p2: aceptó monto menor';
  exception when others then if sqlerrm not like 'delivery_payment_mismatch%' then raise exception 'FALLA p2: %', sqlerrm; end if; end;
  select count(*) into n from orders where restaurant_id='t-d'; if n <> 0 then raise exception 'FALLA p3: pedido con pago inválido'; end if;
  if claim_delivery_payment_checked('DLV-no-existe', 'MP-9', 5000, 't-d') <> 'not_found' then raise exception 'FALLA p4'; end if;
  ord := claim_delivery_payment_checked(req, 'MP-1', 5000, 't-d');
  select * into r from orders where id = ord;
  if r.channel <> 'delivery' or r.status <> 'received' or r.total <> 5000 or r.paid_at is null or r.table_id is not null then raise exception 'FALLA p6: %', r; end if;
  select count(*) into n from deliveries where order_id = ord and status='pending' and track_token = tok and delivery_fee = 1500; if n <> 1 then raise exception 'FALLA p8'; end if;
  if claim_delivery_payment_checked(req, 'MP-1', 5000, 't-d') <> ord then raise exception 'FALLA p10: reintento distinto'; end if;
  select count(*) into n from orders where restaurant_id='t-d'; if n <> 1 then raise exception 'FALLA p11: duplicó pedido'; end if;

  -- seguimiento del cliente (sin sesión) y reparto desde el panel
  set local role anon; select * into r from track_delivery(tok); reset role;
  if r.status <> 'pending' or r.kitchen_status <> 'received' or r.total <> 5000 then raise exception 'FALLA s1: %', r; end if;
  perform set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"restaurant_id":"t-o","role":"admin"}}',true);
  set local role authenticated;
  if set_delivery_status(ord, 'delivered') <> 'not_found' then raise exception 'FALLA r0: otro restaurante tocó el reparto'; end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"restaurant_id":"t-d","role":"admin"}}',true);
  set local role authenticated;
  if set_delivery_status(ord, 'en_route') <> 'en_route' then raise exception 'FALLA r1'; end if;
  if set_delivery_status(ord, 'delivered') <> 'delivered' then raise exception 'FALLA r2'; end if;
  reset role;
  select count(*) into n from orders where id=ord and status='served'; if n <> 1 then raise exception 'FALLA r3: cocina no cerró'; end if;

  -- permisos
  set local role authenticated;
  begin perform claim_delivery_payment_checked(req, 'MP-1', 5000, 't-d'); raise exception 'FALLA x1';
  exception when insufficient_privilege then null; end; reset role;
  set local role anon;
  begin perform claim_delivery_payment_checked(req, 'MP-1', 5000, 't-d'); raise exception 'FALLA x2';
  exception when insufficient_privilege then null; end; reset role;

  raise exception 'TEST OK: token y pago de delivery, todos los casos pasaron (se deshace todo)';
end $$;
