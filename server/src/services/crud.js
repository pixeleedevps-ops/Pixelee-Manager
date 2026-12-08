import { query, queryOne, withTransaction, mapDbError, TABLE_NAMES, COLUMN_NAMES } from '../db.js';
import { CATALOG } from './catalog.js';
import { randomUUID } from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isCommercialRole = (role) => ['direccion', 'gerencia', 'comercial'].includes(role);
const SALES_PHASES = ['prospecto_recibido', 'contacto_calificacion', 'alcance_definido', 'propuesta_aprobada', 'contrato_firmado', 'anticipo_confirmado', 'ganado', 'perdido'];
const SALES_STATUS_BY_PHASE = { prospecto_recibido: 'nuevo', contacto_calificacion: 'contactado', alcance_definido: 'calificado', propuesta_aprobada: 'propuesta', contrato_firmado: 'propuesta', anticipo_confirmado: 'propuesta' };
const normalizeDocument = (type, value) => {
  const raw = String(value ?? '').trim().toUpperCase();
  return raw.replace(/[^\p{L}\p{N}]/gu, '');
};
const CLIENT_DOCUMENT_TYPES = new Set(['NIT', 'CC', 'CE', 'PA', 'TI', 'RC', 'PPT', 'CRSI', 'DIE', 'SDE', 'CPA', 'OTRO']);
const LEAD_EDIT_FIELDS_BY_PHASE = [
  ['company_name', 'contact_name', 'email', 'phone', 'source', 'interest', 'assigned_to', 'notes'],
  ['approximate_budget', 'estimated_timeline', 'decision_maker', 'meeting_date', 'meeting_summary', 'notes'],
  ['notes'],
  ['destination_areas', 'agreed_scope', 'accepted_quote_id', 'notes'],
  ['contract_amount', 'contract_url', 'contract_sent_at', 'contract_signed_at', 'notes'],
  ['status', 'deposit_percentage', 'deposit_received', 'deposit_confirmed_at', 'deposit_receipt_url', 'notes'],
];

function bad(message, details) {
  const e = new Error(message);
  e.status = 400;
  if (details) e.details = details;
  return e;
}

async function syncLeadContact(client, lead, clientId) {
  let contact;
  if (lead.email) {
    const found = await client.query(`select id from public.contactos where cliente_id=$1
      and lower(btrim(coalesce(correo_electronico,'')))=lower(btrim($2))
      order by es_contacto_principal desc, fecha_creacion asc limit 1`, [clientId, lead.email]);
    contact = found.rows[0];
  }
  if (!contact && lead.contact_name) {
    const found = await client.query(`select id from public.contactos where cliente_id=$1
      and lower(btrim(coalesce(nombre_completo,'')))=lower(btrim($2))
      order by es_contacto_principal desc, fecha_creacion asc limit 1`, [clientId, lead.contact_name]);
    contact = found.rows[0];
  }
  if (contact) {
    await client.query(`update public.contactos set nombre_completo=$1, correo_electronico=$2, telefono=$3 where id=$4 and cliente_id=$5`,
      [lead.contact_name, lead.email || null, lead.phone || null, contact.id, clientId]);
  } else if (lead.contact_name) {
    const primary = await client.query('select id from public.contactos where cliente_id=$1 and es_contacto_principal=true limit 1', [clientId]);
    await client.query(`insert into public.contactos (cliente_id,nombre_completo,correo_electronico,telefono,es_contacto_principal)
      values ($1,$2,$3,$4,$5)`, [clientId, lead.contact_name, lead.email || null, lead.phone || null, !primary.rowCount]);
  }
}

function getDef(entity) {
  const def = CATALOG[entity];
  if (!def) {
    const e = new Error(`Entidad desconocida: ${entity}`);
    e.status = 404;
    throw e;
  }
  return def;
}

function dbColumn(entity, column) { return COLUMN_NAMES[entity]?.[column] || column; }
function dbTable(entity, def = getDef(entity)) { return TABLE_NAMES[entity] || def.table; }
function selectColumns(entity) {
  const def = getDef(entity);
  // La tabla técnica schema_migrations usa filename como clave y no tiene id.
  const columns = entity === 'schema_migrations'
    ? ['filename', 'applied_at']
    : [...new Set(['id', ...Object.keys(def.fields || {}), ...Object.keys(def.auto || {}), ...Object.keys(COLUMN_NAMES[entity] || {})])];
  return columns
    .map((column) => `${dbColumn(entity, column)}${dbColumn(entity, column) !== column ? ` as ${column}` : ''}`).join(', ');
}

function translateOrder(entity, order) {
  return order.split(',').map((piece) => {
    const match = piece.trim().match(/^(?:(\w+)\.)?(\w+)(.*)$/);
    if (!match) return piece;
    const [, prefix = '', column, suffix] = match;
    return `${prefix}${dbColumn(entity, column)}${suffix}`;
  }).join(', ');
}

