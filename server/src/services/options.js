/** Fuentes reales para los selectores de claves foráneas del frontend. */
export const OPTION_SOURCES = {
  client_id: { table: 'clients', label: 'company_name', module: 'Clientes' },
  converted_client_id: { table: 'clients', label: 'company_name', module: 'Clientes' },
  project_id: { table: 'projects', label: 'project_name', module: 'Desarrollo' },
  profile_id: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  assigned_to: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  responsible_id: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  created_by: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  registered_by: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  uploaded_by: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  reviewed_by: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  reported_by: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  user_id: { table: 'profiles', label: 'full_name', module: 'Configuración' },
  service_id: { table: 'service_catalog', label: 'name', module: 'Configuración' },
  interest: { table: 'service_catalog', label: 'name', module: 'Comercial' },
  lead_id: { table: 'leads', label: 'contact_name', module: 'Marketing' },
  accepted_quote_id: { table: 'quotes', label: 'quote_number', module: 'Comercial' },
  quote_id: { table: 'quotes', label: 'quote_number', module: 'Contabilidad' },
  campaign_id: { table: 'campaigns', label: 'name', module: 'Marketing' },
  domain_id: { table: 'domains', label: 'domain_name', module: 'Operaciones' },
  hosting_account_id: { table: 'hosting_accounts', label: 'account_name', module: 'Operaciones' },
  website_id: { table: 'websites', label: 'site_name', module: 'Operaciones' },
  task_id: { table: 'tasks', label: 'title', module: 'Desarrollo' },
  ticket_id: { table: 'tickets', label: 'subject', module: 'Operaciones' },
  expense_id: { table: 'expenses', label: 'description', module: 'Contabilidad' },
  distribution_id: { table: 'profit_distributions', label: 'period_start', module: 'Gerencia' },
  distribution_item_id: { table: 'profit_distribution_items', label: 'amount', module: 'Gerencia' },
};

import { query, TABLE_NAMES, COLUMN_NAMES } from '../db.js';

/** Devuelve {id, label} de todas las fuentes, limitado a 500 por tabla. */
export async function getAllOptions(requestedKeys = [], { leadId, clientId } = {}) {
  const out = {};
  const sources = requestedKeys.length
    ? Object.entries(OPTION_SOURCES).filter(([key]) => requestedKeys.includes(key))
    : Object.entries(OPTION_SOURCES);
  const jobs = sources.map(async ([key, src]) => {
    try {
      if (key === 'interest') {
        const table = TABLE_NAMES[src.table] || src.table;
        const nameColumn = COLUMN_NAMES[src.table]?.[src.label] || src.label;
        const activeColumn = COLUMN_NAMES[src.table]?.is_active || 'is_active';
        const rows = await query(
          `select distinct ${nameColumn}::text as label from public.${table} where ${activeColumn}=true and ${nameColumn} is not null order by ${nameColumn} asc limit 500`
        );
        out[key] = rows.map((row, index) => ({ id: String(index), label: row.label }));
        return;
      }
      if (key === 'accepted_quote_id') {
        if (!leadId) { out[key] = []; return; }
        const quoteTable = TABLE_NAMES.quotes || 'quotes';
        const quoteLead = COLUMN_NAMES.quotes?.lead_id || 'lead_id';
        const quoteStatus = COLUMN_NAMES.quotes?.status || 'status';
        const quoteNumber = COLUMN_NAMES.quotes?.quote_number || 'quote_number';
        const rows = await query(
          `select id, ${quoteNumber}::text as label from public.${quoteTable} where ${quoteLead}=$1 and ${quoteStatus}='aceptada' order by ${quoteNumber} asc limit 500`,
          [leadId]
        );
        out[key] = rows.map((r) => ({ id: r.id, label: r.label || String(r.id).slice(0, 8) }));
        return;
      }
      if (key === 'lead_id' && clientId) {
        const leadTable = TABLE_NAMES.leads || 'leads';
        const leadClient = COLUMN_NAMES.leads?.converted_client_id || 'converted_client_id';
        const leadCode = COLUMN_NAMES.leads?.project_code || 'project_code';
        const leadCompany = COLUMN_NAMES.leads?.company_name || 'company_name';
        const leadContact = COLUMN_NAMES.leads?.contact_name || 'contact_name';
        const leadCreated = COLUMN_NAMES.leads?.created_at || 'created_at';
        const rows = await query(
          `select id, ${leadCode}::text as code, ${leadCompany}::text as company, ${leadContact}::text as contact
           from public.${leadTable} where ${leadClient}=$1
           order by ${leadCreated} desc limit 500`,
          [clientId]
        );
        out[key] = rows.map((row) => ({
          id: row.id,
          label: [row.code, row.company, row.contact].filter(Boolean).join(' · ') || String(row.id).slice(0, 8),
        }));
        return;
      }
      const rows = await query(
        `select id, ${(COLUMN_NAMES[src.table]?.[src.label] || src.label)}::text as label from public.${TABLE_NAMES[src.table] || src.table} order by ${(COLUMN_NAMES[src.table]?.[src.label] || src.label)} asc limit 500`
      );
      out[key] = rows.map((r) => ({ id: r.id, label: r.label || String(r.id).slice(0, 8) }));
    } catch {
      out[key] = [];
    }
  });
  await Promise.all(jobs);
  return out;
}
