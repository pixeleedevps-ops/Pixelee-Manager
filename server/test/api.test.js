import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { CATALOG, ENTITIES, publicSchema } from '../src/services/catalog.js';
import { normalize } from '../src/services/crud.js';
import { can, PERMISSIONS, ROLE_LABELS, permissionsFor, requirePermission } from '../src/middleware/auth.js';

let server;
let base;

test.before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
});

const req = async (path, opts = {}) => {
  const r = await fetch(`${base}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body };
};

test('GET /api/health responde un estado mínimo sin filtrar configuración', async () => {
  const { status, body } = await req('/api/health');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual(body, { ok: true });
});

test('todas las rutas de datos exigen sesión de Supabase Auth', async () => {
  for (const p of ['/api/schema', '/api/options', '/api/dashboard', '/api/resources/clients', '/api/accounting/overview', '/api/management/overview', '/api/marketing/overview', '/api/sales/overview']) {
    const { status, body } = await req(p);
    assert.equal(status, 401, `${p} debería exigir autenticación`);
    assert.ok(body.error);
  }
});

test('POST /api/auth/login no filtra detalles ante un body inválido', async () => {
  const { status, body } = await req('/api/auth/login', { method: 'POST', body: '{}' });
  assert.equal(status, 401);
  assert.equal(body.error, 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.');
  assert.equal('details' in body, false);
  assert.equal('requestId' in body, false);
});

test('POST /api/auth/signup no permite crear cuentas sin sesión', async () => {
  const { status, body } = await req('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: 'test@example.com', password: 'secret' }) });
  assert.equal(status, 401);
  assert.equal(body.error, 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.');
});

test('POST /api/auth/refresh valida el body', async () => {
  const { status } = await req('/api/auth/refresh', { method: 'POST', body: '{}' });
  assert.equal(status, 400);
});

test('ruta inexistente sin sesión no revela rutas (401)', async () => {
  const { status, body } = await req('/api/no-existe');
  assert.equal(status, 401);
  assert.ok(body.error);
});

test('el catálogo cubre las tablas del esquema y la nueva ejecución de servicios de clientes', () => {
  assert.equal(ENTITIES.length, 38);
  for (const e of ENTITIES) {
    const s = publicSchema(e);
    assert.equal(s.entity, e);
    assert.ok(s.table, `${e} debe tener tabla`);
    assert.ok(s.label, `${e} debe tener etiqueta`);
  }
});

test('el flujo comercial expone fases y campos de reunión, cierre y traspaso', () => {
  const lead = publicSchema('leads');
  assert.equal(lead.fields.sales_phase.label, 'Fase comercial');
  assert.equal(lead.fields.kanban_position.label, 'Orden en Kanban');
  assert.equal(lead.fields.meeting_date.label, 'Fecha y hora de reunión');
  assert.equal(lead.fields.meeting_summary.label, 'Resumen de reunión');
  assert.equal(lead.fields.approximate_budget.label, 'Presupuesto aproximado');
  assert.equal(lead.fields.estimated_timeline.label, 'Plazo estimado');
  assert.equal(lead.fields.decision_maker.label, 'Persona que decide');
  assert.equal(lead.fields.closed_at.label, 'Fecha de cierre');
  assert.equal(publicSchema('client_service_engagements').fields.department.label, 'Área responsable');
});

test('los permisos mantienen aislados Comercial, Marketing y ejecución', () => {
  assert.equal(can('comercial', 'sales.view'), true);
  assert.equal(can('comercial', 'marketing.view'), false);
  assert.equal(can('marketing', 'marketing.view'), true);
  assert.equal(can('marketing', 'sales.view'), false);
  assert.equal(can('desarrollo', 'services.view'), true);
  assert.equal(can('soporte', 'services.view'), true);
});

test('cada permiso de ruta rechaza con 403 a todos los perfiles sin acceso', () => {
  const permissions = [...new Set(Object.values(PERMISSIONS).flat().filter((permission) => permission !== '*'))];
  for (const role of Object.keys(PERMISSIONS)) {
    for (const permission of permissions) {
      const req = { user: { role }, perms: permissionsFor(role) };
      let status = 200;
      let nextError;
      const res = { status(code) { status = code; return this; } };
      requirePermission(permission)(req, res, (error) => { nextError = error; });
      if (can(role, permission)) {
        assert.equal(nextError, undefined, `${role} debe pasar ${permission}`);
        assert.equal(status, 200);
      } else {
        assert.equal(nextError?.status, 403, `${role} debe recibir 403 para ${permission}`);
      }
    }
  }
});

test('gerencia general conserva acceso global y Dirección tiene etiqueta y permisos propios', () => {
  assert.equal(ROLE_LABELS.gerencia, 'Gerencia general');
  assert.equal(ROLE_LABELS.direccion, 'Dirección');
  assert.equal(can('gerencia', 'users.manage'), true);
  assert.equal(can('direccion', 'users.manage'), false);
  assert.equal(can('direccion', 'management.manage'), true);
});

test('el formulario de servicios incluye Proyecto para validar la regla de Desarrollo', () => {
  const services = publicSchema('client_service_engagements');
  assert.equal(services.fields.project_id.label, 'Proyecto de Desarrollo');
  assert.ok(services.filters.includes('department'));
});

test('los campos del catálogo no incluyen columnas autogeneradas', () => {
  // `subtotal` es columna generada SOLO en quote_items y project_services.
  // En quotes e invoices es un campo real y editable (ver esquema).
  const generated = new Set(['id', 'created_at', 'updated_at']);
  for (const [e, def] of Object.entries(CATALOG)) {
    for (const col of Object.keys(def.fields)) {
      assert.ok(!generated.has(col), `${e}.${col} es autogenerada y no debe estar en el formulario`);
      if (['quote_items', 'project_services'].includes(e)) {
        assert.notEqual(col, 'subtotal', `${e}.subtotal es generada por la BD`);
      }
    }
  }
});

test('las cotizaciones no se pueden borrar para conservar el historial de versiones', () => {
  assert.equal(publicSchema('quotes').deletable, false);
});

test('normalize aplica whitelist: descarta campos que no existen en la BD', () => {
  const out = normalize('clients', { code: 'C-1', company_name: 'Empresa', campo_inventado: 'x' });
  assert.equal(out.code, 'C-1');
  assert.equal(out.company_name, 'Empresa');
  assert.ok(!('campo_inventado' in out));
});

test('normalize valida obligatorios y enumeraciones reales', () => {
  const required = () => normalize('clients', { company_name: 'X' });
  assert.throws(required, (e) => e.status === 400 && e.details.some((d) => /obligatorio/.test(d)));

  const enumBad = () => normalize('clients', { code: 'C-1', company_name: 'X', status: 'inventado' });
  assert.throws(enumBad, (e) => e.details.some((d) => /no permitido/.test(d)));

  const uuidBad = () => normalize('payments', {
    project_id: 'no-uuid', client_id: '00000000-0000-0000-0000-000000000001',
    amount: 100, payment_date: '2026-01-01',
  });
  assert.throws(uuidBad, (e) => e.details.some((d) => /identificador no válido/.test(d)));
});

test('normalize convierte fechas, booleanos y números', () => {
  const out = normalize('domains', {
    client_id: '00000000-0000-0000-0000-000000000001',
    domain_name: 'ejemplo.com', auto_renew: 'true', renewal_cost: '150.5',
    registration_date: '2026-01-15',
  });
  assert.equal(out.auto_renew, true);
  assert.equal(out.renewal_cost, 150.5);
  assert.equal(out.registration_date, '2026-01-15');
});

test('el orden Kanban se normaliza como entero y no admite posiciones negativas', () => {
  assert.equal(normalize('leads', { kanban_position: '3' }, { partial: true }).kanban_position, 3);
  assert.throws(() => normalize('leads', { kanban_position: -1 }, { partial: true }), /posición del Kanban no puede ser negativa/i);
});

test('entidades de solo lectura no son editables', () => {
  assert.equal(publicSchema('activity_logs').readonly, true);
  assert.equal(publicSchema('schema_migrations').readonly, true);
  assert.equal(publicSchema('profiles').deletable, false);
});