/** Normaliza y valida el body contra la whitelist de campos reales. */
export function normalize(entity, body, { partial = false } = {}) {
  const def = getDef(entity);
  const out = {};
  const errors = [];
  const src = body && typeof body === 'object' ? body : {};

  for (const [field, [type, label]] of Object.entries(def.fields)) {
    const isRequired = type.includes('!');
    const has = Object.prototype.hasOwnProperty.call(src, field);
    if (!has) {
      if (!partial && isRequired) errors.push(`${label} es obligatorio`);
      continue;
    }
    let v = src[field];
    if (typeof v === 'string') v = v.trim();
    if (type.startsWith('a:') && Array.isArray(v) && v.length === 0) { out[field] = []; continue; }
    if (v === '' || v === undefined) v = null;

    if (v === null) {
      if (isRequired) errors.push(`${label} es obligatorio`);
      else out[field] = null;
      continue;
    }

    const base = type.replace('!', '');
    if (base.startsWith('a:')) {
      const allowed = base.slice(2).split(',');
      if (!Array.isArray(v) || v.some((item) => !allowed.includes(String(item)))) errors.push(`${label}: selecciona una o más áreas válidas.`);
      else out[field] = [...new Set(v.map(String))];
      continue;
    }
    if (base.startsWith('e:')) {
      const values = base.slice(2).split(',');
      if (!values.includes(String(v))) errors.push(`${label}: valor no permitido (${values.join(', ')})`);
      else out[field] = String(v);
      continue;
    }
    switch (base) {
      case 's':
        out[field] = String(v);
        break;
      case 'n':
      case 'i': {
        const num = Number(v);
        if (!Number.isFinite(num)) errors.push(`${label}: debe ser un número`);
        else out[field] = base === 'i' ? Math.trunc(num) : num;
        break;
      }
      case 'b':
        out[field] = v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
        break;
      case 'u':
        if (!UUID_RE.test(String(v))) errors.push(`${label}: identificador no válido`);
        else out[field] = String(v);
        break;
      case 'd':
        if (!DATE_RE.test(String(v))) errors.push(`${label}: usa el formato AAAA-MM-DD`);
        else out[field] = String(v);
        break;
      case 'dt': {
        const s = String(v);
        out[field] = DATE_RE.test(s) ? `${s}T00:00:00` : s;
        break;
      }
      default:
        out[field] = String(v);
    }
  }

  if (errors.length) throw bad('Revisa los datos del formulario.', errors);
  return out;
}

// Normalización de tildes en SQL puro (no instala extensiones ni modifica la BD).
// Misma longitud en ambas cadenas: 22 caracteres.
const ACC_FROM = 'áéíóúàèìòùäëïöüâêîôûñç';
const ACC_TO = 'aeiouaeiouaeiouaeiounc';
const normSql = (expr) => `translate(lower(${expr}), '${ACC_FROM}', '${ACC_TO}')`;

/** Construye WHERE parametrizado a partir de búsqueda + filtros reales. */
export function buildQuery(entity, opts = {}) {
  const def = getDef(entity);
  const dbCol = (column) => dbColumn(entity, column);
  const { q = '', page = 1, pageSize = 25, filters = {}, all = false } = opts;
  const whereParams = [];
  const where = [];

  if (q && def.search?.length) {
    const ors = def.search.map((col) => {
      whereParams.push(`%${q}%`);
      return `${normSql(dbCol(col))} like ${normSql(`$${whereParams.length}`)}`;
    });
    where.push(`(${ors.join(' or ')})`);
  }

  for (const [param, col] of Object.entries(def.filters || {})) {
    const raw = filters[param];
    if (raw === undefined || raw === null || raw === '') continue;
    let value = raw;
    if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    if (entity === 'clients' && param === 'service_area') {
      const hasAny = `exists (select 1 from public.prospectos l where l.cliente_convertido_id = clientes.id and (l.area_destino is not null or cardinality(l.areas_destino) > 0)) or exists (select 1 from public.servicios_cliente s where s.cliente_id = clientes.id)`;
      if (value === 'Sin asignar') where.push(`not (${hasAny})`);
      else {
        whereParams.push(value);
        const p = `$${whereParams.length}`;
        const leadHasArea = `exists (select 1 from public.prospectos l where l.cliente_convertido_id = clientes.id and (l.area_destino = ${p} or l.areas_destino @> array[${p}]::text[]))`;
        const serviceHasArea = `exists (select 1 from public.servicios_cliente s where s.cliente_id = clientes.id and s.area = ${p})`;
        where.push(`(${leadHasArea} or ${serviceHasArea})`);
      }
    } else if (entity === 'leads' && param === 'sales_phase' && value === 'anticipo_confirmado') {
      whereParams.push(value);
      where.push(`(${dbCol(col)} = $${whereParams.length} or (fase_comercial = 'ganado' and estado = 'ganado'))`);
    } else {
      whereParams.push(value);
      where.push(`${dbCol(col)} = $${whereParams.length}`);
    }
  }

  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const limit = all ? null : Math.min(Math.max(Number(pageSize) || 25, 1), 200);
  const offset = all ? null : (Math.max(Number(page) || 1, 1) - 1) * limit;

  const listParams = whereParams.slice();
  const dbOrder = translateOrder(entity, def.order);
  const dbWhere = whereSql;
  const listSql = `select ${selectColumns(entity)} from public.${dbTable(entity, def)} ${dbWhere} order by ${dbOrder}`
    + (limit
      ? ` limit $${listParams.push(limit)} offset $${listParams.push(offset)}`
      : '');
  const countSql = `select count(*)::int as total from public.${dbTable(entity, def)} ${dbWhere}`;

  return {
    listSql, countSql, params: listParams, countParams: whereParams,
    page: Number(page) || 1, pageSize: limit || 0,
  };
}

