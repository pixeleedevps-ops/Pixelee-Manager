-- Acceso privado a contratos y plantillas, condicionado al perfil activo de
-- PIXELEE MANAGER y a un cliente existente. Los buckets permanecen privados.

create schema if not exists pm_storage_private;
revoke all on schema pm_storage_private from public, anon;
grant usage on schema pm_storage_private to authenticated;

create or replace function pm_storage_private.can_access_contract_storage(
  p_folder text,
  p_operation text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select
      p.is_active
      and case p_operation
        when 'read_contract' then p.role in ('administrador', 'direccion', 'gerencia', 'comercial')
        when 'read_template' then p.role in ('administrador', 'direccion', 'gerencia', 'comercial')
        when 'write_contract' then p.role in ('administrador', 'direccion', 'gerencia', 'comercial')
        when 'write_template' then p.role in ('administrador', 'direccion', 'gerencia')
        when 'delete_contract' then p.role in ('administrador', 'direccion', 'gerencia')
        when 'delete_template' then p.role in ('administrador', 'direccion', 'gerencia')
        else false
      end
      and (p_operation in ('read_template', 'write_template', 'delete_template') or exists (
        select 1
        from public.clientes c
        where c.id::text = substring(
          p_folder from '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$'
        )
      ))
    from public.perfiles p
    where p.id = (select auth.uid())
  ), false);
$function$;

revoke all on function pm_storage_private.can_access_contract_storage(text, text) from public, anon;
grant execute on function pm_storage_private.can_access_contract_storage(text, text) to authenticated;

drop policy if exists "pm_contract_storage_read" on storage.objects;
create policy "pm_contract_storage_read"
on storage.objects for select to authenticated
using (
  bucket_id in ('client-contracts', 'contract-templates')
  and pm_storage_private.can_access_contract_storage(
    (storage.foldername(name))[1],
    case when bucket_id = 'client-contracts' then 'read_contract' else 'read_template' end
  )
);

drop policy if exists "pm_client_contracts_insert" on storage.objects;
create policy "pm_client_contracts_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'client-contracts'
  and pm_storage_private.can_access_contract_storage((storage.foldername(name))[1], 'write_contract')
);

drop policy if exists "pm_client_contracts_update" on storage.objects;
create policy "pm_client_contracts_update"
on storage.objects for update to authenticated
using (
  bucket_id = 'client-contracts'
  and pm_storage_private.can_access_contract_storage((storage.foldername(name))[1], 'write_contract')
)
with check (
  bucket_id = 'client-contracts'
  and pm_storage_private.can_access_contract_storage((storage.foldername(name))[1], 'write_contract')
);

drop policy if exists "pm_client_contracts_delete" on storage.objects;
create policy "pm_client_contracts_delete"
on storage.objects for delete to authenticated
using (
  bucket_id in ('client-contracts', 'contract-templates')
  and pm_storage_private.can_access_contract_storage(
    (storage.foldername(name))[1],
    case when bucket_id = 'client-contracts' then 'delete_contract' else 'delete_template' end
  )
);

drop policy if exists "pm_contract_templates_insert" on storage.objects;
create policy "pm_contract_templates_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'contract-templates'
  and pm_storage_private.can_access_contract_storage((storage.foldername(name))[1], 'write_template')
);

drop policy if exists "pm_contract_templates_update" on storage.objects;
create policy "pm_contract_templates_update"
on storage.objects for update to authenticated
using (
  bucket_id = 'contract-templates'
  and pm_storage_private.can_access_contract_storage((storage.foldername(name))[1], 'write_template')
)
with check (
  bucket_id = 'contract-templates'
  and pm_storage_private.can_access_contract_storage((storage.foldername(name))[1], 'write_template')
);
