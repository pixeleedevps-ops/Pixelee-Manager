import ModulePage from '../components/ModulePage';
import { MarketingOverview } from '../components/Overviews';
import { resourceUrl } from '../lib/resourceNavigation';

export default function Marketing() {
  return (
    <ModulePage
      title="Marketing"
      description="Campañas de adquisición y servicios de marketing que Pixelée ejecuta para sus clientes."
      overview={<MarketingOverview />}
      tabs={[
        { id: 'campaigns', label: 'Campañas', group: 'Campañas y métricas', entity: 'campaigns' },
        { id: 'metrics', label: 'Métricas de campaña', group: 'Campañas y métricas', entity: 'campaign_metrics' },
        { id: 'client_services', label: 'Servicios de clientes', group: 'Ejecución para clientes', entity: 'client_service_engagements', defaultFilters: { department: 'Marketing' } },
        { id: 'services', label: 'Catálogo de servicios', group: 'Ejecución para clientes', to: resourceUrl('service_catalog') },
      ]}
    />
  );
}