export async function list(entity, opts) {
  const { listSql, countSql, params, countParams, page, pageSize } = buildQuery(entity, opts);
  try {
    const [rows, count] = await Promise.all([query(listSql, params), query(countSql, countParams)]);
    return { items: rows, total: count[0]?.total ?? 0, page, pageSize };
  } catch (e) {
    throw mapDbError(e);
  }
}

export async function get(entity, id) {
  const def = getDef(entity);
  if (!UUID_RE.test(String(id))) throw bad('Identificador no válido.');
  try {
  return await queryOne(`select ${selectColumns(entity)} from public.${dbTable(entity, def)} where id = $1`, [id]);
  } catch (e) { throw mapDbError(e); }
}

export async function findClientsByIdentification(type, value) {
  const documentType = String(type ?? '').trim().toUpperCase();
  const documentNumber = normalizeDocument(documentType, value);
  if (!documentType || documentNumber.length < 4) return [];
  return query(`select c.id, c.nombre_empresa as company_name, c.tipo_cliente as client_type, c.tipo_documento as document_type,
      c.numero_documento as document_number, c.correo_electronico as email, c.telefono as phone,
      c.ciudad as city, c.direccion as address, p.nombre_completo as contact_name
    from public.clientes c
    left join lateral (select nombre_completo from public.contactos where cliente_id=c.id
      order by es_contacto_principal desc, fecha_creacion asc limit 1) p on true
    where upper(btrim(coalesce(c.tipo_documento,'')))=$1
      and regexp_replace(upper(coalesce(c.numero_documento,'')), '[^[:alnum:]]', '', 'g') like $2
    order by case when regexp_replace(upper(coalesce(c.numero_documento,'')), '[^[:alnum:]]', '', 'g')=$3 then 0 else 1 end,
      c.fecha_creacion desc limit 8`, [documentType, `${documentNumber}%`, documentNumber]);
}

function columnsForInsert(def, data, user) {
  const cols = Object.keys(data).filter((k) => data[k] !== null);
  const values = cols.map((c) => data[c]);
  // Columnas de auditoría (created_by, registered_by, uploaded_by, user_id):
  // vienen del catálogo, nunca del request, y se rellenan con el usuario autenticado.
  if (def.auto && user?.id) {
    for (const col of Object.keys(def.auto)) {
      if (!cols.includes(col)) {
        cols.push(col);
        values.push(user.id);
      }
    }
  }
  return { cols, values };
}

