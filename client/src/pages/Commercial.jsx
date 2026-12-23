import ModulePage from '../components/ModulePage';
import SalesOverview from './SalesOverview';
import OperatingProjects from './OperatingProjects';
import CommercialBoard from '../components/CommercialBoard';

export default function Commercial() {
  const tabs = [
    { id: 'pipeline', label: 'Oportunidades', group: 'Proceso comercial', render: () => <CommercialBoard /> },
    { id: 'followups', label: 'Seguimientos', group: 'Proceso comercial', entity: 'follow_ups' },
    { id: 'operating', label: 'Proyectos en operación', group: 'Operación', render: () => <OperatingProjects /> },
    { id: 'quotes', label: 'Documentos creados', group: 'Documentos comerciales', entity: 'quotes', allowCreate: false, allowEdit: false, allowDelete: false },
    { id: 'quote_items', label: 'Ítems de cotización', group: 'Documentos comerciales', entity: 'quote_items', allowCreate: false, allowEdit: false, allowDelete: false },
  ];

  return <ModulePage title="Comercial" description="Gestiona oportunidades por fase y entrega los proyectos al área responsable cuando se confirma el anticipo." overview={<SalesOverview />} tabs={tabs} defaultTab="pipeline" />;
}
