import { randomUUID } from 'node:crypto';
import { query, queryOne } from '../db.js';
import { update as updateResource } from '../services/crud.js';
import { hasPermission } from '../middleware/auth.js';
import {
  contractInputSchema,
  developmentContractInputSchema,
  convertDocxToPdf,
  createContractSignedUrl,
  developmentDocxtemplaterData,
  docxtemplaterData,
  downloadContractTemplate,
  downloadDevelopmentContractTemplate,
  renderContractDocx,
  renderDevelopmentContractDocx,
  uploadSignedContract,
} from '../services/contractGeneration.js';
import { DEVELOPMENT_CONTRACT_TEMPLATES } from '../services/contractGeneration.js';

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

export async function templates(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  return res.json({ items: DEVELOPMENT_CONTRACT_TEMPLATES.map(({ key, product, plan }) => ({ key, product, plan })) });
}

export async function linkClient(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  if (!hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  const opportunityId = String(req.params.id || '');
  const clientId = String(req.body?.client_id || '');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(opportunityId) || !uuid.test(clientId)) return res.status(400).json({ error: 'Selecciona una oportunidad y un cliente válidos.' });
  const opportunity = await queryOne(`select id, fase_comercial, cliente_convertido_id, codigo_proyecto from public.prospectos where id=$1 limit 1`, [opportunityId]);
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
    select id, prospecto_id as opportunity_id, servicio as service, archivo_word as docx_path, archivo_pdf as pdf_path,
      archivo_firmado as signed_path, fecha_creacion as created_at
    from public.contratos_generados
    where cliente_id = $1 and archivo_firmado is not null
    order by fecha_creacion desc
    limit 30
  `, [clientId]);
  return res.json({ items });
}

export async function links(req, res) {
  if (!hasPermission(req.perms, 'sales.view')) return deny(res, 'sales.view');
  const id = String(req.params.id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: 'Identificador de contrato no válido.' });
  }
  const record = await queryOne(`
    select id, archivo_firmado as signed_path
    from public.contratos_generados
    where id = $1
    limit 1
  `, [id]);
  if (!record) return res.status(404).json({ error: 'Contrato generado no encontrado.' });
  if (!record.signed_path) return res.status(404).json({ error: 'El contrato firmado todavía no se ha cargado.' });
  const signedPdfUrl = await createContractSignedUrl({ accessToken: req.accessToken, objectPath: record.signed_path, expiresIn: 3600 });
  return res.json({ signedPdfUrl, expiresIn: 3600 });
}

export async function uploadSigned(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  if (!hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  const opportunityId = String(req.params.id || '');
  const contractId = String(req.get('x-contract-id') || '');
  const sentAt = String(req.get('x-contract-sent-at') || '');
  const signedAt = String(req.get('x-contract-signed-at') || '');
  let values;
  try {
    values = JSON.parse(Buffer.from(String(req.get('x-contract-data') || ''), 'base64url').toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'No se recibieron los datos usados para generar este contrato.' });
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const validDate = (value) => !Number.isNaN(Date.parse(value));
  const isDevelopment = Boolean(values?.template_key);
  const parsed = (isDevelopment ? developmentContractInputSchema : contractInputSchema).safeParse(values);
  if (!uuid.test(opportunityId) || !uuid.test(contractId) || !validDate(sentAt) || !validDate(signedAt) || !parsed.success || parsed.data.opportunity_id !== opportunityId) {
    return res.status(400).json({ error: 'Selecciona el contrato y registra fechas válidas de envío y firma.' });
  }
  if (Date.parse(signedAt) < Date.parse(sentAt)) return res.status(400).json({ error: 'La fecha de firma debe ser igual o posterior a la fecha de envío.' });
  const pdf = req.body;
  if (!Buffer.isBuffer(pdf) || pdf.length < 8 || pdf.length > 15 * 1024 * 1024 || pdf.subarray(0, 5).toString() !== '%PDF-') {
    return res.status(400).json({ error: 'Sube un archivo PDF válido de máximo 15 MB.' });
  }
  const opportunity = await queryOne(`select id, fase_comercial, cliente_convertido_id, codigo_proyecto from public.prospectos where id=$1 limit 1`, [opportunityId]);
  if (!opportunity) return res.status(404).json({ error: 'La oportunidad ya no existe.' });
  if (opportunity.fase_comercial !== 'contrato_firmado') return res.status(400).json({ error: 'El contrato firmado solo se puede cargar desde la fase 5 · Contrato.' });
  if (!opportunity.cliente_convertido_id) return res.status(400).json({ error: 'Vincula primero el cliente principal de esta oportunidad.' });
  if (parsed.data.client_id !== opportunity.cliente_convertido_id) return res.status(400).json({ error: 'El cliente del contrato no corresponde al cliente principal de esta oportunidad.' });
  const client = await queryOne('select id, nombre_empresa as company_name from public.clientes where id=$1 limit 1', [parsed.data.client_id]);
  if (!client) return res.status(404).json({ error: 'El cliente del contrato ya no existe.' });
  const service = isDevelopment ? 'Desarrollo Web' : 'Pauta de Redes';
  const signedPath = await uploadSignedContract({
    client,
    accessToken: req.accessToken,
    contractId,
    projectCode: opportunity.codigo_proyecto,
    pdfBuffer: pdf,
    serviceSlug: isDevelopment ? 'desarrollo-web' : 'pauta-de-redes',
  });
  const record = await queryOne(`insert into public.contratos_generados
    (id, cliente_id, prospecto_id, servicio, datos_contrato, archivo_word, archivo_pdf, archivo_firmado, creado_por)
    values ($1, $2, $3, $7, $4::jsonb, null, null, $5, $6)
    on conflict (id) do update set archivo_firmado = excluded.archivo_firmado
    where contratos_generados.cliente_id = excluded.cliente_id
      and contratos_generados.prospecto_id = excluded.prospecto_id
    returning id`,
  [contractId, client.id, opportunityId, JSON.stringify(parsed.data), signedPath, req.user.id || null, service]);
  if (!record) return res.status(409).json({ error: 'Este identificador ya pertenece a otro contrato.' });
  const contractUrl = `/api/contracts/pauta-redes/${contractId}/signed`;
  await updateResource('leads', opportunityId, {
    contract_url: contractUrl,
    contract_sent_at: sentAt,
    contract_signed_at: signedAt,
  }, req.user);
  const signedPdfUrl = await createContractSignedUrl({ accessToken: req.accessToken, objectPath: signedPath, expiresIn: 3600 });
  return res.json({ contract_id: contractId, signed_path: signedPath, contract_url: contractUrl, signedPdfUrl, expiresIn: 3600 });
}

export async function generateDevelopment(req, res) {
  if (!canManageContracts(req)) return deny(res, 'sales.manage');
  if (!hasPermission(req.perms, 'clients.view')) return deny(res, 'clients.view');
  const parsed = developmentContractInputSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Revisa los datos del contrato.', details: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
  }
  const values = parsed.data;
  const client = await queryOne(`select id, nombre_empresa as company_name from public.clientes where id=$1 limit 1`, [values.client_id]);
  if (!client) return res.status(404).json({ error: 'El cliente seleccionado ya no existe.' });
  const opportunity = await queryOne(`select id, fase_comercial, cliente_convertido_id from public.prospectos where id=$1 limit 1`, [values.opportunity_id]);
  if (!opportunity) return res.status(404).json({ error: 'La oportunidad seleccionada ya no existe.' });
  if (opportunity.fase_comercial !== 'contrato_firmado') return res.status(400).json({ error: 'La oportunidad debe permanecer en fase 5 · Contrato para generar el contrato.' });
  if (opportunity.cliente_convertido_id !== client.id) return res.status(400).json({ error: 'El cliente del contrato debe ser el cliente principal vinculado a esta oportunidad.' });
  const template = await downloadDevelopmentContractTemplate(values.template_key, req.accessToken);
  const data = developmentDocxtemplaterData(values);
  const docx = renderDevelopmentContractDocx(template, data);
  const pdf = await convertDocxToPdf(docx);
  const selected = DEVELOPMENT_CONTRACT_TEMPLATES.find((item) => item.key === values.template_key);
  return res.status(201).json({ contract: {
    id: randomUUID(),
    service: 'Desarrollo Web',
    product: selected.product,
    plan: selected.plan,
    client,
    pdfBase64: pdf.toString('base64'),
    docxBase64: docx.toString('base64'),
  } });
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

export async function generate(req, res) {
  const payload = await validatedPayload(req, res);
  if (!payload) return undefined;
  const { docx, pdf } = await renderPdf(req, res, payload);
  return res.status(201).json({
    contract: {
      id: randomUUID(),
      service: 'Pauta de Redes',
      client: payload.client,
      pdfBase64: pdf.toString('base64'),
      docxBase64: docx.toString('base64'),
    },
  });
}
