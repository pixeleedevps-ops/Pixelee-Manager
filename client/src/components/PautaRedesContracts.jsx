import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Download, Eye, FileSignature, FileText, LoaderCircle, X } from 'lucide-react';
import { get, post, put } from '../lib/api';
import { Button, Field, Input, Modal, Select, Spinner } from './ui';

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function pdfObjectUrl(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

function displayDate(value) {
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(new Date(value));
}

const initialForm = () => ({
  client_id: '', nombre_cliente: '', ciudad_pais_cliente: '', documento_cliente: '', correo_cliente: '', telefono_cliente: '',
  es_empresa: true, nombre_representante: '', documento_representante: '', honorario_numero: '', moneda: 'COP',
  meses_vigencia: '3', forma_pago: 'Mensual anticipado', ciudad_firma: 'Bogotá D.C.', fecha_firma: todayLocal(),
});

function TextField({ label, value, onChange, type = 'text', required = true, ...props }) {
  return <Field label={label} required={required}><Input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} {...props} /></Field>;
}

export default function PautaRedesContracts({ opportunity, onClose, onCompleted }) {
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(true);
  const [clientError, setClientError] = useState('');
  const [form, setForm] = useState(initialForm);
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [stage, setStage] = useState('form');
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [finalUrl, setFinalUrl] = useState('');
  const [finalContract, setFinalContract] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [linkingClient, setLinkingClient] = useState(false);
  const [contractType, setContractType] = useState('pauta-redes');
  const [linkedClientId, setLinkedClientId] = useState(opportunity?.converted_client_id || '');

  const selectedClient = useMemo(() => clients.find((item) => item.id === form.client_id), [clients, form.client_id]);
  const totalMinimum = useMemo(() => {
    const fee = Number(form.honorario_numero);
    const months = Number(form.meses_vigencia);
    return Number.isSafeInteger(fee) && Number.isSafeInteger(months) ? fee * months : 0;
  }, [form.honorario_numero, form.meses_vigencia]);

  useEffect(() => {
    const controller = new AbortController();
    get('/contracts/pauta-redes/clients', undefined, { signal: controller.signal })
      .then((data) => setClients(data.items || []))
      .catch((cause) => { if (cause.name !== 'AbortError') setClientError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadingClients(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (loadingClients || !opportunity) return;
    if (linkedClientId) {
      const linked = clients.find((item) => item.id === linkedClientId);
      if (linked) selectClient(linked.id);
      else setClientError('El cliente principal vinculado ya no está disponible. Revisa la vinculación de esta oportunidad.');
      return;
    }
  }, [loadingClients, clients, opportunity]);

  useEffect(() => {
    if (!form.client_id) {
      setHistory([]);
      return undefined;
    }
    const controller = new AbortController();
    setLoadingHistory(true);
    get('/contracts/pauta-redes/history', { client_id: form.client_id }, { signal: controller.signal })
      .then((data) => setHistory(data.items || []))
      .catch((cause) => { if (cause.name !== 'AbortError') setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadingHistory(false); });
    return () => controller.abort();
  }, [form.client_id]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => () => { if (finalUrl) URL.revokeObjectURL(finalUrl); }, [finalUrl]);

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const selectClient = (id) => {
    const client = clients.find((item) => item.id === id);
    setForm((current) => ({
      ...current,
      client_id: id,
      nombre_cliente: client?.company_name || '',
      ciudad_pais_cliente: [client?.city, client?.country].filter(Boolean).join(', '),
      documento_cliente: client?.document_number || '',
      correo_cliente: client?.email || '',
      telefono_cliente: client?.phone || '',
      es_empresa: String(client?.client_type || '').toLocaleLowerCase('es-CO') === 'empresa',
      nombre_representante: '',
      documento_representante: '',
    }));
    setError('');
    setSuccess('');
    setFinalContract(null);
    setStage('form');
  };

  const linkSelectedClient = async () => {
    if (!form.client_id || !opportunity?.id) return;
    setLinkingClient(true);
    setError('');
    try {
      await put(`/contracts/opportunities/${opportunity.id}/client`, { client_id: form.client_id });
      setLinkedClientId(form.client_id);
      setSuccess('Cliente existente vinculado a la oportunidad. No se creó una ficha nueva.');
    } catch (cause) { setError(cause.message); }
    finally { setLinkingClient(false); }
  };

  const createPreview = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const response = await post('/contracts/pauta-redes/preview', { ...form, opportunity_id: opportunity.id });
      setPreviewUrl(pdfObjectUrl(response.pdfBase64));
      setStage('preview');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  };

  const generateFinal = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await post('/contracts/pauta-redes/generate', { ...form, opportunity_id: opportunity.id });
      setFinalContract(response.contract);
      setFinalUrl(pdfObjectUrl(response.contract.pdfBase64));
      setPreviewUrl('');
      setStage('generated');
      setSuccess('Contrato generado y guardado en la carpeta privada del cliente.');
      onCompleted?.();
      get('/contracts/pauta-redes/history', { client_id: form.client_id })
        .then((data) => setHistory(data.items || []))
        .catch(() => {});
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  };

  const openHistoryFile = async (item, format = 'pdf') => {
    const popup = window.open('about:blank', '_blank', 'noopener,noreferrer');
    try {
      const data = await get(`/contracts/pauta-redes/${item.id}/links`);
      const link = format === 'docx' ? data.docxUrl : data.pdfUrl;
      if (popup) popup.location = link;
      else window.location.assign(link);
    } catch (cause) {
      popup?.close();
      setError(cause.message);
    }
  };

  const closePreview = () => {
    setStage('form');
    setPreviewUrl('');
  };

  return (
    <Modal open onClose={onClose} title="Generar contrato · Oportunidad" wide footer={stage === 'generated' ? <Button onClick={onClose}>Cerrar</Button> : null}>
    <section className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-lime-100 p-2.5 text-lime-800"><FileSignature size={21} /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-lime-800">Plantilla comercial</p>
              <h2 className="mt-1 text-xl font-semibold text-slate-900">Contrato de Pauta de Redes</h2>
              <p className="mt-1 max-w-3xl text-sm text-slate-500">Completa los datos, revisa el PDF de muestra y confirma antes de guardar el Word y el PDF definitivos en Supabase.</p>
            </div>
          </div>
          <div className="text-right text-xs text-slate-500">Oportunidad: {opportunity?.company_name || opportunity?.contact_name || opportunity?.id}</div>
        </div>

        {clientError && <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{clientError}</div>}
        {error && <div role="alert" className="mt-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>{error}</span><button type="button" aria-label="Cerrar error" onClick={() => setError('')}><X size={15} /></button></div>}
        {success && <div role="status" className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"><BadgeCheck size={17} />{success}</div>}

        {loadingClients ? <div className="mt-8"><Spinner /></div> : clients.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-600">No hay clientes disponibles para generar el contrato. Registra primero el cliente en la plataforma.</div>
        ) : (
          <form className="mt-6 space-y-6" onSubmit={createPreview}>
            <Field label="Tipo de contrato" required>
              <Select value={contractType} onChange={(event) => setContractType(event.target.value)} required>
                <option value="pauta-redes">Pauta de Redes</option>
              </Select>
            </Field>
            {!linkedClientId && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">Esta oportunidad no tiene un cliente principal vinculado.</p>
              <p className="mt-1">Selecciona el cliente existente que corresponde. Se vinculará esta ficha y no se creará un duplicado.</p>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="min-w-64 flex-1"><Field label="Cliente existente" required><Select value={form.client_id} onChange={(event) => selectClient(event.target.value)} required><option value="">Selecciona un cliente</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}{client.document_number ? ` · ${client.document_number}` : ''}</option>)}</Select></Field></div>
                <Button type="button" loading={linkingClient} disabled={!form.client_id || !!linkedClientId} onClick={linkSelectedClient}>Vincular cliente existente</Button>
              </div>
            </div>}
            <div>
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Cliente</h3>
              <Field label="Cliente principal" required>
                <Select value={form.client_id} onChange={(event) => selectClient(event.target.value)} required disabled={!!linkedClientId}>
                  <option value="">Selecciona un cliente</option>
                  {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name}{client.document_number ? ` · ${client.document_number}` : ''}</option>)}
                </Select>
              </Field>
              <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                <TextField label="Nombre o razón social" value={form.nombre_cliente} onChange={(value) => update('nombre_cliente', value)} />
                <TextField label="Ciudad y país del cliente" value={form.ciudad_pais_cliente} onChange={(value) => update('ciudad_pais_cliente', value)} />
                <TextField label="Documento del cliente" value={form.documento_cliente} onChange={(value) => update('documento_cliente', value)} />
                <TextField label="Correo electrónico" type="email" value={form.correo_cliente} onChange={(value) => update('correo_cliente', value)} />
                <TextField label="Teléfono" value={form.telefono_cliente} onChange={(value) => update('telefono_cliente', value)} />
                <Field label="Tipo de cliente" required>
                  <Select value={form.es_empresa ? 'empresa' : 'persona'} onChange={(event) => update('es_empresa', event.target.value === 'empresa')}>
                    <option value="empresa">Empresa</option><option value="persona">Persona natural</option>
                  </Select>
                </Field>
                {form.es_empresa && <>
                  <TextField label="Representante legal" value={form.nombre_representante} onChange={(value) => update('nombre_representante', value)} />
                  <TextField label="Documento del representante legal" value={form.documento_representante} onChange={(value) => update('documento_representante', value)} />
                </>}
              </div>
              {selectedClient && <p className="-mt-1 text-xs text-slate-400">Los datos se precargan del registro seleccionado. Puedes corregirlos para este contrato sin cambiar la ficha del cliente.</p>}
            </div>

            <div className="border-t border-slate-100 pt-5">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Condiciones económicas</h3>
              <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                <TextField label="Honorario mensual" type="number" min="1" step="1" value={form.honorario_numero} onChange={(value) => update('honorario_numero', value)} />
                <Field label="Moneda" required><Select value={form.moneda} onChange={(event) => update('moneda', event.target.value)}><option value="COP">COP · pesos colombianos</option><option value="USD">USD · dólares estadounidenses</option></Select></Field>
                <TextField label="Vigencia mínima (meses)" type="number" min="1" max="120" step="1" value={form.meses_vigencia} onChange={(value) => update('meses_vigencia', value)} />
                <Field label="Total mínimo del contrato" hint="Se calcula como honorario mensual × meses de vigencia.">
                  <Input value={totalMinimum ? new Intl.NumberFormat('es-CO').format(totalMinimum) : '—'} readOnly aria-readonly="true" />
                </Field>
                <TextField label="Forma de pago" value={form.forma_pago} onChange={(value) => update('forma_pago', value)} />
              </div>
              <p className="-mt-1 text-xs text-slate-400">El contrato escribe los valores en números y en palabras para evitar diferencias entre los dos importes.</p>
            </div>

            <div className="border-t border-slate-100 pt-5">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Firma</h3>
              <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                <TextField label="Ciudad de firma" value={form.ciudad_firma} onChange={(value) => update('ciudad_firma', value)} />
                <TextField label="Fecha de firma" type="date" value={form.fecha_firma} onChange={(value) => update('fecha_firma', value)} />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
              <p className="text-xs text-slate-400">La previsualización no guarda archivos. Solo se almacenan después de confirmar.</p>
              <Button type="submit" loading={busy} disabled={!form.client_id || !linkedClientId || totalMinimum > 999_999_999}><Eye size={16} /> Previsualizar contrato</Button>
            </div>
          </form>
        )}
      </div>

      {stage === 'generated' && finalContract && (
        <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-100 bg-emerald-50 px-5 py-4">
            <div><h3 className="font-semibold text-emerald-900">Contrato creado exitosamente</h3><p className="mt-1 text-xs text-emerald-700">Se guardaron el PDF y el Word en {finalContract.pdf.path.split('/')[0]}. Los enlaces temporales duran una hora.</p></div>
            <div className="flex flex-wrap gap-2">
              <a href={finalContract.pdf.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-slate-200"><FileText size={15} /> Abrir PDF</a>
              <a href={finalContract.docx.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-slate-200"><Download size={15} /> Descargar Word</a>
            </div>
          </div>
          <iframe title="Previsualización del contrato definitivo" src={finalUrl} className="h-[72vh] min-h-[500px] w-full bg-slate-100" />
        </div>
      )}

      {form.client_id && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">Contratos guardados del cliente</h3><p className="mt-1 text-sm text-slate-500">{selectedClient?.company_name || 'Cliente seleccionado'}</p></div>{loadingHistory && <LoaderCircle size={17} className="animate-spin text-slate-400" />}</div>
          {!loadingHistory && history.length === 0 ? <p className="mt-4 text-sm text-slate-500">Todavía no hay contratos de Pauta de Redes para este cliente.</p> : history.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100">
              {history.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div><p className="text-sm font-medium text-slate-800">Contrato de Pauta de Redes</p><p className="mt-0.5 text-xs text-slate-500">Generado el {displayDate(item.created_at)}</p></div>
                <div className="flex gap-2"><Button type="button" variant="ghost" className="!px-3 !text-slate-600" onClick={() => openHistoryFile(item, 'pdf')}><Eye size={15} /> Ver PDF</Button><Button type="button" variant="ghost" className="!px-3 !text-slate-600" onClick={() => openHistoryFile(item, 'docx')}><Download size={15} /> Word</Button></div>
              </li>)}
            </ul>
          )}
        </div>
      )}

      <Modal open={stage === 'preview'} onClose={closePreview} title="Previsualización del contrato de Pauta de Redes" wide footer={<><Button type="button" variant="ghost" className="!text-slate-600" onClick={closePreview}>Volver al formulario</Button><Button type="button" loading={busy} onClick={generateFinal}><FileSignature size={15} /> Confirmar y generar contrato</Button></>}>
        <div className="mb-3 flex items-start justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2.5 text-xs text-amber-800"><span>Revisa nombres, documentos, importes y fechas. La plantilla definitiva todavía no se ha guardado en Supabase.</span><button type="button" aria-label="Cerrar previsualización" onClick={closePreview}><X size={15} /></button></div>
        {error && <div role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <iframe title="Previsualización del contrato" src={previewUrl} className="h-[68vh] min-h-[420px] w-full rounded-lg bg-slate-100" />
      </Modal>
    </section>
    </Modal>
  );
}