export async function create(entity, body, user) {
  const def = getDef(entity);
  if (def.module === 'Comercial' && !isCommercialRole(user?.role)) {
    const e = new Error('Solo Comercial y Gerencia pueden administrar registros comerciales.'); e.status = 403; throw e;
  }
  if (def.readonly || def.creatable === false) {
    const e = new Error(
      entity === 'projects'
        ? 'Los proyectos se generan desde Comercial al cerrar la oportunidad y confirmar el anticipo.'
        : entity === 'profiles'
          ? 'Los perfiles se crean desde Supabase Auth (pnpm db:seed). Desde aquí solo se pueden editar rol, estado y datos de contacto.'
        : def.creatable === false
          ? 'Esta entidad no permite crear registros desde esta sección.'
          : 'Esta entidad es de solo lectura (generada por la base de datos).'
    );
    e.status = 403;
    throw e;
  }
  const data = normalize(entity, body);
  const clientProfile = body?.clientProfile && typeof body.clientProfile === 'object' ? body.clientProfile : {};
  const clientDocumentType = String(clientProfile.document_type ?? '').trim().toUpperCase();
  const profileClientType = String(clientProfile.client_type ?? '').trim().toLowerCase();
  const clientDocumentNumber = String(clientProfile.document_number ?? '').trim();
  const clientCity = String(clientProfile.city ?? '').trim();
  const clientAddress = String(clientProfile.address ?? '').trim();
  if (entity === 'leads' && ((data.status && data.status !== 'nuevo') || (data.sales_phase && data.sales_phase !== 'prospecto_recibido'))) {
    throw bad('Una oportunidad nueva debe iniciar en la fase Prospecto recibido. Avánzala desde Comercial conforme completes cada requisito.');
  }
  if (entity === 'leads' && (!['empresa', 'persona'].includes(profileClientType) || !CLIENT_DOCUMENT_TYPES.has(clientDocumentType)
    || (profileClientType === 'empresa' && clientDocumentType !== 'NIT') || !normalizeDocument(clientDocumentType, clientDocumentNumber))) {
    throw bad('Registra un tipo de cliente, tipo de documento y número de identificación válidos. Las empresas deben usar NIT.');
  }
  if (entity === 'client_service_engagements') {
    if (data.department === 'Desarrollo' && !data.project_id) throw bad('Los servicios de Desarrollo deben vincularse a un proyecto.');
    if (data.department === 'Marketing' && data.project_id) throw bad('Los servicios de Marketing no requieren proyecto.');
  }
  if (entity === 'payments' && data.status === 'confirmado') await assertPaymentWithinProjectTotal(data.project_id, data.amount);
  const { cols, values } = columnsForInsert(def, data, user);
  if (!cols.length) throw bad('No hay datos para guardar.');
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  const dbCols = cols.map((c) => dbColumn(entity, c));
  const sql = `insert into public.${dbTable(entity, def)} (${dbCols.join(', ')}) values (${placeholders}) returning ${selectColumns(entity)}`;
  try {
    if (entity === 'leads') {
      return await withTransaction(async (client) => {
        const inserted = await client.query(sql, values);
        const lead = inserted.rows[0];
        const companyName = lead.company_name || lead.contact_name;
        const normalizedDocument = normalizeDocument(clientDocumentType, clientDocumentNumber);
        await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`cliente-doc:${clientDocumentType}:${normalizedDocument}`]);
        const matchingClients = await client.query(`select id, nombre_empresa, tipo_cliente, direccion, ciudad
          from public.clientes
          where upper(btrim(coalesce(tipo_documento, ''))) = $1
            and regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g') = $2
          order by fecha_creacion asc
          limit 2`, [clientDocumentType, normalizedDocument]);
        if (matchingClients.rows.length > 1) {
          throw bad('Ya hay más de una ficha con ese tipo y número de documento. Gerencia debe consolidarlas antes de crear la oportunidad.');
        }

        let clientId;
        let clientName;
        let clientType;
        let clientAction;
        if (matchingClients.rows.length === 1) {
          const matched = matchingClients.rows[0];
          clientId = matched.id;
          clientName = matched.nombre_empresa;
          clientType = matched.tipo_cliente;
          clientAction = 'linked';
          await client.query(`update public.clientes
            set direccion = coalesce(nullif(btrim(direccion), ''), $1),
                ciudad = coalesce(nullif(btrim(ciudad), ''), $2)
            where id = $3`, [clientAddress || null, clientCity || null, clientId]);
        } else {
          const createdClient = await client.query(`insert into public.clientes
            (codigo_cliente,nombre_empresa,tipo_cliente,tipo_documento,numero_documento,correo_electronico,telefono,direccion,ciudad,estado,observaciones,creado_por)
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'prospecto',$10,$11) returning id, nombre_empresa`,
          [`CLI-${randomUUID().slice(0, 8).toUpperCase()}`, companyName, profileClientType, clientDocumentType, clientDocumentNumber, lead.email || null, lead.phone || null,
            clientAddress || null, clientCity || null, `Creado desde Comercial. Oportunidad ${lead.id}.`, user?.id || null]);
          clientId = createdClient.rows[0].id;
          clientName = createdClient.rows[0].nombre_empresa;
          clientType = profileClientType;
          clientAction = 'created';
        }

        let contact = null;
        if (lead.email) {
          const result = await client.query(`select id from public.contactos
            where cliente_id=$1 and lower(btrim(coalesce(correo_electronico, ''))) = lower(btrim($2))
            order by es_contacto_principal desc, fecha_creacion asc limit 1`, [clientId, lead.email]);
          contact = result.rows[0] || null;
        }
        if (!contact && lead.contact_name) {
          const result = await client.query(`select id from public.contactos
            where cliente_id=$1 and lower(btrim(coalesce(nombre_completo, ''))) = lower(btrim($2))
              and coalesce(btrim(telefono), '') = coalesce(btrim($3), '')
            order by es_contacto_principal desc, fecha_creacion asc limit 1`, [clientId, lead.contact_name, lead.phone || null]);
          contact = result.rows[0] || null;
        }
        let contactId = contact?.id;
        if (contactId) {
          await client.query(`update public.contactos set nombre_completo=$1, correo_electronico=$2, telefono=$3 where id=$4`,
            [lead.contact_name, lead.email || null, lead.phone || null, contactId]);
        } else {
          const createdContact = await client.query(`insert into public.contactos
            (cliente_id,nombre_completo,correo_electronico,telefono,es_contacto_principal)
            values ($1,$2,$3,$4,$5) returning id`,
          [clientId, lead.contact_name, lead.email || null, lead.phone || null, clientAction === 'created']);
          contactId = createdContact.rows[0].id;
        }
        const linked = await client.query(`update public.prospectos
          set cliente_convertido_id=$1 where id=$2 returning ${selectColumns(entity)}`,
        [clientId, lead.id]);
        return { ...linked.rows[0], client_link: { action: clientAction, id: clientId, name: clientName, client_type: clientType } };
      });
    }
    return await queryOne(sql, values);
  } catch (e) { throw mapDbError(e); }
}

