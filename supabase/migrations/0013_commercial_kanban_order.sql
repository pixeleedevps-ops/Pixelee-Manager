-- Posición persistente de oportunidades dentro de una fase comercial.
-- Conserva el orden visual previo por fecha de creación para las filas existentes.
alter table public.prospectos
  add column if not exists posicion_kanban integer not null default 0;

with ordered as (
  select id,
         row_number() over (partition by fase_comercial order by fecha_creacion asc nulls last, id) - 1 as position
    from public.prospectos
)
update public.prospectos p
   set posicion_kanban = ordered.position
  from ordered
 where p.id = ordered.id;

create index if not exists idx_prospectos_fase_posicion_kanban
  on public.prospectos (fase_comercial, posicion_kanban);
