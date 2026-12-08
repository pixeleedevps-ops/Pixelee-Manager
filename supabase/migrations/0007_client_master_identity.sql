-- Una ficha principal por tipo y número de identificación normalizado.
-- NIT/CC/TI/R.C./PPT se buscan sin separadores; los otros documentos
-- conservan letras y números, normalizados a mayúsculas.
create index if not exists idx_clientes_documento_normalizado
  on public.clientes (
    (upper(btrim(coalesce(tipo_documento, '')))),
    (regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g'))
  )
  where nullif(regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g'), '') is not null;

do $$
begin
  if to_regclass('public.uq_clientes_documento_normalizado') is null then
    if exists (
      select 1
      from public.clientes
      where nullif(regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g'), '') is not null
      group by upper(btrim(coalesce(tipo_documento, ''))),
        regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g')
      having count(*) > 1
    ) then
      raise notice 'Índice único de documentos omitido: hay fichas duplicadas que requieren revisión de Gerencia.';
    else
      execute $index$
        create unique index uq_clientes_documento_normalizado
        on public.clientes (
          (upper(btrim(coalesce(tipo_documento, '')))),
          (regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g'))
        )
        where nullif(regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g'), '') is not null
      $index$;
    end if;
  end if;
end
$$;

create index if not exists idx_prospectos_cliente_convertido
  on public.prospectos (cliente_convertido_id)
  where cliente_convertido_id is not null;
