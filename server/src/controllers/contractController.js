import { query, queryOne } from '../db.js';
import { update as updateResource } from '../services/crud.js';
import { hasPermission } from '../middleware/auth.js';
import {
  contractInputSchema,
  convertDocxToPdf,
  createContractSignedUrl,
  docxtemplaterData,
  downloadContractTemplate,
  renderContractDocx,
  uploadGeneratedContract,
} from '../services/contractGeneration.js';

function deny(res, permission) {
  return res.status(403).json({ error: `No tienes permisos para esta acción (${permission}).` });
}

function canManageContracts(req) {
  return hasPermission(req.perms, 'sales.manage');
}

export async function clients(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  if (!hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  const items = await query(`
    select id,
      nombre_empresa as company_name,
      tipo_cliente as client_type,
      tipo_documento as document_type,
      numero_documento as document_number,
      correo_electronico as email,
      telefono as phone,
      ciudad as city,
      pais as country
    from public.clientes
    order by nombre_empresa asc
    limit 500
  `);
  return res.json({ items });
}

export async function linkClient(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  if (!hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  const opportunityId = String(req.params.id || '');
  const clientId = String(req.body?.client_id || '');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(opportunityId) || !uuid.test(clientId)) return res.status(400).json({ error: 'Selecciona una oportunidad y un cliente válidos.' });
  const opportunity = await queryOne(`select id, fase_comercial, cliente_convertido_id from public.prospectos where id=$1 limit 1`, [opportunityId]);
  if (!opportunity) return res.status(404).json({ error: 'La oportunidad ya no existe.' });
  if (opportunity.fase_comercial !== 'contrato_firmado') return res.status(400).json({ error: 'Solo puedes vincular el cliente desde una oportunidad en fase 5 · Contrato.' });
  if (opportunity.cliente_convertido_id && opportunity.cliente_convertido_id !== clientId) return res.status(409).json({ error: 'Esta oportunidad ya tiene otro cliente principal vinculado. Revisa la ficha antes de cambiarla.' });
  const client = await queryOne('select id from public.clientes where id=$1 limit 1', [clientId]);
  if (!client) return res.status(404).json({ error: 'El cliente seleccionado ya no existe.' });
  if (!opportunity.cliente_convertido_id) {
    const updated = await queryOne(`update public.prospectos set cliente_convertido_id=$1 where id=$2 and cliente_convertido_id is null returning id`, [clientId, opportunityId]);
    if (!updated) return res.status(409).json({ error: 'La oportunidad se vinculó a otro cliente mientras trabajabas. Recarga la página y revisa la ficha.' });
  }
  return res.json({ opportunity_id: opportunityId, client_id: clientId });
}

export async function history(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  const clientId = String(req.query.client_id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
    return res.status(400).json({ error: 'Selecciona un cliente para consultar sus contratos.' });
  }
  const items = await query(`
    select id, servicio as service, archivo_word as docx_path, archivo_pdf as pdf_path, fecha_creacion as created_at
    from public.contratos_generados
    where cliente_id = $1
    order by fecha_creacion desc
    limit 30
  `, [clientId]);
  return res.json({ items });
}

export async function links(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  const id = String(req.params.id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: 'Identificador de contrato no válido.' });
  }
  const record = await queryOne(`
    select id, archivo_word as docx_path, archivo_pdf as pdf_path
    from public.contratos_generados
    where id = $1
    limit 1
  `, [id]);
  if (!record) return res.status(404).json({ error: 'Contrato generado no encontrado.' });
  const [pdfUrl, docxUrl] = await Promise.all([
    createContractSignedUrl({ accessToken: req.accessToken, objectPath: record.pdf_path, expiresIn: 3600 }),
    createContractSignedUrl({ accessToken: req.accessToken, objectPath: record.docx_path, expiresIn: 3600 }),
  ]);
  return res.json({ pdfUrl, docxUrl, expiresIn: 3600 });
}

async function validatedPayload(req, res) {
  if (!canManageContracts(req)) {
    deny(res, 'sales.manage');
    return null;
  }
  if (!hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  const parsed = contractInputSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Revisa los datos del contrato.', details: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return null;
  }
  const client = await queryOne(`
    select id, nombre_empresa as company_name
    from public.clientes
    where id = $1
    limit 1
  `, [parsed.data.client_id]);
  if (!client) {
    res.status(404).json({ error: 'El cliente seleccionado ya no existe.' });
    return null;
  }
  const opportunity = await queryOne(`select id, fase_comercial, cliente_convertido_id, valor_contrato, contrato_url, contrato_enviado_at from public.prospectos where id=$1 limit 1`, [parsed.data.opportunity_id]);
  if (!opportunity) {
    res.status(404).json({ error: 'La oportunidad seleccionada ya no existe.' });
    return null;
  }
  if (opportunity.fase_comercial !== 'contrato_firmado') {
    res.status(400).json({ error: 'La oportunidad debe permanecer en fase 5 · Contrato para generar su contrato.' });
    return null;
  }
  if (opportunity.cliente_convertido_id !== client.id) {
    res.status(400).json({ error: 'El cliente del contrato debe ser el cliente principal vinculado a esta oportunidad.' });
    return null;
  }
  return { client, opportunity, values: parsed.data, templateData: docxtemplaterData(parsed.data) };
}

async function renderPdf(req, res, payload) {
  const template = await downloadContractTemplate(req.accessToken);
  const docx = renderContractDocx(template, payload.templateData);
  const pdf = await convertDocxToPdf(docx);
  return { docx, pdf };
}

export async function preview(req, res) {
  const payload = await validatedPayload(req, res);
  if (!payload) return undefined;
  const { pdf } = await renderPdf(req, res, payload);
  return res.json({
    service: 'Pauta de Redes',
    client: payload.client,
    pdfBase64: pdf.toString('base64'),
    mimeType: 'application/pdf',
  });
}

export async function generate(req, res) {
  const payload = await validatedPayload(req, res);
  if (!payload) return undefined;
  const { docx, pdf } = await renderPdf(req, res, payload);
  const files = await uploadGeneratedContract({
    client: payload.client,
    accessToken: req.accessToken,
    docxBuffer: docx,
    pdfBuffer: pdf,
  });
  const record = await queryOne(`
    insert into public.contratos_generados
      (id, cliente_id, prospecto_id, servicio, datos_contrato, archivo_word, archivo_pdf, creado_por)
    values ($1, $2, $3, 'Pauta de Redes', $4::jsonb, $5, $6, $7)
    returning id, fecha_creacion
  `, [files.id, payload.client.id, payload.opportunity.id, JSON.stringify(payload.values), files.docx, files.pdf, req.user.id || null]);
  const [pdfUrl, docxUrl] = await Promise.all([
    createContractSignedUrl({ accessToken: req.accessToken, objectPath: files.pdf, expiresIn: 3600 }),
    createContractSignedUrl({ accessToken: req.accessToken, objectPath: files.docx, expiresIn: 3600 }),
  ]);
  await updateResource('leads', payload.opportunity.id, {
    contract_url: pdfUrl,
    contract_sent_at: payload.opportunity.contrato_enviado_at || new Date().toISOString(),
  }, req.user);
  return res.status(201).json({
    contract: {
      id: record.id,
      service: 'Pauta de Redes',
      client: payload.client,
      pdf: { path: files.pdf, url: pdfUrl, expiresIn: 3600 },
      docx: { path: files.docx, url: docxUrl, expiresIn: 3600 },
      pdfBase64: pdf.toString('base64'),
      created_at: record.fecha_creacion,
    },
  });
}
