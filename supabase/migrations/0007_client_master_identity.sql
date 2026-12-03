-- Cliente principal por NIT y múltiples oportunidades por cliente.
-- El runner del proyecto aplica migraciones numeradas en orden.

-- Mantén el NIT normalizado indexado para encontrar el cliente existente aunque
-- haya sido escrito con puntos, espacios o guiones.
create index if not exists idx_clientes_nit_normalizado
  on public.clientes ((regexp_replace(coalesce(numero_documento, ''), '[^0-9]', '', 'g')))
  where upper(btrim(coalesce(tipo_documento, ''))) = 'NIT'
    and nullif(regexp_replace(coalesce(numero_documento, ''), '[^0-9]', '', 'g'), '') is not null;

-- Instala unicidad cuando los datos actuales lo permiten. Si ya hay NIT
-- duplicados, la aplicación los detectará y evitará sumar otro registro; se
-- consolidan manualmente antes de que el índice único pueda instalarse.
do $$
begin
  if to_regclass('public.uq_clientes_nit_normalizado') is null then
    if exists (
      select 1
      from public.clientes
      where upper(btrim(coalesce(tipo_documento, ''))) = 'NIT'
        and nullif(regexp_replace(coalesce(numero_documento, ''), '[^0-9]', '', 'g'), '') is not null
      group by regexp_replace(coalesce(numero_documento, ''), '[^0-9]', '', 'g')
      having count(*) > 1
    ) then
      raise notice 'Índice único de NIT omitido: existen NIT duplicados previos que requieren consolidación.';
    else
      execute $index$
        create unique index uq_clientes_nit_normalizado
        on public.clientes ((regexp_replace(coalesce(numero_documento, ''), '[^0-9]', '', 'g')))
        where upper(btrim(coalesce(tipo_documento, ''))) = 'NIT'
          and nullif(regexp_replace(coalesce(numero_documento, ''), '[^0-9]', '', 'g'), '') is not null
      $index$;
    end if;
  end if;
end
$$;

create index if not exists idx_prospectos_cliente_convertido
  on public.prospectos (cliente_convertido_id)
  where cliente_convertido_id is not null;
