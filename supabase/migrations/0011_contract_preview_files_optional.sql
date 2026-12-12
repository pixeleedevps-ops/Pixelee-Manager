-- Los documentos generados para revisión se entregan al navegador y no se guardan.
-- El único archivo persistido por este flujo es el contrato firmado.
alter table public.contratos_generados
  add column if not exists prospecto_id uuid references public.prospectos(id) on delete restrict,
  add column if not exists archivo_firmado text;

alter table public.contratos_generados
  alter column archivo_word drop not null,
  alter column archivo_pdf drop not null;

create index if not exists contratos_generados_prospecto_fecha_idx
  on public.contratos_generados (prospecto_id, fecha_creacion desc);