export async function update(entity, id, body, user) {
  const def = getDef(entity);
  if (def.module === 'Comercial' && !isCommercialRole(user?.role)) {
    const e = new Error('Solo Comercial y Gerencia pueden editar registros comerciales.'); e.status = 403; throw e;
  }
  if (def.readonly) {
    const e = new Error('Esta entidad es de solo lectura.');
    e.status = 403;
    throw e;
  }
  if (!UUID_RE.test(String(id))) throw bad('Identificador no válido.');
  if (entity === 'projects' && Object.hasOwn(body || {}, 'total_amount')) {
    const e = new Error('El valor del proyecto se define únicamente en Comercial y es de solo lectura en esta área.'); e.status = 403; throw e;
  }
  const data = normalize(entity, body, { partial: true });
  if (entity === 'quotes' && ['subtotal', 'tax_amount', 'total_amount'].some((field) => Object.hasOwn(data, field))) {
    const currentQuote = await get(entity, id);
    if (!currentQuote) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
    const changed = ['subtotal', 'tax_amount', 'total_amount'].some((field) => Object.hasOwn(data, field) && Number(data[field] || 0) !== Number(currentQuote[field] || 0));
    if (changed && !isCommercialRole(user?.role)) { const e = new Error('Solo Comercial y Gerencia pueden definir los valores de una cotización.'); e.status = 403; throw e; }
  }
  if (entity === 'quote_items' && Object.hasOwn(data, 'unit_price') && !isCommercialRole(user?.role)) {
    const currentItem = await get(entity, id);
    if (!currentItem) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
    if (Number(data.unit_price || 0) !== Number(currentItem.unit_price || 0)) { const e = new Error('Solo Comercial y Gerencia pueden definir los precios de cotización.'); e.status = 403; throw e; }
  }
  if (entity === 'leads') {
    const current = await get(entity, id);
    if (!current) {
      const e = new Error('Registro no encontrado.'); e.status = 404; throw e;
    }
    if (Object.hasOwn(data, 'contract_amount') && Number(data.contract_amount || 0) !== Number(current.contract_amount || 0) && !isCommercialRole(user?.role)) {
      const e = new Error('Solo Comercial y Gerencia pueden definir o cambiar el valor acordado del proyecto.'); e.status = 403; throw e;
    }
    if (['ganado', 'perdido'].includes(current.status) && data.status && data.status !== current.status) {
      throw bad('Una oportunidad cerrada no se puede reabrir ni cambiar de resultado desde el formulario.');
    }
    if (current.handed_off_at) {
      const protectedFields = ['destination_area', 'destination_areas', 'agreed_scope', 'accepted_quote_id', 'contract_amount', 'contract_url', 'contract_sent_at', 'contract_signed_at', 'deposit_percentage', 'deposit_received', 'deposit_confirmed_at', 'deposit_receipt_url'];
      const changed = protectedFields.some((field) => {
        if (!Object.hasOwn(data, field)) return false;
        const before = current[field]; const after = data[field];
        return Array.isArray(before) || Array.isArray(after)
          ? JSON.stringify(before || []) !== JSON.stringify(after || [])
          : String(before ?? '') !== String(after ?? '');
      });
      if (changed) throw bad('El alcance, el área, el contrato y el anticipo quedan bloqueados después de entregar el cliente al equipo.');
    }
    const merged = { ...current, ...data };
    const currentPhaseIndex = SALES_PHASES.indexOf(current.sales_phase || 'prospecto_recibido');
    const editablePhaseIndex = Math.max(0, Math.min(5, currentPhaseIndex < 0 ? 5 : currentPhaseIndex));
    const editableFields = new Set([
      ...LEAD_EDIT_FIELDS_BY_PHASE.slice(0, editablePhaseIndex + 1).flat(),
      'sales_phase',
    ]);
    const blockedField = Object.keys(data).find((field) => !editableFields.has(field));
    if (blockedField) {
      const fieldLabel = def.fields[blockedField]?.[1] || blockedField;
      throw bad(`No puedes editar «${fieldLabel}» hasta llegar a la fase correspondiente.`);
    }
    if (Object.hasOwn(data, 'status') && data.status !== current.status && !['ganado', 'perdido'].includes(data.status)) {
      throw bad('El estado comercial se actualiza desde la fase del pipeline.');
    }
    if (Array.isArray(data.destination_areas)) {
      data.destination_area = data.destination_areas[0] || null;
      merged.destination_area = data.destination_area;
    }
    const phaseIndex = SALES_PHASES.indexOf(current.sales_phase || 'prospecto_recibido');
    if (data.sales_phase && data.sales_phase !== current.sales_phase) {
      const nextIndex = SALES_PHASES.indexOf(data.sales_phase);
      if (data.sales_phase === 'ganado' || data.sales_phase === 'perdido') throw bad('Usa el Estado comercial para cerrar la oportunidad como Ganado o Perdido.');
      if (Math.abs(nextIndex - phaseIndex) !== 1 || nextIndex < 0 || nextIndex > SALES_PHASES.indexOf('anticipo_confirmado')) {
        throw bad('Puedes mover la oportunidad solo una fase a la vez.');
      }
      if (nextIndex < phaseIndex && (current.handed_off_at || ['ganado', 'perdido'].includes(current.status))) {
        throw bad('Una oportunidad cerrada o entregada al equipo no se puede devolver de fase.');
      }
      if (nextIndex > phaseIndex) {
        if (current.sales_phase === 'contacto_calificacion' && (!merged.meeting_date || !merged.meeting_summary || !merged.interest || Number(merged.approximate_budget) <= 0 || !merged.estimated_timeline || !merged.decision_maker)) {
          throw bad('Completa la necesidad, el presupuesto aproximado, el plazo, la persona que decide, la fecha y hora de reunión y su resumen antes de avanzar.');
        }
        if (current.sales_phase === 'alcance_definido') {
          const quote = await queryOne('select id from public.cotizaciones where prospecto_id=$1 and estado=\'aceptada\' limit 1', [id]);
          if (!quote) throw bad('Completa la cotización en Fase 3, envíala y espera su aceptación antes de avanzar a la Fase 4.');
        }
        if (current.sales_phase === 'propuesta_aprobada') {
          const areas = merged.destination_areas?.length ? merged.destination_areas : (merged.destination_area ? [merged.destination_area] : []);
          if (!areas.length || !merged.agreed_scope || !merged.accepted_quote_id) throw bad('Define el área, el alcance acordado y selecciona la cotización aceptada antes de avanzar.');
          const quote = await queryOne('select id from public.cotizaciones where id=$1 and prospecto_id=$2 and estado=\'aceptada\'', [merged.accepted_quote_id, id]);
          if (!quote) throw bad('Selecciona una cotización aceptada que pertenezca a esta oportunidad.');
        }
        if (current.sales_phase === 'contrato_firmado' && (!merged.contract_url || !merged.contract_sent_at || !merged.contract_signed_at || Number(merged.contract_amount) <= 0)) {
          throw bad('Registra el enlace del contrato, fecha de envío, firma y valor acordado para pasar a la fase de anticipo.');
        }
      }
      data.status = SALES_STATUS_BY_PHASE[data.sales_phase] || current.status;
    }
    if (data.status === 'ganado') {
      if (merged.sales_phase !== 'anticipo_confirmado' || !(merged.destination_areas?.length || merged.destination_area) || !merged.agreed_scope || !merged.contract_signed_at || !merged.deposit_confirmed_at) {
        throw bad('Para cerrar como Ganado, completa las seis fases, firma el contrato y confirma el anticipo.');
      }
      const requiredDeposit = Number(merged.contract_amount) * Number(merged.deposit_percentage || 50) / 100;
      if (!merged.deposit_receipt_url || Number(merged.deposit_received) < requiredDeposit) {
        throw bad(`Adjunta el comprobante y confirma el anticipo mínimo de ${requiredDeposit.toFixed(0)} antes de entregar al área.`);
      }
      data.sales_phase = 'anticipo_confirmado'; data.closed_at = new Date().toISOString();
    }
    if (data.status === 'perdido') {
      if (!merged.loss_reason) throw bad('Indica el motivo de pérdida antes de cerrar la oportunidad.');
      data.sales_phase = 'perdido'; data.closed_at = new Date().toISOString();
    }
  }
  if (entity === 'client_service_engagements') {
    const existing = await get(entity, id);
    if (!existing) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
    const department = data.department ?? existing.department;
    const projectId = Object.hasOwn(data, 'project_id') ? data.project_id : existing.project_id;
    if (department === 'Desarrollo' && !projectId) throw bad('Los servicios de Desarrollo deben vincularse a un proyecto.');
    if (department === 'Marketing' && projectId) throw bad('Los servicios de Marketing no requieren proyecto.');
  }
  if (entity === 'payments' && ('amount' in data || 'project_id' in data || 'status' in data)) {
    const existing = await get(entity, id);
    if (!existing) {
      const e = new Error('Registro no encontrado.');
      e.status = 404;
      throw e;
    }
    if ((data.status ?? existing.status) === 'confirmado') {
      await assertPaymentWithinProjectTotal(data.project_id || existing.project_id, data.amount ?? existing.amount, id);
    }
  }
  const cols = Object.keys(data);
  if (!cols.length) throw bad('No hay cambios para guardar.');
  const values = cols.map((c) => data[c]);
  const set = cols.map((c, i) => `${dbColumn(entity, c)} = $${i + 1}`).join(', ');
  const sql = `update public.${dbTable(entity, def)} set ${set} where id = $${cols.length + 1} returning ${selectColumns(entity)}`;
  try {
    if (entity === 'clients' && ('document_type' in data || 'document_number' in data)) {
      return await withTransaction(async (client) => {
        const current = await client.query('select id, tipo_documento, numero_documento from public.clientes where id=$1', [id]);
        if (!current.rows[0]) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
        const documentType = Object.hasOwn(data, 'document_type') ? data.document_type : current.rows[0].tipo_documento;
        const documentNumber = Object.hasOwn(data, 'document_number') ? data.document_number : current.rows[0].numero_documento;
        const normalizedDocument = normalizeDocument(documentType, documentNumber);
        if (documentType && normalizedDocument) {
          await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`cliente-doc:${String(documentType).trim().toUpperCase()}:${normalizedDocument}`]);
          const duplicate = await client.query(`select id from public.clientes
            where id<>$1 and upper(btrim(coalesce(tipo_documento, '')))=$2
              and regexp_replace(upper(coalesce(numero_documento, '')), '[^[:alnum:]]', '', 'g')=$3
            limit 1`, [id, String(documentType).trim().toUpperCase(), normalizedDocument]);
          if (duplicate.rowCount) throw bad('Ya existe otra ficha con ese tipo y número de documento. Usa la ficha principal existente o consolida el duplicado antes de cambiarlo.');
        }
        const updated = await client.query(sql, [...values, id]);
        return updated.rows[0];
      });
    }
    if (entity === 'leads' && data.status === 'ganado') {
      return await withTransaction(async (client) => {
        const updated = await client.query(`${sql}`, [...values, id]);
        let row = updated.rows[0];
        if (!row) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
        if (row.handed_off_at) return row;
        let clientId = row.converted_client_id;
        if (!clientId) {
          throw bad('Esta oportunidad no tiene cliente principal vinculado. Vincúlala por NIT antes de cerrarla como Ganada.');
        }
        await client.query(`update public.clientes set estado='activo' where id=$1`, [clientId]);
        await syncLeadContact(client, row, clientId);
        const areas = row.destination_areas?.length ? row.destination_areas : [row.destination_area].filter(Boolean);
        let projectId = null;
        if (areas.includes('Desarrollo')) {
          const createdProject = await client.query(`insert into public.proyectos
            (codigo_proyecto,cliente_id,nombre_proyecto,tipo_proyecto,descripcion,estado,prioridad,fecha_contrato,valor_total,moneda,creado_por)
            values ($1,$2,$3,'otro',$4,'pendiente','media',current_date,$5,'COP',$6) returning id`,
          [`PRY-${randomUUID().slice(0, 8).toUpperCase()}`, clientId, row.interest || 'Proyecto nuevo', row.agreed_scope, row.contract_amount, user?.id || null]);
          projectId = createdProject.rows[0].id;
        }
        for (const department of areas) {
          await client.query(`insert into public.servicios_cliente
            (cliente_id,prospecto_id,nombre_servicio,area,alcance,proyecto_id,estado,responsable_id,creado_por)
            values ($1,$2,$3,$4,$5,$6,'pendiente',$7,$8)`,
          [clientId, id, row.interest || 'Servicio contratado', department, row.agreed_scope, department === 'Desarrollo' ? projectId : null, row.assigned_to, user?.id || null]);
        }
        const final = await client.query(`update public.prospectos set cliente_convertido_id=$1, entregado_at=now()
          where id=$2 returning ${selectColumns(entity)}`, [clientId, id]);
        return final.rows[0];
      });
    }
    if (entity === 'leads') {
      return await withTransaction(async (client) => {
        const updated = await client.query(sql, [...values, id]);
        const row = updated.rows[0];
        if (!row) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
        if (row.converted_client_id) await syncLeadContact(client, row, row.converted_client_id);
        return row;
      });
    }
    const row = await queryOne(sql, [...values, id]);
    if (!row) {
      const e = new Error('Registro no encontrado.');
      e.status = 404;
      throw e;
    }
    return row;
  } catch (e) { throw mapDbError(e); }
}

