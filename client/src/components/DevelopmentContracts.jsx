import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, Download, Eye, FileSignature } from 'lucide-react';
import { get, post, postPdf, put } from '../lib/api';
import { Button, Field, Input, Modal, Select, Spinner } from './ui';

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const nowLocal = () => `${today()}T${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
const objectUrl = (base64, type) => {
  const raw = atob(base64); const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type }));
};
const base64UrlJson = (value) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};
const emptyForm = (opportunity) => ({
  client_id: opportunity?.converted_client_id || '',
  nombre_cliente: '', documento_cliente: '',
  es_empresa: true, nombre_representante: '', documento_representante: '', template_key: '',
  valor_total: opportunity?.contract_amount ? String(Math.round(Number(opportunity.contract_amount))) : '',
  addons_contratados: 'No aplica', fecha_firma: today(),
});

function TextField({ label, value, onChange, type = 'text', required = true, ...props }) {
  return <Field label={label} required={required}><Input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} {...props} /></Field>;
}

export default function DevelopmentContracts({ opportunity, onClose, onCompleted }) {
  const [clients, setClients] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState(() => emptyForm(opportunity));
  const [linkedClientId, setLinkedClientId] = useState(opportunity?.converted_client_id || '');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [contract, setContract] = useState(null);
  const [pdfUrl, setPdfUrl] = useState('');
  const [docxUrl, setDocxUrl] = useState('');
  const [sentAt, setSentAt] = useState(nowLocal);
  const [signedAt, setSignedAt] = useState(nowLocal);
  const [signedUrl, setSignedUrl] = useState('');
  const [linking, setLinking] = useState(false);

  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); if (docxUrl) URL.revokeObjectURL(docxUrl); }, [pdfUrl, docxUrl]);
  useEffect(() => {
    Promise.all([get('/contracts/pauta-redes/clients'), get('/contracts/development/templates')])
      .then(([clientData, templateData]) => {
        const items = clientData.items || [];
        setClients(items); setTemplates(templateData.items || []);
        const selected = items.find((item) => item.id === linkedClientId);
        if (selected) fillClient(selected);
      })
      .catch((cause) => setError(cause.message))
      .finally(() => setLoading(false));
  }, []);

  const products = useMemo(() => [...new Set(templates.map((template) => template.product))], [templates]);
  const selectedTemplate = templates.find((item) => item.key === form.template_key);
  const selectedClient = clients.find((item) => item.id === form.client_id);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function fillClient(client) {
    setForm((current) => ({ ...current,
      client_id: client.id, nombre_cliente: client.company_name || '',
      documento_cliente: client.document_number || '',
      es_empresa: String(client.client_type || '').toLocaleLowerCase('es-CO') === 'empresa',
      nombre_representante: '', documento_representante: '',
    }));
    setError(''); setMessage('');
  }

  async function linkClient() {
    setLinking(true); setError('');
    try {
      await put(`/contracts/opportunities/${opportunity.id}/client`, { client_id: form.client_id });
      setLinkedClientId(form.client_id); setMessage('Cliente existente vinculado. No se creó una ficha duplicada.');
    } catch (cause) { setError(cause.message); } finally { setLinking(false); }
  }

  async function generate(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const response = await post('/contracts/development/generate', { ...form, opportunity_id: opportunity.id });
      setContract(response.contract);
      setPdfUrl(objectUrl(response.contract.pdfBase64, 'application/pdf'));
      setDocxUrl(objectUrl(response.contract.docxBase64, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
      setMessage('Vista previa lista. No se guardó ningún archivo ni registro definitivo.');
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  }

  async function uploadSigned(event) {
    event.preventDefault();
    const file = event.currentTarget.elements.signedPdf.files?.[0];
    const sent = new Date(sentAt); const signed = new Date(signedAt);
    if (!file || file.type !== 'application/pdf' || file.size > 15 * 1024 * 1024) return setError('Selecciona el PDF firmado, de máximo 15 MB.');
    if (Number.isNaN(sent.getTime()) || Number.isNaN(signed.getTime()) || signed < sent) return setError('La fecha de firma debe ser igual o posterior a la fecha de envío.');
    setBusy(true); setError('');
    try {
      const uploaded = await postPdf(`/contracts/opportunities/${opportunity.id}/signed`, file, {
        'X-Contract-Id': contract.id,
        'X-Contract-Sent-At': sent.toISOString(),
        'X-Contract-Signed-At': signed.toISOString(),
        'X-Contract-Data': base64UrlJson({ ...form, opportunity_id: opportunity.id }),
      });
      setSignedUrl(uploaded.signedPdfUrl); setMessage('Contrato firmado guardado en la carpeta privada del cliente. Ya puedes avanzar a la fase 6.'); onCompleted?.();
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  }

  async function advance() {
    setBusy(true); setError('');
    try { await put(`/resources/leads/${opportunity.id}`, { sales_phase: 'anticipo_confirmado' }); setMessage('Oportunidad movida a la fase 6 · Anticipo y entrega.'); onCompleted?.(); }
    catch (cause) { setError(cause.message); } finally { setBusy(false); }
  }

  return <Modal open onClose={onClose} title="Contrato de desarrollo web" wide footer={<Button onClick={onClose}>Cerrar</Button>}>
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">Oportunidad: <strong>{opportunity?.company_name || opportunity?.contact_name || opportunity?.id}</strong>. La vista previa y el Word se generan en memoria; solo el PDF firmado se guarda en Supabase.</div>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
      {loading ? <Spinner /> : !contract ? <form onSubmit={generate} className="space-y-5">
        {!linkedClientId && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Falta vincular el cliente principal.</p><p>Elige el registro existente correspondiente; no se creará un cliente nuevo.</p>
          <div className="mt-3 flex flex-wrap items-end gap-3"><div className="min-w-64 flex-1"><Field label="Cliente existente" required><Select value={form.client_id} onChange={(e) => fillClient(clients.find((item) => item.id === e.target.value))} required><option value="">Selecciona un cliente</option>{clients.map((item) => <option key={item.id} value={item.id}>{item.company_name}{item.document_number ? ` · ${item.document_number}` : ''}</option>)}</Select></Field></div><Button type="button" loading={linking} disabled={!form.client_id} onClick={linkClient}>Vincular cliente existente</Button></div>
        </div>}
        <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Tipo de contrato" required><Select value="desarrollo-web" disabled><option value="desarrollo-web">Desarrollo Web</option></Select></Field>
          <Field label="Producto" required><Select value={selectedTemplate?.product || ''} onChange={(e) => set('template_key', templates.find((item) => item.product === e.target.value)?.key || '')} required><option value="">Selecciona el producto</option>{products.map((item) => <option key={item}>{item}</option>)}</Select></Field>
          <Field label="Plan" required><Select value={form.template_key} onChange={(e) => set('template_key', e.target.value)} required><option value="">Selecciona el plan</option>{templates.filter((item) => item.product === selectedTemplate?.product || (!selectedTemplate && item.product === products[0])).map((item) => <option key={item.key} value={item.key}>{item.plan}</option>)}</Select></Field>
          <Field label="Cliente principal" required><Select value={form.client_id} onChange={(e) => fillClient(clients.find((item) => item.id === e.target.value))} required disabled={!!linkedClientId}><option value="">Selecciona un cliente</option>{clients.map((item) => <option key={item.id} value={item.id}>{item.company_name}</option>)}</Select></Field>
          <TextField label="Nombre o razón social" value={form.nombre_cliente} onChange={(v) => set('nombre_cliente', v)} />
          <TextField label="Documento / NIT" value={form.documento_cliente} onChange={(v) => set('documento_cliente', v)} />
          <Field label="Tipo de cliente" required><Select value={form.es_empresa ? 'empresa' : 'persona'} onChange={(e) => set('es_empresa', e.target.value === 'empresa')}><option value="empresa">Empresa</option><option value="persona">Persona natural</option></Select></Field>
          {form.es_empresa && <><TextField label="Representante legal" value={form.nombre_representante} onChange={(v) => set('nombre_representante', v)} /><TextField label="Documento del representante legal" value={form.documento_representante} onChange={(v) => set('documento_representante', v)} /></>}
          <TextField label="Valor total (COP)" type="number" min="1" step="1" value={form.valor_total} onChange={(v) => set('valor_total', v)} />
          <TextField label="Adicionales contratados" required={false} value={form.addons_contratados} onChange={(v) => set('addons_contratados', v)} />
          <TextField label="Fecha de firma" type="date" value={form.fecha_firma} onChange={(v) => set('fecha_firma', v)} />
        </div>
        {selectedClient && <p className="text-xs text-slate-400">Datos precargados del cliente. Los cambios aplican solo al contrato.</p>}
        <div className="flex justify-end border-t border-slate-100 pt-4"><Button type="submit" loading={busy} disabled={!linkedClientId || !form.template_key}><Eye size={15} /> Generar vista previa</Button></div>
      </form> : <div className="overflow-hidden rounded-xl border border-emerald-200">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50 p-4"><div><p className="font-semibold text-emerald-900">{contract.product} · {contract.plan}</p><p className="text-sm text-emerald-700">Revisa el PDF y descarga el Word para enviarlo.</p></div><a href={docxUrl} download={`Contrato-${contract.product}-${contract.plan}-${opportunity.id}.docx`} className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-200"><Download size={15} /> Descargar contrato Word</a></div>
        <iframe title="Vista previa del contrato de desarrollo" src={pdfUrl} className="h-[62vh] min-h-[400px] w-full bg-slate-100" />
        {!signedUrl ? <form onSubmit={uploadSigned} className="grid gap-4 p-4 sm:grid-cols-2"><div className="sm:col-span-2"><p className="font-semibold text-slate-900">Cuando el cliente lo devuelva firmado</p></div><TextField label="Fecha de envío al cliente" type="datetime-local" value={sentAt} onChange={setSentAt} /><TextField label="Fecha de firma del cliente" type="datetime-local" value={signedAt} onChange={setSignedAt} /><Field label="Añadir contrato firmado (PDF)" required><Input name="signedPdf" type="file" accept="application/pdf,.pdf" required /></Field><div className="flex items-end"><Button type="submit" loading={busy}><FileSignature size={15} /> Guardar contrato firmado</Button></div></form> : <div className="flex flex-wrap items-center justify-between gap-3 p-4"><a href={signedUrl} target="_blank" rel="noreferrer" className="text-sm font-medium text-emerald-800">Ver contrato firmado</a><Button loading={busy} onClick={advance}><ArrowRight size={15} /> Pasar a fase 6</Button></div>}
      </div>}
    </div>
  </Modal>;
}
