import { query, queryOne, withTransaction, mapDbError, TABLE_NAMES, COLUMN_NAMES } from '../db.js';
import { CATALOG } from './catalog.js';
import { randomUUID } from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isCommercialRole = (role) => ['direccion', 'gerencia', 'comercial'].includes(role);
const SALES_PHASES = ['prospecto_recibido', 'contacto_calificacion', 'alcance_definido', 'propuesta_aprobada', 'contrato_firmado', 'anticipo_confirmado', 'ganado', 'perdido'];
const SALES_STATUS_BY_PHASE = { prospecto_recibido: 'nuevo', contacto_calificacion: 'contactado', alcance_definido: 'calificado', propuesta_aprobada: 'propuesta', contrato_firmado: 'abierta', anticipo_confirmado: 'ganado' };
const CONTRACT_SERVICES_WITH_TEMPLATES = new Set(['Pauta de Redes', 'Desarrollo Web']);
const normalizeDocument = (type, value) => {
  const raw = String(value ?? '').trim().toUpperCase();
  return raw.replace(/[^\p{L}\p{N}]/gu, '');
};
const CLIENT_DOCUMENT_TYPES = new Set(['NIT', 'CC', 'CE', 'PA', 'TI', 'RC', 'PPT', 'CRSI', 'DIE', 'SDE', 'CPA', 'OTRO']);
const LEAD_EDIT_FIELDS_BY_PHASE = [
  ['company_name', 'contact_name', 'email', 'phone', 'source', 'interest', 'assigned_to', 'converted_client_id', 'status', 'loss_reason', 'notes'],
  ['approximate_budget', 'estimated_timeline', 'decision_maker', 'meeting_date', 'meeting_summary', 'status', 'loss_reason', 'notes'],
  ['status', 'loss_reason', 'notes'],
  ['status', 'loss_reason', 'notes'],
  ['status', 'loss_reason', 'contract_amount', 'contract_url', 'contract_sent_at', 'contract_signed_at', 'notes'],
  ['status', 'loss_reason', 'destination_areas', 'agreed_scope', 'deposit_percentage', 'deposit_received', 'deposit_confirmed_at', 'deposit_receipt_url', 'notes'],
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

const NEXT_ACTION_BY_PHASE = {
  prospecto_recibido: 'Realizar primer contacto con el prospecto',
  contacto_calificacion: 'Preparar y realizar la reunión de calificación',
  alcance_definido: 'Preparar y enviar la cotización',
  propuesta_aprobada: 'Continuar al flujo de contrato de esta oportunidad',
  contrato_firmado: 'Dar seguimiento a la firma y confirmación del cliente',
  anticipo_confirmado: 'Coordinar el anticipo y la entrega a las áreas',
};

async function createNextFollowUp(client, lead, phase = lead.sales_phase) {
  if (!lead.id) return;
  const description = NEXT_ACTION_BY_PHASE[phase] || 'Revisar el siguiente paso de esta oportunidad';
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await client.query(`insert into public.seguimientos
      (prospecto_id, cliente_id, asignado_a, fecha_seguimiento, descripcion, estado)
    values ($1,$2,$3,$4,$5,'pendiente')`,
  [lead.id, lead.converted_client_id || null, lead.assigned_to || null, date, description]);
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

async function advanceAcceptedQuote(client, quoteId, leadId, clientId) {
  if (!leadId) return;
  const leadResult = await client.query(`select id, cliente_convertido_id, fase_comercial
    from public.prospectos where id=$1 for update`, [leadId]);
  const lead = leadResult.rows[0];
  if (!lead) throw bad('La oportunidad de esta cotización ya no existe.');
  if (!lead.cliente_convertido_id || lead.cliente_convertido_id !== clientId) throw bad('La cotización aceptada debe pertenecer al cliente principal vinculado a la oportunidad.');
  const duplicate = await client.query(`select id from public.cotizaciones
    where prospecto_id=$1 and estado='aceptada' and id<>$2 limit 1`, [leadId, quoteId]);
  if (duplicate.rowCount) throw bad('Esta oportunidad ya tiene otra cotización aceptada. Conserva solo una versión aceptada antes de avanzar.');
  if (['alcance_definido', 'propuesta_aprobada'].includes(lead.fase_comercial)) {
    const moved = await client.query(`update public.prospectos
      set fase_comercial='contrato_firmado', estado='abierta', cotizacion_aprobada_id=$1
      where id=$2 returning id, cliente_convertido_id as converted_client_id, asignado_a as assigned_to, fase_comercial as sales_phase`, [quoteId, leadId]);
    await client.query(`update public.seguimientos set estado='completado', resultado='Cotización aceptada; avanzó a Contrato'
      where prospecto_id=$1 and estado='pendiente'`, [leadId]);
    await createNextFollowUp(client, moved.rows[0], 'contrato_firmado');
  }
}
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
  if (entity === 'leads' && out.kanban_position != null && out.kanban_position < 0) {
    throw bad('La posición del Kanban no puede ser negativa.');
  }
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
    if (entity === 'leads' && param === 'handed_off_at' && value === '__null__') {
      where.push(`${dbCol(col)} is null`);
    } else if (entity === 'clients' && param === 'service_area') {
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

export async function findClientsByIdentification(type, value, search = '') {
  const documentType = String(type ?? '').trim().toUpperCase();
  const documentNumber = normalizeDocument(documentType, value);
  const term = String(search ?? '').trim().slice(0, 80);
  const normalizedTerm = normalizeDocument('', term);
  const hasDocumentSearch = Boolean(documentType && documentNumber.length >= 4);
  if (!hasDocumentSearch && term.length < 2) return [];
  return query(`select c.id, c.nombre_empresa as company_name, c.tipo_cliente as client_type, c.tipo_documento as document_type,
      c.numero_documento as document_number, c.correo_electronico as email, c.telefono as phone,
      c.ciudad as city, c.direccion as address, p.nombre_completo as contact_name,
      p.correo_electronico as contact_email, p.telefono as contact_phone
    from public.clientes c
    left join lateral (select nombre_completo, correo_electronico, telefono from public.contactos where cliente_id=c.id
      order by (lower(coalesce(nombre_completo,'')) like lower($5) or lower(coalesce(correo_electronico,'')) like lower($5)
        or regexp_replace(coalesce(telefono,''), '[^[:alnum:]]', '', 'g') like $6) desc,
        es_contacto_principal desc, fecha_creacion asc limit 1) p on true
    where ($1 <> '' and upper(btrim(coalesce(c.tipo_documento,'')))=$1
      and regexp_replace(upper(coalesce(c.numero_documento,'')), '[^[:alnum:]]', '', 'g') like $2)
      or ($3 <> '' and (lower(coalesce(c.nombre_empresa,'')) like lower($4)
        or lower(coalesce(c.correo_electronico,'')) like lower($4)
        or regexp_replace(upper(coalesce(c.numero_documento,'')), '[^[:alnum:]]', '', 'g') like $6
        or regexp_replace(coalesce(c.telefono,''), '[^[:alnum:]]', '', 'g') like $6
        or exists (select 1 from public.contactos x where x.cliente_id=c.id and (
          lower(coalesce(x.nombre_completo,'')) like lower($4) or lower(coalesce(x.correo_electronico,'')) like lower($4)
          or regexp_replace(coalesce(x.telefono,''), '[^[:alnum:]]', '', 'g') like $6))))
    order by case when $1 <> '' and regexp_replace(upper(coalesce(c.numero_documento,'')), '[^[:alnum:]]', '', 'g')=$7 then 0
      when lower(coalesce(c.nombre_empresa,''))=lower($3) then 1 else 2 end, c.fecha_creacion desc limit 8`,
    [hasDocumentSearch ? documentType : '', `${documentNumber}%`, term, `%${term}%`, `%${term}%`, `${normalizedTerm}%`, documentNumber]);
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

async function syncProjectInvoiceStatuses(client, projectId) {
  if (!projectId) return;
  await client.query(`update public.facturas f
    set estado = case
      when coalesce((select sum(case when p.estado='reembolsado' or p.tipo_pago='reembolso' then -p.valor
        when p.estado='confirmado' then p.valor else 0 end)
        from public.pagos p where p.proyecto_id=f.proyecto_id),0) >= f.valor_total then 'pagada'
      when f.estado='pagada' then 'pendiente'
      else f.estado end
    where f.proyecto_id=$1 and f.estado <> 'anulada'`, [projectId]);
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
  if (entity === 'leads') {
    data.project_code = `PRJ-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
    data.assigned_to ||= user?.id || null;
  }
  if (entity === 'quotes' && data.lead_id) {
    const lead = await get('leads', data.lead_id);
    if (!lead) { const e = new Error('La oportunidad seleccionada ya no existe.'); e.status = 404; throw e; }
    if (!lead.converted_client_id) throw bad('La oportunidad no tiene un cliente principal vinculado. Vincula una ficha existente antes de crear la cotización.');
    if (!lead.project_code) throw bad('La oportunidad no tiene un ID de proyecto asignado.');
    if (data.client_id && data.client_id !== lead.converted_client_id) throw bad('El prospecto seleccionado no pertenece al cliente elegido. Selecciona un prospecto de ese cliente.');
    // El cliente se deriva de la oportunidad. El número se asigna como versión
    // dentro de la transacción y bajo bloqueo de la oportunidad.
    data.client_id = lead.converted_client_id;
    if (!lead.project_code) throw bad('La oportunidad no tiene un ID de proyecto asignado.');
    return await withTransaction(async (client) => {
      const lockedLead = await client.query(`select id, codigo_proyecto from public.prospectos where id=$1 for update`, [data.lead_id]);
      const currentLead = lockedLead.rows[0];
      if (!currentLead) { const e = new Error('La oportunidad seleccionada ya no existe.'); e.status = 404; throw e; }
      const versions = await client.query('select count(*)::int as total from public.cotizaciones where prospecto_id=$1', [data.lead_id]);
      data.quote_number = `${currentLead.codigo_proyecto}-v${Number(versions.rows[0]?.total || 0) + 1}`;
      const { cols, values } = columnsForInsert(def, data, user);
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
      const dbCols = cols.map((column) => dbColumn(entity, column));
      const sql = `insert into public.${dbTable(entity, def)} (${dbCols.join(', ')}) values (${placeholders}) returning ${selectColumns(entity)}`;
      const inserted = await client.query(sql, values);
      const quote = inserted.rows[0];
      if (quote.status === 'aceptada') await advanceAcceptedQuote(client, quote.id, quote.lead_id, quote.client_id);
      return quote;
    });
  }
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
  if (entity === 'payments') {
    if (data.payment_type === 'ingreso_anterior') {
      if (data.client_id || data.project_id) throw bad('Un ingreso anterior debe quedar sin cliente ni proyecto.');
      if (data.status !== 'confirmado') throw bad('Un ingreso anterior debe registrarse como confirmado.');
    } else {
      if (!data.client_id || !data.project_id) throw bad('Los recaudos normales requieren cliente y proyecto. Para ingresos de trabajos previos, selecciona “Ingreso anterior”.');
      if (data.status === 'confirmado') await assertPaymentWithinProjectTotal(data.project_id, data.amount);
    }
  }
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
        await createNextFollowUp(client, linked.rows[0], 'prospecto_recibido');
        return { ...linked.rows[0], client_link: { action: clientAction, id: clientId, name: clientName, client_type: clientType } };
      });
    }
    if (entity === 'payments') {
      return await withTransaction(async (client) => {
        const inserted = await client.query(sql, values);
        const payment = inserted.rows[0];
        if (payment.status === 'confirmado') await syncProjectInvoiceStatuses(client, payment.project_id);
        return payment;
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
  if (!UUID_RE.test(String(id))) {
    // Older/custom commercial clients may submit the human-facing project
    // code (for example PRJ-...) in the resource URL. Resolve it to the
    // internal UUID only when it matches exactly one opportunity.
    if (entity === 'leads' && String(id ?? '').trim()) {
      const projectCodeColumn = dbColumn(entity, 'project_code');
      const matches = await query(
        `select id from public.${dbTable(entity, def)} where ${projectCodeColumn}::text = $1 limit 2`,
        [String(id).trim()]
      );
      if (matches.length === 1) id = matches[0].id;
      else if (matches.length > 1) throw bad('El ID de proyecto coincide con más de una oportunidad. Contacta a administración para corregir los IDs duplicados.');
      else throw bad('No se encontró la oportunidad. Actualiza el tablero e inténtalo de nuevo; el ID de proyecto no coincide con una ficha existente.');
    } else {
      throw bad('El identificador de la oportunidad no es válido. Actualiza el tablero e inténtalo de nuevo.');
    }
  }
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
  let current = null;
  let reopeningLostLead = false;
  if (entity === 'leads') {
    current = await get(entity, id);
    if (!current) {
      const e = new Error('Registro no encontrado.'); e.status = 404; throw e;
    }
    if (Object.hasOwn(data, 'contract_amount') && Number(data.contract_amount || 0) !== Number(current.contract_amount || 0) && !isCommercialRole(user?.role)) {
      const e = new Error('Solo Comercial y Gerencia pueden definir o cambiar el valor acordado del proyecto.'); e.status = 403; throw e;
    }
    reopeningLostLead = current.status === 'perdido'
      && data.status === (SALES_STATUS_BY_PHASE[current.sales_phase] || 'nuevo')
      && !current.handed_off_at;
    if (current.status === 'ganado' && data.status && data.status !== current.status && data.status !== 'perdido') {
      throw bad('Una oportunidad Ganada solo puede cerrarse como Perdida antes de entregarse al área.');
    }
    if (current.status === 'perdido' && data.status && data.status !== current.status && !reopeningLostLead) {
      throw bad('Para reabrir una oportunidad Perdida, restaura el estado correspondiente a su fase actual.');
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
      'sales_phase', 'kanban_position',
    ]);
    const blockedField = Object.keys(data).find((field) => !editableFields.has(field));
    if (blockedField) {
      const fieldLabel = def.fields[blockedField]?.[1] || blockedField;
      throw bad(`No puedes editar «${fieldLabel}» hasta llegar a la fase correspondiente.`);
    }
    if (Object.hasOwn(data, 'status') && data.status !== current.status && data.status !== 'perdido'
      && current.sales_phase !== 'contrato_firmado' && !reopeningLostLead) {
      throw bad('En esta fase solo puedes marcar la oportunidad como Perdida o conservar su estado actual.');
    }
    if (reopeningLostLead) {
      data.closed_at = null;
      data.loss_reason = null;
      merged.closed_at = null;
      merged.loss_reason = null;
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
      const returnToContract = current.sales_phase === 'anticipo_confirmado'
        && data.sales_phase === 'contrato_firmado' && current.status === 'ganado' && !current.handed_off_at;
      if (nextIndex < phaseIndex && (current.handed_off_at || current.status === 'perdido' || (current.status === 'ganado' && !returnToContract))) {
        throw bad('Solo puedes devolver de fase 6 a fase 5 antes de entregar el proyecto al área.');
      }
      if (nextIndex > phaseIndex) {
        const missing = [];
        if (current.sales_phase === 'prospecto_recibido') {
          if (!merged.converted_client_id) missing.push('Vincular el cliente principal');
          if (!String(merged.company_name || merged.contact_name || '').trim()) missing.push('Nombre de la empresa o cliente');
          if (!String(merged.contact_name || '').trim()) missing.push('Nombre completo del contacto principal');
          if (!String(merged.email || '').trim() && !String(merged.phone || '').trim()) missing.push('Correo electrónico o teléfono de contacto');
          if (!merged.assigned_to) missing.push('Comercial responsable');
          if (!String(merged.source || '').trim()) missing.push('Origen del prospecto');
        }
        const nextAction = await queryOne(`select id from public.seguimientos
          where prospecto_id=$1 and estado='pendiente' and asignado_a is not null
            and fecha_seguimiento >= now() and nullif(btrim(coalesce(descripcion,'')),'') is not null
          order by fecha_seguimiento asc limit 1`, [id]);
        if (!nextAction) missing.push('Registrar un próximo paso pendiente con responsable, fecha futura y descripción (Seguimientos)');
        if (current.sales_phase === 'contacto_calificacion') {
          if (!String(merged.interest || '').trim()) missing.push('Servicio solicitado o necesidad del cliente');
          if (Number(merged.approximate_budget) <= 0) missing.push('Presupuesto aproximado mayor que cero');
          if (!String(merged.estimated_timeline || '').trim()) missing.push('Plazo estimado');
          if (!String(merged.decision_maker || '').trim()) missing.push('Persona que decide');
          if (!merged.meeting_date) missing.push('Fecha y hora de reunión');
          if (!String(merged.meeting_summary || '').trim()) missing.push('Resumen de reunión');
        }
        if (current.sales_phase === 'alcance_definido') {
          const quote = await queryOne('select id, cliente_id from public.cotizaciones where prospecto_id=$1 and estado=\'aceptada\' order by fecha_actualizacion desc nulls last, fecha_creacion desc limit 1', [id]);
          if (!quote) missing.push('Tener una cotización aceptada por el cliente');
          else if (!merged.converted_client_id || quote.cliente_id !== merged.converted_client_id) {
            missing.push('Vincular la cotización aceptada al cliente principal');
          } else {
            data.accepted_quote_id = quote.id;
          }
        }
        if (current.sales_phase === 'propuesta_aprobada') {
          if (!merged.converted_client_id) missing.push('Vincular el cliente principal');
          else {
            const quote = await queryOne('select id from public.cotizaciones where prospecto_id=$1 and cliente_id=$2 and estado=\'aceptada\' order by fecha_actualizacion desc nulls last, fecha_creacion desc limit 1', [id, merged.converted_client_id]);
            if (!quote) missing.push('Vincular a la oportunidad una cotización aceptada de este cliente');
            else data.accepted_quote_id = quote.id;
          }
        }
        if (current.sales_phase === 'contrato_firmado') {
          if (merged.status !== 'ganado') missing.push('Marcar el estado comercial como Ganado');
          if (!merged.contract_url) missing.push('Cargar el contrato firmado');
          if (!merged.contract_sent_at) missing.push('Registrar la fecha de envío del contrato');
          if (!merged.contract_signed_at) missing.push('Registrar la fecha de firma del contrato');
          if (Number(merged.contract_amount) <= 0) missing.push('Registrar el valor contratado');
          const signedContract = await queryOne(`select id, servicio from public.contratos_generados
            where prospecto_id=$1 and archivo_firmado is not null order by fecha_creacion desc limit 1`, [id]);
          if (!signedContract) missing.push('Subir el PDF firmado del cliente');
          else if (!CONTRACT_SERVICES_WITH_TEMPLATES.has(signedContract.servicio)) missing.push('Configurar una plantilla Word para el servicio contratado');
        }
        if (missing.length) {
          throw bad(`No puedes pasar a la siguiente fase. Falta completar: ${missing.join('; ')}.`, missing);
        }
      }
      data.status = nextIndex < phaseIndex ? current.status : (SALES_STATUS_BY_PHASE[data.sales_phase] || current.status);
    }
    if (Object.hasOwn(data, 'status') && data.status === 'ganado') {
      if (merged.sales_phase !== 'contrato_firmado' || !merged.converted_client_id || !merged.contract_url || !merged.contract_sent_at || !merged.contract_signed_at || Number(merged.contract_amount) <= 0) {
        throw bad('Para marcar Ganado en fase 5, vincula el cliente y registra el contrato firmado, las fechas y el valor acordado.');
      }
      const signedContract = await queryOne(`select id, servicio from public.contratos_generados where prospecto_id=$1 and archivo_firmado is not null limit 1`, [id]);
      if (!signedContract) throw bad('Carga el PDF firmado del cliente antes de marcar la oportunidad como Ganado.');
      if (!CONTRACT_SERVICES_WITH_TEMPLATES.has(signedContract.servicio)) throw bad('Este servicio aún no tiene una plantilla de contrato habilitada. No se puede marcar Ganado hasta que se configure su plantilla.');
      if (current.status !== 'ganado' && !reopeningLostLead) data.closed_at = new Date().toISOString();
    }
    if (Object.hasOwn(data, 'status') && data.status === 'perdido') {
      if (current.handed_off_at) throw bad('Una oportunidad ya entregada al área no se puede cerrar como Perdida desde Comercial.');
      if (!merged.loss_reason) throw bad('Indica el motivo de pérdida antes de cerrar la oportunidad.');
      data.closed_at = new Date().toISOString();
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
  if (entity === 'payments' && ('amount' in data || 'project_id' in data || 'status' in data || 'payment_type' in data || 'client_id' in data)) {
    const existing = await get(entity, id);
    if (!existing) {
      const e = new Error('Registro no encontrado.');
      e.status = 404;
      throw e;
    }
    const paymentType = data.payment_type ?? existing.payment_type;
    const clientId = Object.hasOwn(data, 'client_id') ? data.client_id : existing.client_id;
    const projectId = Object.hasOwn(data, 'project_id') ? data.project_id : existing.project_id;
    const paymentStatus = data.status ?? existing.status;
    if (paymentType === 'ingreso_anterior') {
      if (clientId || projectId) throw bad('Un ingreso anterior debe quedar sin cliente ni proyecto.');
      if (paymentStatus !== 'confirmado') throw bad('Un ingreso anterior debe permanecer confirmado.');
    } else {
      if (!clientId || !projectId) throw bad('Los recaudos normales requieren cliente y proyecto.');
      if (paymentStatus === 'confirmado') {
        await assertPaymentWithinProjectTotal(projectId, data.amount ?? existing.amount, id);
      }
    }
  }
  const cols = Object.keys(data);
  if (!cols.length) throw bad('No hay cambios para guardar.');
  const values = cols.map((c) => data[c]);
  const set = cols.map((c, i) => `${dbColumn(entity, c)} = $${i + 1}`).join(', ');
  const sql = `update public.${dbTable(entity, def)} set ${set} where id = $${cols.length + 1} returning ${selectColumns(entity)}`;
  try {
    if (entity === 'quotes' && data.status === 'aceptada') {
      return await withTransaction(async (client) => {
        const existing = await client.query(`select prospecto_id as lead_id, cliente_id as client_id
          from public.cotizaciones where id=$1 for update`, [id]);
        if (!existing.rows[0]) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
        const updated = await client.query(sql, [...values, id]);
        const quote = updated.rows[0];
        await advanceAcceptedQuote(client, quote.id, quote.lead_id, quote.client_id);
        return quote;
      });
    }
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
    if (entity === 'payments') {
      return await withTransaction(async (client) => {
        const previous = await client.query('select proyecto_id from public.pagos where id=$1 for update', [id]);
        if (!previous.rows[0]) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
        const updated = await client.query(sql, [...values, id]);
        const payment = updated.rows[0];
        await syncProjectInvoiceStatuses(client, previous.rows[0].proyecto_id);
        if (payment.proyecto_id !== previous.rows[0].proyecto_id) await syncProjectInvoiceStatuses(client, payment.proyecto_id);
        return payment;
      });
    }
    if (entity === 'leads') {
      return await withTransaction(async (client) => {
        if (data.sales_phase && data.sales_phase !== current.sales_phase) {
          const nextIndex = SALES_PHASES.indexOf(data.sales_phase);
          const phaseIndex = SALES_PHASES.indexOf(current.sales_phase || 'prospecto_recibido');
          if (nextIndex > phaseIndex) {
            const pending = await client.query(`select id from public.seguimientos
              where prospecto_id=$1 and estado='pendiente' and asignado_a is not null
                and fecha_seguimiento >= now() and nullif(btrim(coalesce(descripcion,'')),'') is not null
              order by fecha_seguimiento asc limit 1 for update`, [id]);
            if (!pending.rowCount) throw bad('Antes de avanzar, registra un próximo paso pendiente con responsable, fecha futura y descripción. Usa la sección Seguimientos de esta oportunidad.');
          }
        }
        const updated = await client.query(sql, [...values, id]);
        const row = updated.rows[0];
        if (!row) { const e = new Error('Registro no encontrado.'); e.status = 404; throw e; }
        if (Object.hasOwn(data, 'converted_client_id') && row.converted_client_id) {
          const linkedClient = await client.query('select id from public.clientes where id=$1', [row.converted_client_id]);
          if (!linkedClient.rowCount) throw bad('El cliente seleccionado ya no existe. Busca y selecciona una ficha vigente.');
          await syncLeadContact(client, row, row.converted_client_id);
        }
        if (row.converted_client_id) await syncLeadContact(client, row, row.converted_client_id);
        if (data.status === 'perdido') {
          await client.query(`update public.seguimientos set estado='cancelado', resultado='Oportunidad marcada como Perdida'
            where prospecto_id=$1 and estado='pendiente'`, [id]);
        } else if (reopeningLostLead) {
          await createNextFollowUp(client, row);
        } else if (data.sales_phase && data.sales_phase !== current.sales_phase) {
          await client.query(`update public.seguimientos set estado='completado', resultado='Cambio de fase comercial'
            where prospecto_id=$1 and estado='pendiente'`, [id]);
          await createNextFollowUp(client, row, row.sales_phase);
        } else if (Object.hasOwn(data, 'assigned_to') && data.assigned_to) {
          await client.query(`update public.seguimientos set asignado_a=$1
            where prospecto_id=$2 and estado='pendiente'`, [data.assigned_to, id]);
        }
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

export async function completeLeadHandoff(id, user) {
  if (!UUID_RE.test(String(id))) throw bad('Identificador de oportunidad no válido.');
  if (!isCommercialRole(user?.role)) {
    const error = new Error('Solo Comercial y Gerencia pueden finalizar la entrega de una oportunidad.');
    error.status = 403;
    throw error;
  }
  try {
    return await withTransaction(async (client) => {
      const result = await client.query(`select id, cliente_convertido_id, nombre_empresa, nombre_contacto,
          correo_electronico, telefono, servicio_interes, codigo_proyecto, valor_contrato,
          anticipo_porcentaje, anticipo_recibido, anticipo_confirmado_at, comprobante_anticipo_url,
          areas_destino, area_destino, alcance_acordado, asignado_a, fase_comercial, estado, entregado_at
        from public.prospectos where id=$1 for update`, [id]);
      const row = result.rows[0];
      if (!row) { const error = new Error('Oportunidad no encontrada.'); error.status = 404; throw error; }
      if (row.entregado_at) return { id: row.id, handed_off_at: row.entregado_at, already_completed: true };
      if (row.fase_comercial !== 'anticipo_confirmado' || row.estado !== 'ganado') throw bad('La entrega solo está disponible en fase 6 para una oportunidad Ganada en fase 5.');
      if (!row.cliente_convertido_id || !row.codigo_proyecto) throw bad('La oportunidad necesita cliente principal e ID de proyecto antes de entregarse.');
      if (Number(row.valor_contrato || 0) <= 0) throw bad('Registra el valor total del contrato antes de finalizar la entrega.');
      if (!row.anticipo_confirmado_at || !row.comprobante_anticipo_url) throw bad('Registra la fecha y el comprobante del anticipo antes de entregar.');
      const signed = await client.query(`select id from public.contratos_generados where prospecto_id=$1 and archivo_firmado is not null order by fecha_creacion desc limit 1`, [id]);
      if (!signed.rowCount) throw bad('Carga el contrato firmado en fase 5 antes de entregar el proyecto.');
      const areas = row.areas_destino?.length ? row.areas_destino : [row.area_destino].filter(Boolean);
      if (!areas.length || !row.alcance_acordado) throw bad('Selecciona al menos un área y define el alcance en fase 6.');
      const required = Number(row.valor_contrato || 0) * Number(row.anticipo_porcentaje || 50) / 100;
      if (Number(row.anticipo_recibido || 0) < required) throw bad(`El anticipo registrado debe ser al menos ${required.toFixed(0)} antes de entregar.`);
      if (Number(row.anticipo_recibido || 0) > Number(row.valor_contrato || 0)) throw bad('El valor recibido no puede superar el valor total del contrato.');

      const clientRow = await client.query(`select id, nombre_empresa, tipo_cliente from public.clientes where id=$1`, [row.cliente_convertido_id]);
      if (!clientRow.rowCount) throw bad('El cliente vinculado ya no existe.');
      await client.query(`update public.clientes set estado='activo' where id=$1`, [row.cliente_convertido_id]);
      await syncLeadContact(client, { contact_name: row.nombre_contacto, email: row.correo_electronico, phone: row.telefono }, row.cliente_convertido_id);

      const projectResult = await client.query(`insert into public.proyectos
          (codigo_proyecto, prospecto_id, cliente_id, nombre_proyecto, tipo_proyecto, descripcion, estado, prioridad, fecha_contrato, valor_total, moneda, creado_por)
        values ($1,$2,$3,$4,'otro',$5,'en_proceso','media',current_date,$6,'COP',$7)
        returning id`,
      [row.codigo_proyecto, id, row.cliente_convertido_id, row.servicio_interes || row.nombre_empresa || 'Proyecto', row.alcance_acordado, row.valor_contrato, user?.id || null]);
      const projectId = projectResult.rows[0].id;
      const contractAmount = Number(row.valor_contrato);
      const receivedAmount = Number(row.anticipo_recibido);
      const invoiceNumber = `FAC-${row.codigo_proyecto}`;
      const paymentReference = `AUTO-HANDOFF-${row.codigo_proyecto}`;
      await client.query(`insert into public.facturas
          (cliente_id, proyecto_id, numero_factura, fecha_emision, subtotal, valor_impuestos, valor_total, estado)
        values ($1,$2,$3,current_date,$4,0,$4,$5)`,
      [row.cliente_convertido_id, projectId, invoiceNumber, contractAmount, receivedAmount >= contractAmount ? 'pagada' : 'pendiente']);
      await client.query(`insert into public.pagos
          (proyecto_id, cliente_id, referencia_pago, valor, fecha_pago, tipo_pago, estado, url_comprobante, observaciones, registrado_por)
        values ($1,$2,$3,$4,$5::timestamptz::date,$6,'confirmado',$7,$8,$9)`,
      [projectId, row.cliente_convertido_id, paymentReference, receivedAmount, row.anticipo_confirmado_at,
        receivedAmount >= contractAmount ? 'pago_final' : 'anticipo', row.comprobante_anticipo_url,
        receivedAmount >= contractAmount
          ? `Pago del 100% registrado automáticamente al finalizar la fase 6 (${row.codigo_proyecto}).`
          : `Anticipo de ${((receivedAmount / contractAmount) * 100).toFixed(2)}% registrado automáticamente; factura pendiente por el saldo (${row.codigo_proyecto}).`,
        user?.id || null]);
      for (const area of [...new Set(areas)]) {
        await client.query(`insert into public.servicios_cliente
            (cliente_id, prospecto_id, nombre_servicio, area, alcance, proyecto_id, estado, responsable_id, creado_por)
          select $1,$2,$3,$4,$5,$6,'pendiente',null,$7
          where not exists (select 1 from public.servicios_cliente where prospecto_id=$2 and area=$4)`,
        [row.cliente_convertido_id, id, row.servicio_interes || 'Servicio contratado', area, row.alcance_acordado, projectId, user?.id || null]);
      }
      const handed = await client.query(`update public.prospectos set entregado_at=now() where id=$1 returning entregado_at`, [id]);
      await client.query(`update public.seguimientos set estado='completado', resultado='Oportunidad entregada a las áreas'
        where prospecto_id=$1 and estado='pendiente'`, [id]);
      return { id, project_id: projectId, project_code: row.codigo_proyecto, handed_off_at: handed.rows[0].entregado_at, already_completed: false };
    });
  } catch (error) { throw mapDbError(error); }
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
  const roleCanDeleteLead = entity === 'leads' && isCommercialRole(user?.role);
  if (entity === 'clients' && !roleCanDeleteClient) {
    const e = new Error('Solo Gerencia puede eliminar clientes.');
    e.status = 403;
    throw e;
  }
  if (!roleCanDeleteClient && !roleCanDeleteLead && (def.readonly || def.deletable === false || !def.manage)) {
    const e = new Error('Esta entidad no se puede eliminar.');
    e.status = 403;
    throw e;
  }
  if (!UUID_RE.test(String(id))) throw bad('Identificador no válido.');
  if (entity === 'leads') {
    return withTransaction(async (client) => {
      const lead = await client.query('select id, entregado_at from public.prospectos where id=$1 for update', [id]);
      if (!lead.rowCount) { const e = new Error('La ficha no existe o ya fue borrada.'); e.status = 404; throw e; }
      if (lead.rows[0].entregado_at) throw bad('No se puede borrar una ficha que ya fue entregada al área.');
      const project = await client.query('select id from public.proyectos where prospecto_id=$1 limit 1', [id]);
      if (project.rowCount) throw bad('No se puede borrar esta ficha porque ya tiene un proyecto. Conserva el historial del proyecto y contacta a Gerencia.');
      const contract = await client.query('select id from public.contratos_generados where prospecto_id=$1 limit 1', [id]);
      if (contract.rowCount) throw bad('No se puede borrar esta ficha porque tiene contratos asociados. Conserva el historial contractual.');
      const service = await client.query('select id from public.servicios_cliente where prospecto_id=$1 limit 1', [id]);
      if (service.rowCount) throw bad('No se puede borrar esta ficha porque tiene servicios de área asociados.');

      await client.query(`delete from public.detalle_cotizaciones
        where cotizacion_id in (select id from public.cotizaciones where prospecto_id=$1)`, [id]);
      await client.query('delete from public.cotizaciones where prospecto_id=$1', [id]);
      await client.query('delete from public.seguimientos where prospecto_id=$1', [id]);
      await client.query('delete from public.prospectos where id=$1', [id]);
      return { deleted: true, id };
    });
  }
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
