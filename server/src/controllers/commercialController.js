import { query } from '../db.js';
import { hasPermission } from '../middleware/auth.js';
import { completeLeadHandoff } from '../services/crud.js';

export async function operatingProjects(req, res) {
  if (!hasPermission(req.perms, 'sales.view')) return res.status(403).json({ error: 'No tienes permisos para consultar proyectos comerciales.' });
  const items = await query(`
    select p.id as project_id, p.codigo_proyecto as project_code, p.nombre_proyecto as project_name,
      p.descripcion as scope, p.valor_total as contract_amount, p.fecha_contrato as contract_date,
      p.estado as status, c.id as client_id, c.nombre_empresa as client_name,
      l.id as opportunity_id, l.servicio_interes as service_name, l.areas_destino as areas,
      l.area_destino as primary_area, signed.id as signed_contract_id
    from public.proyectos p
    join public.prospectos l on l.id=p.prospecto_id
    join public.clientes c on c.id=p.cliente_id
    left join lateral (
      select id from public.contratos_generados
      where prospecto_id=l.id and archivo_firmado is not null
      order by fecha_creacion desc limit 1
    ) signed on true
    where p.estado in ('en_proceso','en_revision')
    order by p.fecha_contrato desc nulls last, p.fecha_creacion desc
  `);
  return res.json({ items: items.map((item) => ({ ...item, areas: item.areas?.length ? item.areas : [item.primary_area].filter(Boolean) })) });
}

export async function handoff(req, res) {
  if (!hasPermission(req.perms, 'sales.manage')) return res.status(403).json({ error: 'No tienes permisos para finalizar la entrega comercial.' });
  const result = await completeLeadHandoff(req.params.id, req.user);
  return res.json({ item: result });
}
