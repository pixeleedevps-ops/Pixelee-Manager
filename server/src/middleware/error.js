import { mapDbError } from '../db.js';

/** Envuelve controladores async para propagar errores a errorMiddleware. */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function errorMiddleware(err, req, res, _next) {
  const mapped = mapDbError(err);
  const status = mapped.status || 500;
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
