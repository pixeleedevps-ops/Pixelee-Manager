import { useSearchParams } from 'react-router-dom';
import ResourcePage from '../components/ResourcePage';

export default function ClientServices() {
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultFilters = Object.fromEntries([...searchParams.entries()]
    .filter(([key]) => key.startsWith('filter_'))
    .map(([key, value]) => [key.slice('filter_'.length), value]));
  const clearCreateSignal = () => setSearchParams((previous) => {
    previous.delete('create');
    return previous;
  }, { replace: true });
  return <div className="space-y-4"><header><h1 className="text-2xl font-bold text-slate-900">Servicios de clientes</h1><p className="mt-1 text-sm text-slate-500">Trabajo vendido y entregado a Marketing, Desarrollo u Operaciones.</p></header><ResourcePage entity="client_service_engagements" compact defaultFilters={defaultFilters}
    autoCreate={searchParams.get('create') === 'client_service_engagements'} onAutoCreateHandled={clearCreateSignal} /></div>;
}