async function assertPaymentWithinProjectTotal(projectId, amount, excludePaymentId = null) {
  const project = await queryOne(
    `select p.valor_total as project_total from public.proyectos p where p.id = $1`,
    [projectId]
  );
  if (!project) throw bad('Selecciona un proyecto válido para registrar el pago.');
  const total = Number(project.project_total) || 0;
  const prior = await queryOne(
    `select coalesce(sum(valor), 0) as paid from public.pagos
     where proyecto_id = $1 and estado = 'confirmado' and ($2::uuid is null or id <> $2)`,
    [projectId, excludePaymentId]
  );
  const paid = Number(prior?.paid) || 0;
  const next = Number(amount) || 0;
  if (next + paid > total + 0.005) {
    const e = new Error(`El pago excede el saldo disponible del proyecto. Total: ${total}; confirmado previamente: ${paid}; máximo permitido: ${Math.max(total - paid, 0)}.`);
    e.status = 400;
    throw e;
  }
}

export async function remove(entity, id, user) {
  const def = getDef(entity);
  if (def.module === 'Comercial' && !isCommercialRole(user?.role)) {
    const e = new Error('Solo Comercial y Gerencia pueden eliminar registros comerciales.'); e.status = 403; throw e;
  }
  const roleCanDeleteClient = entity === 'clients' && ['direccion', 'gerencia'].includes(user?.role);
  if (entity === 'clients' && !roleCanDeleteClient) {
    const e = new Error('Solo Gerencia puede eliminar clientes.');
    e.status = 403;
    throw e;
  }
  if (!roleCanDeleteClient && (def.readonly || def.deletable === false || !def.manage)) {
    const e = new Error('Esta entidad no se puede eliminar.');
    e.status = 403;
    throw e;
  }
  if (!UUID_RE.test(String(id))) throw bad('Identificador no válido.');
  try {
    const row = await queryOne(`delete from public.${dbTable(entity, def)} where id = $1 returning id`, [id]);
    if (!row) {
      const e = new Error('Registro no encontrado.');
      e.status = 404;
      throw e;
    }
    return { deleted: true, id: row.id };
  } catch (e) { throw mapDbError(e); }
}

