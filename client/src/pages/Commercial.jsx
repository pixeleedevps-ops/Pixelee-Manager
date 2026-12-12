import ModulePage from '../components/ModulePage';
import SalesOverview from './SalesOverview';
import OperatingProjects from './OperatingProjects';

const phases = [
  { id: 'fase-1', phase: 'prospecto_recibido', label: '1 · Nuevo prospecto', allowCreate: true, visibleFields: ['project_code', 'company_name', 'contact_name', 'email', 'phone', 'source', 'interest', 'assigned_to', 'notes'] },
  { id: 'fase-2', phase: 'contacto_calificacion', label: '2 · Contacto y reunión', visibleFields: ['project_code', 'sales_phase', 'approximate_budget', 'estimated_timeline', 'decision_maker', 'meeting_date', 'meeting_summary', 'notes'] },
  { id: 'fase-3', phase: 'alcance_definido', label: '3 · Cotización', visibleFields: ['project_code', 'sales_phase', 'notes'] },
  { id: 'fase-4', phase: 'propuesta_aprobada', label: '4 · Propuesta aceptada', visibleFields: ['project_code', 'sales_phase', 'notes'] },
  { id: 'fase-5', phase: 'contrato_firmado', label: '5 · Contrato', visibleFields: ['project_code', 'sales_phase', 'status', 'loss_reason', 'contract_amount', 'contract_url', 'contract_sent_at', 'contract_signed_at', 'notes'], generateContract: true },
  { id: 'fase-6', phase: 'anticipo_confirmado', label: '6 · Anticipo y entrega', visibleFields: ['project_code', 'sales_phase', 'destination_areas', 'agreed_scope', 'deposit_percentage', 'deposit_received', 'deposit_confirmed_at', 'deposit_receipt_url', 'notes'], completeHandoff: true, defaultFilters: { handed_off_at: '__null__' } },
];

export default function Commercial() {
  const tabs = [
    ...phases.map(({ id, phase, label, visibleFields, allowCreate }) => ({
      id, label, group: 'Fases comerciales', entity: 'leads', display: 'table',
      defaultFilters: { sales_phase: phase, ...(phases.find((item) => item.id === id)?.defaultFilters || {}) }, visibleFields, allowCreate: !!allowCreate, generateContract: !!phases.find((item) => item.id === id)?.generateContract, completeHandoff: !!phases.find((item) => item.id === id)?.completeHandoff,
    })),
    { id: 'opportunities', label: 'Todas las oportunidades', group: 'Oportunidades', entity: 'leads', display: 'table',
      visibleFields: ['project_code', 'company_name', 'contact_name', 'email', 'phone', 'interest', 'sales_phase', 'status', 'converted_client_id', 'assigned_to', 'notes'], allowCreate: false },
    { id: 'operating', label: 'Proyectos en operación', group: 'Operación', render: () => <OperatingProjects /> },
    { id: 'quotes', label: 'Documentos creados', group: 'Documentos comerciales', entity: 'quotes', allowCreate: false, allowEdit: false, allowDelete: false },
    { id: 'quote_items', label: 'Ítems de cotización', group: 'Documentos comerciales', entity: 'quote_items', allowCreate: false, allowEdit: false, allowDelete: false },
  ];

  return <ModulePage title="Comercial" description="Crea cada cliente aquí y avanza su oportunidad por las seis fases. El equipo recibe el trabajo después de confirmar el anticipo." overview={<SalesOverview />} tabs={tabs} defaultTab="fase-1" />;
}
