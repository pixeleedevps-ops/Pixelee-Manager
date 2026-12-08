-- Registro seguro de contratos generados desde la plantilla de Pauta de Redes.
-- Los archivos DOCX/PDF viven en Storage; esta tabla guarda sus rutas privadas
-- y la instantánea de los datos usados para generarlos.
create table if not exists public.contratos_generados (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete restrict,
  servicio text not null check (servicio = 'Pauta de Redes'),
  datos_contrato jsonb not null check (jsonb_typeof(datos_contrato) = 'object'),
  archivo_word text not null,
  archivo_pdf text not null,
  creado_por uuid references public.perfiles(id) on delete set null,
  fecha_creacion timestamptz not null default now()
);

alter table public.contratos_generados
  add column if not exists prospecto_id uuid references public.prospectos(id) on delete restrict;

create index if not exists contratos_generados_cliente_fecha_idx
  on public.contratos_generados (cliente_id, fecha_creacion desc);

create index if not exists contratos_generados_prospecto_fecha_idx
  on public.contratos_generados (prospecto_id, fecha_creacion desc);

alter table public.contratos_generados enable row level security;
revoke all on table public.contratos_generados from public, anon, authenticated;

-- Actualiza el nombre del servicio antiguo sin tocar las cláusulas de contratos previos.
update public.catalogo_servicios
set nombre = 'Pauta de Redes',
    fecha_actualizacion = now()
where lower(btrim(nombre)) in (
  'marketing digital basic gestión de redes',
  'marketing digital basic gestion de redes',
  'marketing digital basic — gestión de redes'
);
