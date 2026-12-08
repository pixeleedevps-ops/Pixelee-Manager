import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import { z } from 'zod';
import { config } from '../config.js';
import { clientStorageFolder } from './clientStorage.js';

const execFileAsync = promisify(execFile);
const BUCKET = 'client-contracts';
const TEMPLATE_BUCKET = 'contract-templates';
const TEMPLATE_PATH = 'pauta-de-redes/Plantilla_Contrato_Pixelee_docxtemplater.docx';
const MAX_TEMPLATE_BYTES = 8 * 1024 * 1024;

function libreOfficeBinary() {
  const configured = process.env.LIBREOFFICE_PATH?.trim();
  if (configured) return configured;
  const fromPath = process.platform === 'win32' ? 'soffice.exe' : 'soffice';
  const candidates = process.platform === 'darwin'
    ? ['/Applications/LibreOffice.app/Contents/MacOS/soffice', '/opt/homebrew/bin/soffice', '/usr/local/bin/soffice']
    : ['/usr/bin/soffice', '/usr/local/bin/soffice', '/opt/libreoffice/program/soffice'];
  return candidates.find((candidate) => existsSync(candidate)) || fromPath;
}

export const contractInputSchema = z.object({
  opportunity_id: z.string().uuid(),
  client_id: z.string().uuid(),
  nombre_cliente: z.string().trim().min(2).max(200),
  ciudad_pais_cliente: z.string().trim().min(2).max(160),
  documento_cliente: z.string().trim().min(3).max(80),
  correo_cliente: z.string().trim().email().max(254),
  telefono_cliente: z.string().trim().min(5).max(60),
  es_empresa: z.boolean(),
  nombre_representante: z.string().trim().max(200).optional().default(''),
  documento_representante: z.string().trim().max(80).optional().default(''),
  honorario_numero: z.coerce.number().int().positive().max(999_999_999),
  moneda: z.enum(['COP', 'USD']),
  meses_vigencia: z.coerce.number().int().min(1).max(120),
  forma_pago: z.string().trim().min(2).max(250),
  ciudad_firma: z.string().trim().min(2).max(100),
  fecha_firma: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).superRefine((values, ctx) => {
  if (values.es_empresa && !values.nombre_representante) {
    ctx.addIssue({ code: 'custom', path: ['nombre_representante'], message: 'Indica el nombre del representante legal.' });
  }
  if (values.es_empresa && !values.documento_representante) {
    ctx.addIssue({ code: 'custom', path: ['documento_representante'], message: 'Indica el documento del representante legal.' });
  }
});

const UNITS = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const TEENS = ['diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve'];
const TENS = ['', '', 'veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function underThousand(value) {
  if (value === 0) return 'cero';
  if (value === 100) return 'cien';
  if (value < 10) return UNITS[value];
  if (value < 20) return TEENS[value - 10];
  if (value < 30) return value === 20 ? 'veinte' : `veinti${UNITS[value - 20]}`;
  if (value < 100) return `${TENS[Math.floor(value / 10)]}${value % 10 ? ` y ${UNITS[value % 10]}` : ''}`;
  return `${HUNDREDS[Math.floor(value / 100)]}${value % 100 ? ` ${underThousand(value % 100)}` : ''}`;
}

function numberToSpanishWords(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 999_999_999) throw new Error('El valor del contrato está fuera del rango admitido.');
  if (value < 1000) return underThousand(value);
  if (value < 1_000_000) {
    const thousands = Math.floor(value / 1000);
    return `${thousands === 1 ? '' : `${underThousand(thousands)} `}mil${value % 1000 ? ` ${underThousand(value % 1000)}` : ''}`;
  }
  const millions = Math.floor(value / 1_000_000);
  return `${millions === 1 ? 'un millón' : `${numberToSpanishWords(millions)} millones`}${value % 1_000_000 ? ` ${numberToSpanishWords(value % 1_000_000)}` : ''}`;
}

function apocopateUno(words) {
  return words
    .replace(/veintiuno$/, 'veintiún')
    .replace(/ y uno$/, ' y un')
    .replace(/ uno$/, ' un')
    .replace(/^uno$/, 'un');
}

function formatMoney(value) {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(value);
}

