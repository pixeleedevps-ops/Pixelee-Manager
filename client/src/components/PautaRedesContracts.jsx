import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, Download, Eye, FileSignature, LoaderCircle, X } from 'lucide-react';
import { get, post, postPdf, put } from '../lib/api';
import { Button, Field, Input, Modal, Select, Spinner } from './ui';
import DevelopmentContracts from './DevelopmentContracts';

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function nowLocal() {
  const now = new Date();
  return `${todayLocal()}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function displayDate(value) {
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(new Date(value));
}

function base64ObjectUrl(value, mimeType) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

function base64UrlJson(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const initialForm = () => ({
  client_id: '', nombre_cliente: '', ciudad_pais_cliente: '', documento_cliente: '', correo_cliente: '', telefono_cliente: '',
  es_empresa: true, nombre_representante: '', documento_representante: '', honorario_numero: '', moneda: 'COP',
  meses_vigencia: '3', forma_pago: 'Mensual anticipado', ciudad_firma: 'Bogotá D.C.', fecha_firma: todayLocal(),
});

function TextField({ label, value, onChange, type = 'text', required = true, ...props }) {
  return <Field label={label} required={required}><Input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} {...props} /></Field>;
}

function PautaRedesContractsFlow({ opportunity, onClose, onCompleted }) {
  const [clients, setClients] = useState([]);
  const [loadingClients, setLoadingClients] = useState(true);
  const [clientError, setClientError] = useState('');
  const [form, setForm] = useState(initialForm);
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [stage, setStage] = useState('form');
  const [busy, setBusy] = useState(false);
  const [finalContract, setFinalContract] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [wordUrl, setWordUrl] = useState('');
  const [signedUploaded, setSignedUploaded] = useState(false);
  const [sentAt, setSentAt] = useState(nowLocal);
  const [signedAt, setSignedAt] = useState(nowLocal);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [linkingClient, setLinkingClient] = useState(false);
  const [contractType, setContractType] = useState('pauta-redes');
  const [linkedClientId, setLinkedClientId] = useState(opportunity?.converted_client_id || '');

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (wordUrl) URL.revokeObjectURL(wordUrl);
  }, [previewUrl, wordUrl]);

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
      .then(async (data) => {
        const items = data.items || [];
        setHistory(items);
        const existing = items.find((item) => item.opportunity_id === opportunity?.id);
        if (existing && !finalContract) {
          try {
            const links = await get(`/contracts/pauta-redes/${existing.id}/links`);
            setFinalContract({ ...existing, ...links });
            const hasSignedFile = Boolean(existing.signed_path);
            setSignedUploaded(hasSignedFile);
            setStage(hasSignedFile ? 'signed' : 'generated');
          } catch (cause) { if (cause.name !== 'AbortError') setError(cause.message); }
        }
      })
      .catch((cause) => { if (cause.name !== 'AbortError') setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadingHistory(false); });
    return () => controller.abort();
  }, [form.client_id]);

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
      honorario_numero: opportunity?.contract_amount ? String(Math.round(Number(opportunity.contract_amount))) : current.honorario_numero,
    }));
    setError('');
    setSuccess('');
    setFinalContract(null);
    setPreviewUrl('');
    setWordUrl('');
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

  const generateContract = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const response = await post('/contracts/pauta-redes/generate', { ...form, opportunity_id: opportunity.id });
      const nextPreviewUrl = base64ObjectUrl(response.contract.pdfBase64, 'application/pdf');
      const nextWordUrl = base64ObjectUrl(response.contract.docxBase64, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      setPreviewUrl(nextPreviewUrl);
      setWordUrl(nextWordUrl);
      setFinalContract(response.contract);
      setStage('generated');
      setSuccess('Vista previa lista. El documento se mantiene en esta sesión; descarga el Word para enviarlo al cliente.');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadSigned = async (event) => {
    event.preventDefault();
    const file = event.currentTarget.elements.signedPdf.files?.[0];
    if (!file || file.type !== 'application/pdf' || file.size > 15 * 1024 * 1024) {
      setError('Selecciona el PDF firmado, de máximo 15 MB.');
      return;
    }
    const sentDate = new Date(sentAt);
    const signedDate = new Date(signedAt);
    if (Number.isNaN(sentDate.getTime()) || Number.isNaN(signedDate.getTime()) || signedDate < sentDate) {
      setError('La fecha de firma debe ser igual o posterior a la fecha de envío.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const uploaded = await postPdf(`/contracts/opportunities/${opportunity.id}/signed`, file, {
      'X-Contract-Id': finalContract.id,
        'X-Contract-Sent-At': sentDate.toISOString(),
        'X-Contract-Signed-At': signedDate.toISOString(),
        'X-Contract-Data': base64UrlJson({ ...form, opportunity_id: opportunity.id }),
      });
      setFinalContract((current) => ({ ...current, id: uploaded.contract_id || current.id, signedPdfUrl: uploaded.signedPdfUrl }));
      setSignedUploaded(true);
      setStage('signed');
      setSuccess('Contrato firmado guardado en la carpeta privada del cliente. Ya puedes avanzar a la fase 6.');
      onCompleted?.();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  };

  const advanceToPhaseSix = async () => {
    setBusy(true);
    setError('');
    try {
      await put(`/resources/leads/${opportunity.id}`, { sales_phase: 'anticipo_confirmado' });
      setStage('complete');
      setSuccess('Contrato firmado registrado y oportunidad movida a la fase 6 · Anticipo y entrega.');
      onCompleted?.();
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
      const link = format === 'signed' ? data.signedPdfUrl : '';
      if (popup) popup.location = link;
      else window.location.assign(link);
    } catch (cause) {
      popup?.close();
      setError(cause.message);
    }
  };

  return (
    <Modal open onClose={onClose} title="Generar contrato · Oportunidad" wide footer={<Button onClick={onClose}>Cerrar</Button>}>
    <section className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-lime-100 p-2.5 text-lime-800"><FileSignature size={21} /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-lime-800">Plantilla comercial</p>
              <h2 className="mt-1 text-xl font-semibold text-slate-900">Contrato de Pauta de Redes</h2>
              <p className="mt-1 max-w-3xl text-sm text-slate-500">Revisa la vista previa y descarga el Word para enviarlo. El archivo solo se guarda en Supabase cuando el cliente lo devuelve firmado.</p>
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
          <>
          {!finalContract && <form className="mt-6 space-y-6" onSubmit={generateContract}>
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
              <p className="text-xs text-slate-400">La vista previa y el Word no se guardan en el servidor.</p>
              <Button type="submit" loading={busy} disabled={!form.client_id || !linkedClientId || totalMinimum > 999_999_999}><Eye size={16} /> Generar y revisar</Button>
            </div>
          </form>}
          </>
        )}
      </div>

      {finalContract && stage !== 'complete' && (
        <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-100 bg-emerald-50 px-5 py-4">
            <div><h3 className="font-semibold text-emerald-900">Revisa y descarga el contrato</h3><p className="mt-1 text-xs text-emerald-700">Esta vista previa no se guarda. Descarga el Word para enviarlo al cliente.</p></div>
            <div className="flex flex-wrap gap-2">
              <a href={wordUrl} download={`Contrato-Pauta-de-Redes-${opportunity.id}.docx`} className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm ring-1 ring-slate-200"><Download size={15} /> Descargar contrato Word</a>
            </div>
          </div>
          {previewUrl && <iframe title="Vista previa del contrato generado" src={previewUrl} className="h-[68vh] min-h-[420px] w-full bg-slate-100" />}
          {stage === 'generated' && !signedUploaded && <form onSubmit={uploadSigned} className="grid gap-4 p-5 sm:grid-cols-2">
            <div className="sm:col-span-2"><h4 className="font-semibold text-slate-900">Cuando el cliente lo devuelva firmado</h4><p className="mt-1 text-sm text-slate-500">Adjunta el PDF firmado. Se guardará en la carpeta privada del cliente.</p></div>
            <TextField label="Fecha de envío al cliente" type="datetime-local" value={sentAt} onChange={setSentAt} />
            <TextField label="Fecha de firma del cliente" type="datetime-local" value={signedAt} onChange={setSignedAt} />
            <Field label="Añadir contrato firmado (PDF)" required><Input name="signedPdf" type="file" accept="application/pdf,.pdf" required /></Field>
            <div className="flex items-end"><Button type="submit" loading={busy}><FileSignature size={15} /> Guardar contrato firmado</Button></div>
          </form>}
        </div>
      )}

      {(stage === 'signed' || stage === 'complete') && finalContract && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
        <div><p className="font-semibold text-emerald-900">Contrato firmado guardado</p><p className="mt-1 text-sm text-emerald-800">{stage === 'complete' ? 'La oportunidad está en fase 6 · Anticipo y entrega.' : 'La oportunidad puede avanzar a fase 6 · Anticipo y entrega.'}</p></div>
        {finalContract.signedPdfUrl && <Button type="button" variant="ghost" className="!text-emerald-900" onClick={() => openHistoryFile({ id: finalContract.id }, 'signed')}><Eye size={15} /> Abrir firmado</Button>}
        {stage === 'signed' && <Button type="button" loading={busy} onClick={advanceToPhaseSix}><ArrowRight size={15} /> Pasar a fase 6</Button>}
      </div>}

      {form.client_id && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">Contratos firmados guardados</h3><p className="mt-1 text-sm text-slate-500">{selectedClient?.company_name || 'Cliente seleccionado'}</p></div>{loadingHistory && <LoaderCircle size={17} className="animate-spin text-slate-400" />}</div>
          {!loadingHistory && history.length === 0 ? <p className="mt-4 text-sm text-slate-500">Todavía no hay contratos firmados guardados para este cliente.</p> : history.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100">
              {history.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div><p className="text-sm font-medium text-slate-800">Contrato firmado · Pauta de Redes</p><p className="mt-0.5 text-xs text-slate-500">Cargado el {displayDate(item.created_at)}</p></div>
                <div className="flex gap-2"><Button type="button" variant="ghost" className="!px-3 !text-slate-600" onClick={() => openHistoryFile(item, 'signed')}><Eye size={15} /> Ver contrato firmado</Button></div>
              </li>)}
            </ul>
          )}
        </div>
      )}

    </section>
    </Modal>
  );
}

export default function PautaRedesContracts({ opportunity, onClose, onCompleted }) {
  const [contractType, setContractType] = useState('');
  if (contractType === 'pauta-redes') return <PautaRedesContractsFlow opportunity={opportunity} onClose={onClose} onCompleted={onCompleted} />;
  if (contractType === 'desarrollo-web') return <DevelopmentContracts opportunity={opportunity} onClose={onClose} onCompleted={onCompleted} />;
  return <Modal open onClose={onClose} title="Generar contrato · Oportunidad" footer={<Button onClick={onClose}>Cerrar</Button>}>
    <div className="space-y-5">
      <p className="text-sm text-slate-600">Selecciona el servicio para cargar su plantilla y los campos correspondientes.</p>
      <Field label="Tipo de contrato" required>
        <Select value={contractType} onChange={(event) => setContractType(event.target.value)} required>
          <option value="">Selecciona un servicio</option>
          <option value="pauta-redes">Pauta de Redes</option>
          <option value="desarrollo-web">Desarrollo Web</option>
        </Select>
      </Field>
      <p className="text-xs text-slate-400">Oportunidad: {opportunity?.company_name || opportunity?.contact_name || opportunity?.id}</p>
    </div>
  </Modal>;
}
