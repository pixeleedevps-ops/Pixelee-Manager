-- Archivo final firmado que comercial carga después de enviarlo al cliente.
alter table public.contratos_generados
  add column if not exists archivo_firmado text;
