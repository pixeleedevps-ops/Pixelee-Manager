import ModulePage from '../components/ModulePage';
import { AccountingOverview } from '../components/Overviews';

export default function Accounting() {
  return (
    <ModulePage
      title="Contabilidad"
      description="Sigue lo contratado, lo cobrado y lo gastado; registra cada movimiento una sola vez y consulta su impacto por cliente y proyecto."
      overview={<AccountingOverview />}
      defaultTab="overview"
      tabs={[
        { id: 'invoices', label: 'Facturas emitidas', group: 'Ingresos', entity: 'invoices' },
        { id: 'payments', label: 'Recaudos recibidos', group: 'Ingresos', entity: 'payments' },
        { id: 'contracts', label: 'Contratos', group: 'Ingresos', entity: 'contracts' },
        { id: 'expenses', label: 'Gastos operativos', group: 'Egresos', entity: 'expenses' },
        { id: 'project_costs', label: 'Costos directos de proyecto', group: 'Egresos', entity: 'project_costs' },
        { id: 'extra_expenses', label: 'Otros egresos (registros anteriores)', group: 'Egresos', entity: 'extra_expenses', allowCreate: false, allowEdit: false, allowDelete: false },
        { id: 'bonuses', label: 'Bonificaciones', group: 'Administración', entity: 'bonuses' },
        { id: 'distributions', label: 'Distribución de utilidades', group: 'Administración', entity: 'profit_distributions' },
        { id: 'items', label: 'Participaciones', group: 'Administración', entity: 'profit_distribution_items' },
        { id: 'withdrawals', label: 'Retiros', group: 'Administración', entity: 'withdrawals' },
      ]}
    />
  );
}
