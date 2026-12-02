import { config } from '../config.js';

function serviceError(message, status = 503) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** Verify an Enterprise token; never log or return tokens, keys, or raw upstream bodies. */
export async function verifyLoginRecaptcha(token, requestHostname) {
  if (!config.recaptchaEnabled) {
    if (config.nodeEnv === 'production') {
      throw serviceError('reCAPTCHA debe estar habilitado en producción.');
    }
    return true;
  }
  if (!token || typeof token !== 'string' || token.length > 8192) return false;
  if (!config.recaptchaProjectId || !config.recaptchaSiteKey || !config.recaptchaApiKey || !config.recaptchaHostnames.length) {
    throw serviceError('La protección reCAPTCHA no está configurada completamente en el servidor. Verifica GOOGLE_CLOUD_PROJECT_ID, RECAPTCHA_ENTERPRISE_SITE_KEY, RECAPTCHA_ENTERPRISE_API_KEY y RECAPTCHA_ALLOWED_HOSTNAMES.');
  }

  const hostname = String(requestHostname || '').toLowerCase();
  if (!config.recaptchaHostnames.includes(hostname)) return false;

  const url = new URL(`https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(config.recaptchaProjectId)}/assessments`);
  url.searchParams.set('key', config.recaptchaApiKey);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: {
          token,
          expectedAction: 'LOGIN',
          siteKey: config.recaptchaSiteKey,
        },
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    const kind = error?.name === 'TimeoutError' ? 'La solicitud a Google reCAPTCHA agotó el tiempo de espera.' : 'No fue posible conectar con la API de Google reCAPTCHA.';
    console.error('[recaptcha] assessment request failed', { kind, errorName: error?.name || 'Error' });
    throw serviceError(`${kind} Comprueba la salida HTTPS del hosting y vuelve a intentar.`);
  }

  if (!response.ok) {
    let apiStatus = '';
    let apiMessage = '';
    try {
      const body = await response.json();
      apiStatus = typeof body?.error?.status === 'string' ? body.error.status : '';
      apiMessage = typeof body?.error?.message === 'string' ? body.error.message.slice(0, 240) : '';
    } catch { /* no registrar cuerpos inesperados */ }
    console.error('[recaptcha] assessment API rejected request', {
      httpStatus: response.status,
      apiStatus: apiStatus || 'UNKNOWN',
      apiMessage: apiMessage || 'No message returned',
    });
    const hint = response.status === 401 || response.status === 403
      ? 'Google rechazó la credencial o no tiene habilitada la reCAPTCHA Enterprise API.'
      : response.status === 400
        ? 'Google rechazó la solicitud; verifica el ID del proyecto y la clave de sitio.'
        : `La API de Google respondió HTTP ${response.status}.`;
    const safeDetail = apiMessage
      .replace(/https?:\/\/\S+/gi, '[URL]')
      .replace(/\bAIza[\w-]+/g, '[API_KEY]')
      .replace(/[\r\n]/g, ' ');
    throw serviceError(`${hint}${apiStatus ? ` Código: ${apiStatus}.` : ''}${safeDetail ? ` Detalle de Google: ${safeDetail}` : ''}`);
  }
  let assessment;
  try { assessment = await response.json(); } catch {
    throw serviceError('Google respondió con un formato inválido al validar reCAPTCHA. Intenta de nuevo.');
  }

  const properties = assessment?.tokenProperties;
  const score = assessment?.riskAnalysis?.score;
  if (properties?.valid !== true) {
    const reason = typeof properties?.invalidReason === 'string' ? properties.invalidReason : 'UNKNOWN_INVALID_REASON';
    console.warn('[recaptcha] token rejected', { reason, hostname: properties?.hostname || 'missing', action: properties?.action || 'missing' });
    return false;
  }
  return properties.action === 'LOGIN'
    && config.recaptchaHostnames.includes(String(properties.hostname || '').toLowerCase())
    && typeof score === 'number'
    && score >= config.recaptchaMinScore;
}
