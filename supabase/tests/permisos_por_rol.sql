-- Qué puede y qué NO puede hacer cada rol, llamando directo a la API. Se deshace solo: termina en "TEST OK"
-- (o en "FALLA ..." con el caso). Pegar en el editor SQL de Supabase.
do $$
declare n int; r record; ti int; oid text; sid uuid; txt text;
begin
  insert into restaurants(id,name,activation_code,trial_ends_at) values('t-a','T A','HOLU-ABCD',now()-interval '1 day'),('t-b','T B','HOLU-ZZZZ',null);
  insert into tables(restaurant_id,table_number,label,zone,qr_token,status,active) values('t-a',1,'M1','S','t-a-tok-1','Libre',true) returning id into ti;
  insert into menu_items(id,restaurant_id,name,category,price) values('t-a-1','t-a','Lomo','P',15000),('t-b-1','t-b','Otro','P',9000);
  insert into staff(restaurant_id,name,role,status) values('t-a','Cam','camarero','Activo') returning id into sid;
  insert into inventory(id,restaurant_id,name,stock,min_stock,unit,cost_price) values('t-a-i','t-a','Carne',10,1,'kg',8000);

  -- sin sesión
  perform set_config('request.jwt.claims','{"role":"anon"}',true); set local role anon;
  begin perform staff_login('t-a','1234'); raise exception 'FALLA a1'; exception when insufficient_privilege then null; end;
  begin perform dish_profit(30); raise exception 'FALLA a2'; exception when insufficient_privilege then null; end;
  begin perform 1 from dish_costs; raise exception 'FALLA a3: costos públicos'; exception when insufficient_privilege then null; end;
  reset role;
  if to_regprocedure('public.increment_cash_session(text,integer,integer,text)') is not null then raise exception 'FALLA a4'; end if;

  -- CAJA: abre en cero, cambia turno; no inventa montos
  perform set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"restaurant_id":"t-a","role":"caja"}}',true); set local role authenticated;
  begin insert into cash_sessions(id,restaurant_id,status,turn,opening_cash,cash_total) values('t-a-x','t-a','open','Noche',0,5); raise exception 'FALLA c1'; exception when others then if sqlerrm not like 'La caja se abre%' then raise; end if; end;
  insert into cash_sessions(id,restaurant_id,status,turn,opening_cash) values('t-a-c','t-a','open','Noche',10000);
  insert into cash_movements(restaurant_id,session_id,action,detail,amount) values('t-a','t-a-c','Abrió caja','x',10000);
  update cash_sessions set turn='Día' where id='t-a-c'; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA c2: no cambia turno'; end if;
  begin update cash_sessions set cash_total=0, opening_cash=0 where id='t-a-c'; raise exception 'FALLA c3'; exception when others then if sqlerrm not like 'Los montos%' then raise; end if; end;
  begin delete from cash_movements where session_id='t-a-c'; raise exception 'FALLA c4'; exception when insufficient_privilege then null; end;

  -- CAMARERO: lo suyo funciona
  perform set_config('request.jwt.claims',format('{"role":"authenticated","app_metadata":{"restaurant_id":"t-a","role":"camarero","staff_id":"%s"}}',sid),true);
  update tables set waiter_id=sid, tip_accepted=true, tip_amount=1500 where id=ti; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA w1: no toma la mesa'; end if;
  perform staff_create_order(ti,'[{"menu_item_id":"t-a-1","qty":2}]'::jsonb,'sin sal');
  select id into oid from orders where restaurant_id='t-a'; if oid is null then raise exception 'FALLA w2: no crea pedido'; end if;
  update orders set status='prep' where id=oid; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA w3: no avanza cocina'; end if;
  select bill_total into n from tables where id=ti; if n<>30000 then raise exception 'FALLA w4: cuenta %',n; end if;
  -- ...y los abusos no
  update menu_items set price=1 where id='t-a-1'; get diagnostics n=row_count; if n<>0 then raise exception 'FALLA w5: precio'; end if;
  update staff set role='admin' where id=sid; get diagnostics n=row_count; if n<>0 then raise exception 'FALLA w6: ascenso'; end if;
  update restaurants set name='X' where id='t-a'; get diagnostics n=row_count; if n<>0 then raise exception 'FALLA w7'; end if;
  begin update tables set bill_total=1 where id=ti; raise exception 'FALLA w8: cuenta a $1'; exception when others then if sqlerrm not like 'La cuenta de la mesa%' then raise; end if; end;
  begin update tables set qr_token='robado-1' where id=ti; raise exception 'FALLA w9'; exception when others then if sqlerrm not like 'Solo el administrador%' then raise; end if; end;
  begin update orders set paid_at=now() where id=oid; raise exception 'FALLA w10'; exception when others then if sqlerrm not like 'El total y el pago%' then raise; end if; end;
  begin update orders set status='cancelled' where id=oid; raise exception 'FALLA w11: anula sin motivo'; exception when others then if sqlerrm not like 'Para anular%' then raise; end if; end;
  begin delete from orders where id=oid; raise exception 'FALLA w12'; exception when insufficient_privilege then null; end;
  begin update order_items set unit_price=1; raise exception 'FALLA w13'; exception when insufficient_privilege then null; end;
  begin insert into menu_items(id,restaurant_id,name,category,price) values('t-a-9','t-a','x','P',1); raise exception 'FALLA w14'; exception when insufficient_privilege then null; end;
  begin perform dish_profit(30); raise exception 'FALLA w15'; exception when others then if sqlerrm<>'No autorizado' then raise; end if; end;
  begin perform save_dish_cost('t-a-1',100); raise exception 'FALLA w16'; exception when others then if sqlerrm<>'No autorizado' then raise; end if; end;
  if activate_restaurant('HOLU-ABCD') then raise exception 'FALLA w17'; end if;
  -- cobro normal
  select * into r from pay_table_part(ti,30000,1500,'Efectivo',null); if not r.settled then raise exception 'FALLA w18: no cobra'; end if;

  -- DUEÑO
  perform set_config('request.jwt.claims','{"role":"authenticated","app_metadata":{"restaurant_id":"t-a","role":"admin"}}',true);
  update menu_items set price=16000 where id='t-a-1'; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA d1'; end if;
  insert into menu_items(id,restaurant_id,name,category,price) values('t-a-2','t-a','Pastel','P',9000);
  insert into staff(restaurant_id,name,role,status) values('t-a','Nuevo','caja','Activo');
  update staff set shift='Noche' where id=sid; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA d2'; end if;
  insert into tables(restaurant_id,table_number,qr_token,zone) values('t-a',2,'t-a-tok-2','S'); -- igual que el panel: sin label
  if (select label from tables where qr_token='t-a-tok-2')<>'Mesa 2' then raise exception 'FALLA d2b'; end if;
  update tables set qr_token='t-a-tok-3', active=false where table_number=2 and restaurant_id='t-a'; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA d3'; end if;
  delete from tables where table_number=2 and restaurant_id='t-a'; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA d4'; end if;
  update restaurants set name='T A2' where id='t-a'; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA d5'; end if;
  begin update restaurants set activation_code='MIO-1' where id='t-a'; raise exception 'FALLA d6'; exception when others then if sqlerrm not like 'Estas columnas%' then raise; end if; end;
  -- ganancias: sin costo -> receta -> manual manda -> borrar vuelve a la receta
  select * into r from dish_profit(30) where menu_item_id='t-a-1'; if r.sold<>2 or r.revenue<>30000 or r.cost is not null then raise exception 'FALLA g1 %',r; end if;
  insert into recipe_items(restaurant_id,menu_item_id,inventory_id,qty_per_unit) values('t-a','t-a-1','t-a-i',0.5);
  select * into r from dish_profit(30) where menu_item_id='t-a-1'; if r.cost<>4000 or r.cost_source<>'receta' then raise exception 'FALLA g2 %',r; end if;
  perform save_dish_cost('t-a-1',5500);
  select * into r from dish_profit(30) where menu_item_id='t-a-1'; if r.cost<>5500 or r.cost_source<>'manual' then raise exception 'FALLA g3 %',r; end if;
  perform save_dish_cost('t-a-1',null);
  select * into r from dish_profit(30) where menu_item_id='t-a-1'; if r.cost<>4000 then raise exception 'FALLA g4'; end if;
  update inventory set cost_price=0 where id='t-a-i';
  select * into r from dish_profit(30) where menu_item_id='t-a-1'; if r.cost is not null then raise exception 'FALLA g5: receta sin precio'; end if;
  -- vender con el insumo casi en cero no traba el pedido
  update inventory set stock=0.1 where id='t-a-i';
  perform staff_create_order(ti,'[{"menu_item_id":"t-a-1","qty":3}]'::jsonb,null);
  if (select stock from inventory where id='t-a-i')<>0 then raise exception 'FALLA s1: stock'; end if;
  if cancel_order((select id from orders where restaurant_id='t-a' and paid_at is null limit 1),'prueba',null)<>'cancelled' then raise exception 'FALLA s2'; end if;
  begin perform save_dish_cost('t-b-1',100); raise exception 'FALLA g6: plato ajeno'; exception when others then if sqlerrm not like 'Ese plato%' then raise; end if; end;
  select count(*) into n from dish_profit(30) where menu_item_id='t-b-1'; if n<>0 then raise exception 'FALLA g7'; end if;
  -- código de activación
  if activate_restaurant('HOLU-ZZZZ') then raise exception 'FALLA k1'; end if;
  if not activate_restaurant(' holu-abcd ') then raise exception 'FALLA k2: el código no activa'; end if;
  if (select state from access_state())<>'active' then raise exception 'FALLA k3'; end if;
  begin update restaurants set activated_at=now()-interval '1 day' where id='t-a'; raise exception 'FALLA k4'; exception when others then if sqlerrm not like 'Estas columnas%' then raise; end if; end;
  delete from menu_items where id='t-a-2'; get diagnostics n=row_count; if n<>1 then raise exception 'FALLA d7'; end if;
  select close_cash_session(41500,null)::text into txt;
  reset role;

  if extract(hour from period_start('day') at time zone 'America/Santiago')<>0 or period_start('day')>now() or period_start('day')<now()-interval '26 hours' then raise exception 'FALLA h1'; end if;
  raise exception 'TEST OK: permisos, ganancias, activación y hora de Chile (se deshace todo). Cierre: %',txt;
end $$;
