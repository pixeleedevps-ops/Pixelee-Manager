import { CATALOG, ENTITIES, publicSchema, ALL_PERMISSIONS } from '../services/catalog.js';
import * as crud from '../services/crud.js';
import { getAllOptions } from '../services/options.js';
import { query, TABLE_NAMES, COLUMN_NAMES } from '../db.js';
import { ensureClientStorageFolder } from '../services/clientStorage.js';
import { ROLE_LABELS, hasPermission, isGerenciaRole, canAccessCommercial } from '../middleware/auth.js';

function deny(res, perm) {
  return res.status(403).json({ error: `No tienes permisos para esta acción (${perm || 'lectura'}).` });
}

function entityOf(req) {
  const name = String(req.params.entity || '');
  return CATALOG[name] || null;
}

/** GET /api/schema — catálogo completo para construir la UI desde la BD real. */
export async function getSchema(req, res) {
  return res.json({
    entities: ENTITIES.map((entity) => publicSchema(entity, req.user.role)),
    permissions: req.perms,
    role: req.user.role,
    roleLabel: ROLE_LABELS[req.user.role] || req.user.role,
    allPermissions: ALL_PERMISSIONS,
  });
}

/** GET /api/options — opciones reales para los selects de FK. */
export async function getOptions(req, res) {
  const keys = String(req.query.keys || '').split(',').filter(Boolean);
  if (keys.some((key) => ['quote_id', 'accepted_quote_id'].includes(key)) && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (keys.includes('lead_id') && req.query.client_id && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (keys.includes('converted_client_id') && !hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  return res.json({ options: await getAllOptions(keys, { leadId: req.query.lead_id, clientId: req.query.client_id }) });
}

export async function findClientsByIdentification(req, res) {
  if (!canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  const items = await crud.findClientsByIdentification(req.query.document_type || '', req.query.document_number || '', req.query.q || '');
  return res.json({ items });
}

export async function getExpenseCategories(req, res) {
  if (!hasPermission(req.perms, 'accounting.view')) return deny(res, 'accounting.view');
  const term = String(req.query.q || '').trim().slice(0, 80);
  if (!term) return res.json({ items: [] });
  const items = await query(`select category from (
      select categoria as category from public.gastos
      union all select categoria as category from public.gastos_adicionales
      union all select tipo_costo as category from public.costos_proyecto
    ) categories
    where nullif(btrim(category),'') is not null and category ilike $1
    group by category order by min(lower(category)), category limit 12`, [`%${term}%`]);
  return res.json({ items: items.map((row) => row.category) });
}

export async function searchExpenseProjects(req, res) {
  if (!hasPermission(req.perms, 'accounting.view')) return deny(res, 'accounting.view');
  const term = String(req.query.q || '').trim().slice(0, 80);
  if (term.length < 2) return res.json({ items: [] });
  const projects = TABLE_NAMES.projects || 'proyectos';
  const clients = TABLE_NAMES.clients || 'clientes';
  const projectName = COLUMN_NAMES.projects?.project_name || 'nombre_proyecto';
  const projectClient = COLUMN_NAMES.projects?.client_id || 'cliente_id';
  const clientName = COLUMN_NAMES.clients?.company_name || 'nombre_empresa';
  const rows = await query(`select p.id, p.${projectName}::text as project_name,
      c.${clientName}::text as client_name
    from public.${projects} p
    left join public.${clients} c on c.id = p.${projectClient}
    where p.${projectName} ilike $1 or c.${clientName} ilike $1
    order by p.${projectName} asc limit 12`, [`%${term}%`]);
  return res.json({ items: rows.map((row) => ({
    id: row.id,
    label: row.client_name ? `${row.project_name} · ${row.client_name}` : row.project_name,
    projectName: row.project_name,
    clientName: row.client_name,
  })) });
}

export async function searchPayrollEmployees(req, res) {
  if (!hasPermission(req.perms, 'accounting.view')) return deny(res, 'accounting.view');
  const term = String(req.query.q || '').trim().slice(0, 80);
  if (term.length < 2) return res.json({ items: [] });
  const profiles = TABLE_NAMES.profiles || 'perfiles';
  const rows = await query(`select id, full_name, role
    from public.${profiles}
    where is_active = true
      and role in ('administrador','direccion','comercial','marketing','desarrollo','finanzas','soporte','gerencia','empleado')
      and (full_name ilike $1 or role ilike $1)
    order by full_name asc limit 12`, [`%${term}%`]);
  return res.json({ items: rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    role: ROLE_LABELS[row.role] || row.role,
  })) });
}

/** GET /api/resources/:entity/schema */
export async function getEntitySchema(req, res) {
  const schema = publicSchema(req.params.entity, req.user.role);
  if (!schema) return res.status(404).json({ error: 'Entidad no encontrada.' });
  const def = entityOf(req);
  if (def?.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (def?.view && !hasPermission(req.perms, def.view)) return deny(res, def.view);
  return res.json(schema);
}

/** GET /api/resources/:entity */
export async function list(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (def.view && !hasPermission(req.perms, def.view)) return deny(res, def.view);
  const filters = { ...req.query };
  const scopedDepartment = { marketing: 'Marketing', desarrollo: 'Desarrollo', soporte: 'Operaciones' }[req.user.role];
  if (req.params.entity === 'client_service_engagements' && scopedDepartment) filters.department = scopedDepartment;
  const data = await crud.list(req.params.entity, {
    q: req.query.q || '',
    page: req.query.page || 1,
    pageSize: req.query.pageSize || 25,
    filters,
    all: req.query.all === 'true',
  });
  return res.json(data);
}

/** GET /api/resources/:entity/:id/detail */
export async function detail(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (def.view && !hasPermission(req.perms, def.view)) return deny(res, def.view);
  const result = await crud.detail(req.params.entity, req.params.id, { includeRelations: req.query.includeRelated !== 'false' });
  if (!canAccessService(req.params.entity, result?.item, req.user.role)) return deny(res, 'services.view');
  if (result?.related?.client_service_engagements) {
    if (!hasPermission(req.perms, 'services.view')) delete result.related.client_service_engagements;
    else result.related.client_service_engagements = scopedServices(result.related.client_service_engagements, req.user.role);
  }
  if (result?.related?.leads && !hasPermission(req.perms, 'sales.view')) delete result.related.leads;
  return res.json(result);
}

function canAccessService(entity, row, role) {
  if (entity !== 'client_service_engagements' || !row) return true;
  const department = { marketing: 'Marketing', desarrollo: 'Desarrollo', soporte: 'Operaciones' }[role];
  return !department || row.department === department;
}

function scopedServices(rows, role) {
  const department = { marketing: 'Marketing', desarrollo: 'Desarrollo', soporte: 'Operaciones' }[role];
  return department ? rows.filter((row) => row.department === department) : rows;
}

export async function related(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (def.view && !hasPermission(req.perms, def.view)) return deny(res, def.view);
  if (req.params.entity === 'client_service_engagements') {
    const parent = await crud.get(req.params.entity, req.params.id);
    if (!canAccessService(req.params.entity, parent, req.user.role)) return deny(res, 'services.view');
  }
  if (req.params.relation === 'client_service_engagements' && !hasPermission(req.perms, 'services.view')) return deny(res, 'services.view');
  let items = await crud.related(req.params.entity, req.params.id, req.params.relation);
  if (req.params.relation === 'client_service_engagements') items = scopedServices(items, req.user.role);
  return res.json({ items });
}

/** GET /api/resources/:entity/:id */
export async function get(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.view');
  if (def.view && !hasPermission(req.perms, def.view)) return deny(res, def.view);
  const row = await crud.get(req.params.entity, req.params.id);
  if (!row) return res.status(404).json({ error: 'Registro no encontrado.' });
  if (!canAccessService(req.params.entity, row, req.user.role)) return deny(res, 'services.view');
  return res.json({ item: row });
}

/** POST /api/resources/:entity */
export async function create(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.manage');
  if (!def.manage || !hasPermission(req.perms, def.manage)) return deny(res, def.manage);
  const scopedDepartment = { marketing: 'Marketing', desarrollo: 'Desarrollo', soporte: 'Operaciones' }[req.user.role];
  if (req.params.entity === 'client_service_engagements' && scopedDepartment && req.body?.department !== scopedDepartment) return deny(res, 'services.manage');
  const row = await crud.create(req.params.entity, req.body, req.user);
  let storageFolder;
  const clientToProvision = req.params.entity === 'clients'
    ? row
    : req.params.entity === 'leads' && row?.client_link?.id
      ? { id: row.client_link.id, company_name: row.client_link.name }
      : null;
  if (clientToProvision) {
    try {
      storageFolder = { ...await ensureClientStorageFolder(clientToProvision, req.accessToken), ready: true };
    } catch (error) {
      console.error('[storage] client folder provisioning failed', {
        requestId: req.requestId,
        clientId: clientToProvision.id,
        code: error.code || 'STORAGE_ERROR',
      });
      storageFolder = { folder: null, ready: false };
    }
  }
  return res.status(201).json({ item: row, ...(storageFolder ? { storageFolder } : {}) });
}

/** PUT /api/resources/:entity/:id */
export async function update(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.manage');
  if (!def.manage || !hasPermission(req.perms, def.manage)) return deny(res, def.manage);
  const before = req.params.entity === 'client_service_engagements' ? await crud.get(req.params.entity, req.params.id) : null;
  if (before && !canAccessService(req.params.entity, before, req.user.role)) return deny(res, 'services.manage');
  const scopedDepartment = { marketing: 'Marketing', desarrollo: 'Desarrollo', soporte: 'Operaciones' }[req.user.role];
  if (req.params.entity === 'client_service_engagements' && scopedDepartment && req.body?.department && req.body.department !== scopedDepartment) return deny(res, 'services.manage');
  const row = await crud.update(req.params.entity, req.params.id, req.body, req.user);
  if (!canAccessService(req.params.entity, row, req.user.role)) return deny(res, 'services.manage');
  return res.json({ item: row });
}

/** DELETE /api/resources/:entity/:id */
export async function remove(req, res) {
  const def = entityOf(req);
  if (!def) return res.status(404).json({ error: 'Entidad no encontrada.' });
  if (def.module === 'Comercial' && !canAccessCommercial(req.user.role)) return deny(res, 'commercial.manage');
  if (req.params.entity === 'clients') {
    if (!def.deleteRoles?.includes(req.user.role)) return deny(res, 'clients.delete');
  } else if (!def.manage || !hasPermission(req.perms, def.manage)) return deny(res, def.manage);
  if (req.params.entity === 'client_service_engagements') {
    const row = await crud.get(req.params.entity, req.params.id);
    if (!canAccessService(req.params.entity, row, req.user.role)) return deny(res, 'services.manage');
  }
  return res.json(await crud.remove(req.params.entity, req.params.id, req.user));
}
