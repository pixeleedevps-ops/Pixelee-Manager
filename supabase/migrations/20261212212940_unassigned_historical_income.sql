-- Allow a single, clearly identified prior-work income without inventing a
-- client or project. Regular payments continue to require both references.
alter table public.pagos
  alter column cliente_id drop not null,
  alter column proyecto_id drop not null;

alter table public.pagos
  drop constraint if exists payments_payment_type_check;
alter table public.pagos
  add constraint payments_payment_type_check
  check (tipo_pago = any (array['anticipo','abono','pago_final','reembolso','otro','ingreso_anterior']::text[]));

alter table public.pagos
  drop constraint if exists payments_client_project_assignment_check;
alter table public.pagos
  add constraint payments_client_project_assignment_check
  check (
    (tipo_pago = 'ingreso_anterior' and cliente_id is null and proyecto_id is null)
    or (tipo_pago <> 'ingreso_anterior' and cliente_id is not null and proyecto_id is not null)
  );