/** Relaciones directas (FK hacia la entidad) para la vista de detalle. */
export const RELATIONS = {
  clients: [
    { key: 'leads', table: 'leads', fk: 'converted_client_id' },
    { key: 'contacts', table: 'contacts', fk: 'client_id' },
    { key: 'projects', table: 'projects', fk: 'client_id' },
    { key: 'quotes', table: 'quotes', fk: 'client_id' },
    { key: 'invoices', table: 'invoices', fk: 'client_id' },
    { key: 'payments', table: 'payments', fk: 'client_id' },
    { key: 'documents', table: 'documents', fk: 'client_id' },
    { key: 'domains', table: 'domains', fk: 'client_id' },
    { key: 'hosting_accounts', table: 'hosting_accounts', fk: 'client_id' },
    { key: 'websites', table: 'websites', fk: 'client_id' },
    { key: 'tickets', table: 'tickets', fk: 'client_id' },
    { key: 'follow_ups', table: 'follow_ups', fk: 'client_id' },
    { key: 'client_service_engagements', table: 'client_service_engagements', fk: 'client_id' },
    { key: 'maintenance_plans', table: 'maintenance_plans', fk: 'client_id' },
    { key: 'surveys', table: 'surveys', fk: 'client_id' },
    { key: 'bonuses', table: 'bonuses', fk: 'client_id' },
  ],
  projects: [
    { key: 'client_service_engagements', table: 'client_service_engagements', fk: 'project_id' },
    { key: 'contracts', table: 'contracts', fk: 'project_id' },
    { key: 'invoices', table: 'invoices', fk: 'project_id' },
    { key: 'payments', table: 'payments', fk: 'project_id' },
    { key: 'expenses', table: 'expenses', fk: 'project_id' },
    { key: 'extra_expenses', table: 'extra_expenses', fk: 'project_id' },
    { key: 'project_services', table: 'project_services', fk: 'project_id' },
    { key: 'project_costs', table: 'project_costs', fk: 'project_id' },
    { key: 'project_history', table: 'project_history', fk: 'project_id' },
    { key: 'tasks', table: 'tasks', fk: 'project_id' },
    { key: 'time_entries', table: 'time_entries', fk: 'project_id' },
    { key: 'deliveries', table: 'deliveries', fk: 'project_id' },
    { key: 'client_service_engagements', table: 'client_service_engagements', fk: 'project_id' },
    { key: 'documents', table: 'documents', fk: 'project_id' },
    { key: 'domains', table: 'domains', fk: 'project_id' },
    { key: 'websites', table: 'websites', fk: 'project_id' },
    { key: 'tickets', table: 'tickets', fk: 'project_id' },
    { key: 'incidents', table: 'incidents', fk: 'project_id' },
    { key: 'bonuses', table: 'bonuses', fk: 'project_id' },
  ],
  quotes: [{ key: 'items', table: 'quote_items', fk: 'quote_id' }],
  campaigns: [{ key: 'metrics', table: 'campaign_metrics', fk: 'campaign_id' }],
  profit_distributions: [{ key: 'items', table: 'profit_distribution_items', fk: 'distribution_id' }],
  leads: [{ key: 'follow_ups', table: 'follow_ups', fk: 'lead_id' }, { key: 'quotes', table: 'quotes', fk: 'lead_id' }, { key: 'client_service_engagements', table: 'client_service_engagements', fk: 'lead_id' }],
  domains: [{ key: 'renewals', table: 'renewals', fk: 'domain_id' }, { key: 'websites', table: 'websites', fk: 'domain_id' }],
  hosting_accounts: [{ key: 'renewals', table: 'renewals', fk: 'hosting_account_id' }, { key: 'websites', table: 'websites', fk: 'hosting_account_id' }],
  websites: [{ key: 'tickets', table: 'tickets', fk: 'website_id' }, { key: 'incidents', table: 'incidents', fk: 'website_id' }, { key: 'maintenance_plans', table: 'maintenance_plans', fk: 'website_id' }],
  tasks: [{ key: 'time_entries', table: 'time_entries', fk: 'task_id' }],
};

