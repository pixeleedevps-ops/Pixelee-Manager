-- Permite guardar contratos firmados generados desde las plantillas de desarrollo.
-- El producto, el plan y la plantilla concreta se conservan en datos_contrato.
alter table public.contratos_generados
  drop constraint if exists contratos_generados_servicio_check;

alter table public.contratos_generados
  add constraint contratos_generados_servicio_check
  check (servicio in ('Pauta de Redes', 'Desarrollo Web'));
