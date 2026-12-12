-- Project references are assigned to opportunities at intake and reused when
-- the signed contract is handed off to the delivery teams.
alter table public.prospectos
  add column if not exists codigo_proyecto text;

update public.prospectos
set codigo_proyecto = 'PRJ-' || upper(substr(replace(id::text, '-', ''), 1, 12))
where codigo_proyecto is null or btrim(codigo_proyecto) = '';

alter table public.prospectos
  alter column codigo_proyecto set not null;

create unique index if not exists prospectos_codigo_proyecto_key
  on public.prospectos (codigo_proyecto);

alter table public.proyectos
  add column if not exists prospecto_id uuid references public.prospectos(id) on delete set null;

create unique index if not exists projects_prospecto_id_key
  on public.proyectos (prospecto_id)
  where prospecto_id is not null;

-- All department services for one commercial handoff share a project record.
-- Development still requires a project; Marketing and Operations may link one.
alter table public.servicios_cliente
  drop constraint if exists servicios_cliente_area_proyecto_check;
alter table public.servicios_cliente
  add constraint servicios_cliente_area_proyecto_check
  check (area <> 'Desarrollo' or proyecto_id is not null);

-- Phase 5 is explicitly pending while the client reviews/signs the contract.
alter table public.prospectos
  drop constraint if exists leads_status_check;
alter table public.prospectos
  add constraint leads_status_check
  check (estado = any (array['nuevo','contactado','calificado','propuesta','abierta','ganado','perdido']));

update public.prospectos
set estado = 'abierta'
where fase_comercial = 'contrato_firmado' and estado = 'propuesta';

-- Legacy phase 6 was only reachable after a signed contract was uploaded. In
-- the updated flow that means the commercial result is already Ganada.
update public.prospectos p
set estado = 'ganado',
    cerrado_at = coalesce(p.cerrado_at, p.contrato_firmado_at, now())
where p.fase_comercial = 'anticipo_confirmado'
  and p.estado = 'propuesta'
  and exists (
    select 1 from public.contratos_generados c
    where c.prospecto_id = p.id and c.archivo_firmado is not null
  );
