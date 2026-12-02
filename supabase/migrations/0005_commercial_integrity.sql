-- Refuerza las reglas del flujo también en PostgreSQL, no solo en la interfaz/API.
alter table public.prospectos
  drop constraint if exists prospectos_areas_destino_check;
alter table public.prospectos
  add constraint prospectos_areas_destino_check
  check (areas_destino <@ array['Marketing', 'Desarrollo', 'Operaciones']::text[]);

alter table public.servicios_cliente
  drop constraint if exists servicios_cliente_area_proyecto_check;
alter table public.servicios_cliente
  add constraint servicios_cliente_area_proyecto_check
  check (
    (area <> 'Desarrollo' or proyecto_id is not null)
    and (area <> 'Marketing' or proyecto_id is null)
  );
