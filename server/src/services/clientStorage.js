import { config } from '../config.js';

const CLIENT_CONTRACTS_BUCKET = 'client-contracts';
const CLIENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function clientStorageFolder(client) {
  if (!client?.id || !CLIENT_ID_RE.test(String(client.id))) {
    throw new Error('El cliente no tiene un identificador válido para crear su carpeta.');
  }
  const slug = String(client.company_name || 'cliente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || 'cliente';
  return `${slug}-${String(client.id).toLowerCase()}`;
}

/**
 * Storage folders are object-key prefixes. The empty `.folder` marker gives
 * each newly-created client a visible prefix without fabricating a contract.
 * The browser only receives the user's JWT and the publishable key.
 */
export async function ensureClientStorageFolder(client, accessToken) {
  if (!config.supabaseUrl || !config.supabaseKey || !accessToken) {
    const error = new Error('No se pudo preparar la carpeta de contratos en Storage.');
    error.code = 'STORAGE_NOT_CONFIGURED';
    throw error;
  }

  const folder = clientStorageFolder(client);
  const objectPath = `${folder}/.folder`;
  const url = `${config.supabaseUrl}/storage/v1/object/${CLIENT_CONTRACTS_BUCKET}/${objectPath
    .split('/').map(encodeURIComponent).join('/')}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: config.supabaseKey,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/pdf',
      'Cache-Control': 'max-age=3600',
      'x-upsert': 'true',
    },
    body: new Uint8Array(0),
  });

  if (!response.ok) {
    const error = new Error('No se pudo preparar la carpeta de contratos en Storage.');
    error.code = `STORAGE_HTTP_${response.status}`;
    throw error;
  }

  return { folder, objectPath };
}
