import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Users, FolderKanban, Receipt, CornerDownLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { get } from '../lib/api';
import { resourceUrl } from '../lib/resourceNavigation';
import { Button, Input, Modal } from './ui';

const SOURCES = [
  { entity: 'clients', perm: 'clients.view', icon: Users, type: 'Cliente', label: (row) => row.company_name || row.full_name || row.code, description: (row) => [row.document_number, row.email, row.city].filter(Boolean).join(' · ') },
  { entity: 'projects', perm: 'projects.view', icon: FolderKanban, type: 'Proyecto', label: (row) => row.project_name || row.code, description: (row) => [row.project_code || row.code, row.client_id].filter(Boolean).join(' · ') },
  { entity: 'invoices', perm: 'accounting.view', icon: Receipt, type: 'Factura', label: (row) => row.invoice_number || row.code, description: (row) => [row.client_id, row.project_id, row.status].filter(Boolean).join(' · ') },
];

export default function GlobalSearch() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 50); }, [open]);

  const search = async (event) => {
    event?.preventDefault();
    const query = term.trim();
    if (query.length < 2) { setError('Escribe al menos dos caracteres.'); return; }
    setLoading(true); setError(''); setResults([]);
    try {
      const accessible = SOURCES.filter((source) => can(source.perm));
      const batches = await Promise.all(accessible.map(async (source) => {
        const response = await get(`/resources/${source.entity}`, { q: query, page: 1, pageSize: 6 });
        return (response.items || []).map((row) => ({ ...source, row, title: source.label(row), subtitle: source.description(row) }));
      }));
      setResults(batches.flat());
      if (!batches.flat().length) setError('No encontramos coincidencias con los permisos de tu perfil.');
    } catch (err) { setError(err.message || 'No se pudo completar la búsqueda.'); }
    finally { setLoading(false); }
  };

  const openResult = (result) => {
    const base = resourceUrl(result.entity);
    if (!base || !result.row.id) return;
    setOpen(false);
    setTerm('');
    setResults([]);
    navigate(`${base}&open=${encodeURIComponent(result.row.id)}`);
  };

  return <>
    <Button variant="secondary" aria-label="Buscar (Ctrl+K)" title="Buscar (Ctrl+K)" className="!px-3" onClick={() => setOpen(true)}><Search size={16} /><span className="hidden sm:inline">Buscar</span><kbd className="hidden rounded border border-slate-200 px-1 text-[10px] text-slate-500 lg:inline">Ctrl K</kbd></Button>
    <Modal open={open} onClose={() => { setOpen(false); setError(''); }} title="Buscar registros" wide>
      <form onSubmit={search} className="flex gap-2">
        <Input ref={input} aria-label="Buscar cliente, proyecto o factura" placeholder="Cliente, proyecto o número de factura…" value={term} onChange={(event) => setTerm(event.target.value)} />
        <Button type="submit" loading={loading}><Search size={15} /> Buscar</Button>
      </form>
      {error && <p role="status" className="mt-3 text-sm text-slate-600">{error}</p>}
      {results.length > 0 && <ul className="mt-4 max-h-[60vh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">{results.map((result) => {
        const Icon = result.icon;
        return <li key={`${result.entity}-${result.row.id}`}><button type="button" onClick={() => openResult(result)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5170ff]"><span className="rounded-lg bg-slate-100 p-2 text-slate-600"><Icon size={16} /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{result.title}</span><span className="block truncate text-xs text-slate-500">{result.type}{result.subtitle ? ` · ${result.subtitle}` : ''}</span></span><CornerDownLeft size={15} className="text-slate-400" /></button></li>;
      })}</ul>}
    </Modal>
  </>;
}