function formatSpanishDate(value) {
  const date = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new Error('La fecha de firma no es válida.');
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function docxtemplaterData(values) {
  const total = values.honorario_numero * values.meses_vigencia;
  if (!Number.isSafeInteger(total) || total > 999_999_999) {
    const error = new Error('El total mínimo del contrato excede el máximo admitido.');
    error.status = 400;
    throw error;
  }
  const currencyWords = (amount) => {
    if (values.moneda === 'USD') return amount === 1 ? 'dólar estadounidense' : 'dólares estadounidenses';
    return amount === 1 ? 'peso colombiano' : 'pesos colombianos';
  };
  const words = (amount) => `${apocopateUno(numberToSpanishWords(amount))} ${currencyWords(amount)}`.toLocaleUpperCase('es-CO');
  return {
    ...values,
    nombre_representante: values.es_empresa ? values.nombre_representante : '',
    documento_representante: values.es_empresa ? values.documento_representante : '',
    honorario_letras: words(values.honorario_numero),
    honorario_numero: formatMoney(values.honorario_numero),
    total_letras: words(total),
    total_numero: formatMoney(total),
    fecha_firma: formatSpanishDate(values.fecha_firma),
  };
}

function storageObjectUrl(bucket, objectPath, operation = 'object') {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  return `${config.supabaseUrl}/storage/v1/${operation}/${bucket}/${encoded}`;
}

async function storageCall(url, { token, method = 'GET', body, contentType } = {}) {
  if (!config.supabaseUrl || !config.supabaseKey || !token) {
    const error = new Error('Supabase Storage no está configurado para generar el contrato.');
    error.status = 503;
    throw error;
  }
  const headers = { apikey: config.supabaseKey, Authorization: `Bearer ${token}` };
  if (contentType) headers['Content-Type'] = contentType;
  const response = await fetch(url, { method, headers, body });
  if (!response.ok) {
    const error = new Error(response.status === 404
      ? 'No se encontró la plantilla Word en el bucket contract-templates.'
      : 'Supabase Storage no pudo completar la operación del contrato. Verifica las políticas del bucket.');
    error.status = response.status === 404 ? 503 : response.status;
    error.code = `CONTRACT_STORAGE_${response.status}`;
    throw error;
  }
  return response;
}

export async function downloadContractTemplate(accessToken) {
  const response = await storageCall(storageObjectUrl(TEMPLATE_BUCKET, TEMPLATE_PATH, 'object/authenticated'), { token: accessToken });
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_TEMPLATE_BYTES) {
    const error = new Error('La plantilla Word está vacía o excede el tamaño permitido.');
    error.status = 422;
    throw error;
  }
  return buffer;
}

export function renderContractDocx(templateBuffer, data) {
  try {
    const zip = new PizZip(templateBuffer);
    const document = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true });
    document.render(data);
    return document.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' });
  } catch (cause) {
    const error = new Error('No se pudo completar la plantilla. Revisa que todas sus etiquetas estén correctas.');
    error.status = 422;
    error.cause = cause;
    throw error;
  }
}

export async function convertDocxToPdf(docxBuffer) {
  const directory = await mkdtemp(join(tmpdir(), 'pm-pauta-redes-'));
  const profile = join(directory, 'profile');
  const inputPath = join(directory, 'contrato.docx');
  const outputPath = join(directory, 'contrato.pdf');
  try {
    await writeFile(inputPath, docxBuffer, { mode: 0o600 });
    const binary = libreOfficeBinary();
    await execFileAsync(binary, [
      '--headless',
      `-env:UserInstallation=${pathToFileURL(profile).href}`,
      '--convert-to', 'pdf',
      '--outdir', directory,
      inputPath,
    ], {
      timeout: 45_000,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, HOME: directory, TMPDIR: directory },
    });
    const info = await stat(outputPath);
    if (!info.size || info.size > 20 * 1024 * 1024) throw new Error('PDF generado vacío o demasiado grande.');
    return await readFile(outputPath);
  } catch (cause) {
    const error = new Error(cause?.code === 'ENOENT'
      ? 'No se encontró LibreOffice. Instálalo en el servidor o configura LIBREOFFICE_PATH con la ruta completa al ejecutable soffice.'
      : 'No se pudo convertir la plantilla Word a PDF en el servidor.');
    error.status = cause?.code === 'ENOENT' ? 503 : 422;
    error.code = cause?.code || 'CONTRACT_PDF_CONVERSION_FAILED';
    error.cause = cause;
    throw error;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function uploadGeneratedContract({ client, accessToken, docxBuffer, pdfBuffer }) {
  const folder = clientStorageFolder(client);
  const generationId = randomUUID();
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const baseName = `pauta-de-redes-${date}-${generationId}`;
  const files = [
    { ext: 'docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docxBuffer },
    { ext: 'pdf', type: 'application/pdf', buffer: pdfBuffer },
  ];
  const paths = {};
  for (const file of files) {
    const objectPath = `${folder}/${baseName}.${file.ext}`;
    await storageCall(storageObjectUrl(BUCKET, objectPath), {
      token: accessToken,
      method: 'POST',
      body: file.buffer,
      contentType: file.type,
    });
    paths[file.ext] = objectPath;
  }
  return { id: generationId, folder, ...paths };
}

export async function createContractSignedUrl({ accessToken, objectPath, expiresIn = 3600 }) {
  const response = await storageCall(storageObjectUrl(BUCKET, objectPath, 'object/sign'), {
    token: accessToken,
    method: 'POST',
    contentType: 'application/json',
    body: JSON.stringify({ expiresIn }),
  });
  const data = await response.json();
  const signedPath = data.signedURL || data.signedUrl;
  if (typeof signedPath !== 'string' || !signedPath) throw new Error('Supabase no devolvió el enlace temporal del contrato.');
  return signedPath.startsWith('http') ? signedPath : `${config.supabaseUrl}/storage/v1${signedPath}`;
}
