import { mapDbError } from '../db.js';

/** Envuelve controladores async para propagar errores a errorMiddleware. */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function errorMiddleware(err, req, res, _next) {
  const mapped = mapDbError(err);
  const status = mapped.status || 500;
  const authRequest = req.path.startsWith('/api/auth/');
  if (authRequest) {
    if (status >= 500) {
      const code = typeof err.code === 'string' && /^[A-Z0-9_]+$/.test(err.code) ? err.code : 'UNCLASSIFIED';
      const kind = typeof err.name === 'string' && /^[A-Za-z]+$/.test(err.name) ? err.name : 'Error';
      console.error('[server] auth request failed', { requestId: req.requestId, method: req.method, path: req.path, status, kind, code });
      const requestId = req.requestId || `auth-${Date.now().toString(36)}`;
      const message = code === 'AUTH_PROFILE_DB_CONNECTION_TIMEOUT'
        ? 'Supabase aceptó las credenciales, pero la API agotó el tiempo al conectar con Postgres para cargar el perfil. Revisa DATABASE_URL y el Session Pooler (puerto 5432).'
        : code === 'AUTH_PROFILE_DB_QUERY_FAILED'
          ? 'Supabase aceptó las credenciales, pero la API no pudo consultar public.perfiles en Postgres.'
          : 'El servicio de acceso no está disponible temporalmente. Intenta de nuevo en unos minutos.';
      return res.status(503).json({ error: message, code, requestId });
    }
    return res.status(401).json({ error: 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.' });
  }
  if (status >= 500) {
    // Do not return stack traces, SQL, submitted bodies, tokens or raw upstream details.
    const code = typeof err.code === 'string' && /^[A-Z0-9_]+$/.test(err.code) ? err.code : 'UNCLASSIFIED';
    const kind = typeof err.name === 'string' && /^[A-Za-z]+$/.test(err.name) ? err.name : 'Error';
    console.error('[server] internal error', { requestId: req.requestId, method: req.method, path: req.route?.path || req.path, status, kind, code });
    const requestId = req.requestId || `srv-${Date.now().toString(36)}`;
    const message = typeof mapped.message === 'string' && mapped.message !== 'Error interno del servidor.'
      ? mapped.message
      : 'El servidor encontró un problema inesperado. Revisa los registros del hosting para encontrar la causa.';
    return res.status(500).json({ error: message, code: `${kind}_${code}`, requestId });
  }
  const body = { error: mapped.message || 'Solicitud no válida.' };
  if (mapped.details?.length) body.details = mapped.details;
  return res.status(status).json(body);
}

export function notFound(req, res) {
  res.status(404).json({ error: 'Ruta no encontrada.' });
}
