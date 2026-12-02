import ResourcePage from '../components/ResourcePage';

export default function ClientServices() {
  return <div className="space-y-4"><header><h1 className="text-2xl font-bold text-slate-900">Servicios de clientes</h1><p className="mt-1 text-sm text-slate-500">Trabajo vendido y entregado a Marketing, Desarrollo u Operaciones.</p></header><ResourcePage entity="client_service_engagements" compact /></div>;
}
