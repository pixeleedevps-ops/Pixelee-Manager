-- Preserve project/client validation for ordinary payments while permitting
-- explicitly unassigned historical income rows.
create or replace function public.validate_payment_relationship()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  cliente_del_proyecto uuid;
begin
  if new.tipo_pago = 'ingreso_anterior' then
    if new.cliente_id is not null or new.proyecto_id is not null then
      raise exception 'Un ingreso anterior debe quedar sin cliente ni proyecto.';
    end if;
    return new;
  end if;

  select cliente_id into cliente_del_proyecto
  from public.proyectos
  where id = new.proyecto_id;

  if cliente_del_proyecto is null or cliente_del_proyecto <> new.cliente_id then
    raise exception 'El cliente del pago debe coincidir con el cliente del proyecto.';
  end if;

  return new;
end;
$function$;
