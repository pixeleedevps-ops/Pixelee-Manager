-- Flujo comercial y entregas por área. Cambios aditivos; conserva prospectos existentes.
alter table public.prospectos
  add column if not exists fase_comercial text not null default 'prospecto_recibido',
  add column if not exists area_destino text,
  add column if not exists areas_destino text[] not null default '{}',
  add column if not exists fecha_reunion_comercial timestamptz,
  add column if not exists resumen_reunion_comercial text,
  add column if not exists alcance_acordado text,
  add column if not exists cotizacion_aprobada_id uuid references public.cotizaciones(id) on delete set null,
  add column if not exists valor_contrato numeric(14,2) check (valor_contrato is null or valor_contrato >= 0),
  add column if not exists contrato_url text,
  add column if not exists contrato_enviado_at timestamptz,
  add column if not exists contrato_firmado_at timestamptz,
  add column if not exists anticipo_porcentaje numeric(5,2) not null default 50 check (anticipo_porcentaje > 0 and anticipo_porcentaje <= 100),
  add column if not exists anticipo_recibido numeric(14,2) not null default 0 check (anticipo_recibido >= 0),
  add column if not exists anticipo_confirmado_at timestamptz,
  add column if not exists comprobante_anticipo_url text,
  add column if not exists cerrado_at timestamptz,
  add column if not exists motivo_perdida text,
  add column if not exists entregado_at timestamptz;

alter table public.prospectos drop constraint if exists prospectos_fase_comercial_check;
alter table public.prospectos add constraint prospectos_fase_comercial_check
  check (fase_comercial in ('prospecto_recibido','contacto_calificacion','alcance_definido','propuesta_aprobada','contrato_firmado','anticipo_confirmado','ganado','perdido'));
alter table public.prospectos drop constraint if exists prospectos_area_destino_check;
alter table public.prospectos add constraint prospectos_area_destino_check
  check (area_destino is null or area_destino in ('Marketing','Desarrollo','Operaciones'));

update public.prospectos set fase_comercial = case estado
  when 'contactado' then 'contacto_calificacion'
  when 'calificado' then 'alcance_definido'
  when 'propuesta' then 'propuesta_aprobada'
  when 'ganado' then 'ganado'
  when 'perdido' then 'perdido'
  else 'prospecto_recibido' end,
  cerrado_at = case when estado in ('ganado','perdido') then fecha_actualizacion else cerrado_at end
where fase_comercial = 'prospecto_recibido';

-- Separa Comercial de Marketing y permite asignar permisos del equipo de Marketing.
alter table public.perfiles drop constraint if exists perfiles_role_check;
alter table public.perfiles add constraint perfiles_role_check
  check (role in ('gerencia','empleado','administrador','direccion','comercial','marketing','desarrollo','finanzas','soporte'));

create index if not exists idx_prospectos_fase_comercial on public.prospectos(fase_comercial);
create index if not exists idx_prospectos_cerrado_at on public.prospectos(cerrado_at);
create index if not exists idx_cotizaciones_fecha_estado on public.cotizaciones(fecha_emision, estado);

create table if not exists public.servicios_cliente (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  prospecto_id uuid references public.prospectos(id) on delete set null,
  servicio_catalogo_id uuid references public.catalogo_servicios(id) on delete set null,
  nombre_servicio text not null,
  area text not null check (area in ('Marketing','Desarrollo','Operaciones')),
  alcance text not null,
  proyecto_id uuid references public.proyectos(id) on delete set null,
  estado text not null default 'pendiente' check (estado in ('pendiente','en_proceso','en_revision','pausado','finalizado','cancelado')),
  responsable_id uuid references public.perfiles(id) on delete set null,
  fecha_inicio date,
  fecha_fin_estimada date,
  notas text,
  creado_por uuid references public.perfiles(id) on delete set null,
  fecha_creacion timestamptz not null default now(),
  fecha_actualizacion timestamptz not null default now(),
  check (fecha_fin_estimada is null or fecha_inicio is null or fecha_fin_estimada >= fecha_inicio)
);
create index if not exists idx_servicios_cliente_cliente on public.servicios_cliente(cliente_id);
create index if not exists idx_servicios_cliente_area_estado on public.servicios_cliente(area, estado);
create index if not exists idx_servicios_cliente_prospecto on public.servicios_cliente(prospecto_id);
create index if not exists idx_servicios_cliente_proyecto on public.servicios_cliente(proyecto_id);
alter table public.servicios_cliente enable row level security;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_servicios_cliente_updated_at') then
    create trigger trg_servicios_cliente_updated_at before update on public.servicios_cliente
      for each row execute function public.set_updated_at();
  end if;
end $$;