export async function detail(entity, id, { includeRelations = true } = {}) {
  const row = await get(entity, id);
  if (!row) {
    const e = new Error('Registro no encontrado.');
    e.status = 404;
    throw e;
  }
  const rels = RELATIONS[entity] || [];
  const related = {};
  if (!includeRelations) return { item: row, related, relations: rels.filter((r) => CATALOG[r.table]).map((r) => r.key) };
  await Promise.all(rels.map(async (r) => {
    try {
      const relatedDef = getDef(r.table);
      const columns = selectColumns(r.table);
      const fk = dbColumn(r.table, r.fk);
      const created = dbColumn(r.table, 'created_at');
      related[r.key] = await query(
        `select ${columns} from public.${dbTable(r.table, relatedDef)} where ${fk} = $1 order by ${created} desc limit 100`,
        [id]
      );
    } catch {
      related[r.key] = [];
    }
  }));
  return { item: row, related, relations: rels.filter((r) => CATALOG[r.table]).map((r) => r.key) };
}

export async function related(entity, id, key) {
  if (!UUID_RE.test(String(id))) throw bad('Identificador no válido.');
  const relation = (RELATIONS[entity] || []).find((item) => item.key === key);
  if (!relation) throw bad('Relación no válida.');
  const def = getDef(relation.table);
  const fk = dbColumn(relation.table, relation.fk);
  const created = dbColumn(relation.table, 'created_at');
  return query(`select ${selectColumns(relation.table)} from public.${dbTable(relation.table, def)} where ${fk} = $1 order by ${created} desc limit 100`, [id]);
}

export { withTransaction };
