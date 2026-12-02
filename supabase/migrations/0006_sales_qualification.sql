-- Datos de calificación que se recopilan en la fase Contacto y calificación.
alter table public.prospectos
  add column if not exists presupuesto_aproximado numeric(14,2) check (presupuesto_aproximado is null or presupuesto_aproximado >= 0),
  add column if not exists plazo_estimado text,
  add column if not exists persona_decisora text;
