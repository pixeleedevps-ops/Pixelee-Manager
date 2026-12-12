import { Router } from 'express';
import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { checkLoginAttempts } from '../middleware/loginRateLimit.js';
import * as auth from '../controllers/authController.js';
import * as res from '../controllers/resourceController.js';
import * as an from '../controllers/analyticsController.js';
import * as contracts from '../controllers/contractController.js';
import * as commercial from '../controllers/commercialController.js';

/** Envuelve handlers async para que los errores lleguen al middleware de errores. */
function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function buildRoutes() {
  const api = Router();

  // ── Público (sin sesión) ──────────────────────────────────────────────────
  const authPublic = Router();
  authPublic.post('/login', checkLoginAttempts, wrap(auth.login));
  authPublic.post('/refresh', wrap(auth.refresh));
  api.use('/auth', authPublic);

  // ── Todo lo demás requiere sesión de Supabase Auth ─────────────────────────
  api.use(requireAuth);

  const authPrivate = Router();
  authPrivate.get('/me', wrap(auth.me));
  authPrivate.post('/logout', wrap(auth.logout));
  api.use('/auth', authPrivate);

  // Catálogo del esquema real y opciones de FK (para formularios dinámicos)
  api.get('/schema', wrap(res.getSchema));
  api.get('/options', wrap(res.getOptions));
  api.get('/commercial/client-search', wrap(res.findClientsByIdentification));
  api.get('/accounting/expense-categories', wrap(res.getExpenseCategories));
  api.get('/accounting/expense-projects', wrap(res.searchExpenseProjects));
  api.get('/accounting/payroll-employees', wrap(res.searchPayrollEmployees));
  api.get('/commercial/projects/operating', wrap(commercial.operatingProjects));
  api.post('/commercial/opportunities/:id/handoff', wrap(commercial.handoff));

  // CRUD genérico sobre las 37 entidades del esquema real
  const resources = Router();
  resources.get('/:entity/schema', wrap(res.getEntitySchema));
  resources.get('/:entity/:id/related/:relation', wrap(res.related));
  resources.get('/:entity/:id/detail', wrap(res.detail));
  resources.get('/:entity/:id', wrap(res.get));
  resources.get('/:entity', wrap(res.list));
  resources.post('/:entity', wrap(res.create));
  resources.put('/:entity/:id', wrap(res.update));
  resources.delete('/:entity/:id', wrap(res.remove));
  api.use('/resources', resources);

  // Vistas consolidadas (cálculos en backend)
  api.get('/dashboard', wrap(an.dashboard));
  api.get('/dashboard/summary', wrap(an.dashboardSummary));
  api.get('/dashboard/details', wrap(an.dashboardDetails));
  api.get('/accounting/overview', wrap(an.accounting));
  api.get('/management/overview', wrap(an.management));
  api.get('/marketing/overview', wrap(an.marketing));
  api.get('/sales/overview', wrap(an.sales));
  api.get('/financials/client/:id', wrap(an.clientFinancials));
  api.get('/financials/project/:id', wrap(an.projectFinancials));
  api.post('/management/distributions/preview', wrap(an.previewDistribution));
  api.post('/accounting/document-totals', wrap(an.documentTotals));

  // Contratos DOCX/PDF de la oportunidad
  api.get('/contracts/pauta-redes/clients', wrap(contracts.clients));
  api.get('/contracts/development/templates', wrap(contracts.templates));
  api.put('/contracts/opportunities/:id/client', wrap(contracts.linkClient));
  api.get('/contracts/pauta-redes/history', wrap(contracts.history));
  api.get('/contracts/pauta-redes/:id/links', wrap(contracts.links));
  api.post('/contracts/opportunities/:id/signed', express.raw({ type: 'application/pdf', limit: '15mb' }), wrap(contracts.uploadSigned));
  api.post('/contracts/pauta-redes/generate', wrap(contracts.generate));
  api.post('/contracts/development/generate', wrap(contracts.generateDevelopment));

  return api;
}
