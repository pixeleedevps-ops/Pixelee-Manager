import { config } from '../config.js';

function serviceError(status = 503) {
  const error = new Error('No se pudo validar la protección antirrobots. Intenta de nuevo.');
  error.status = status;
  return error;
}

/** Verifies an Enterprise token server-side; never log token, API key, or response body. */
export async function verifyLoginRecaptcha(token, requestHostname) {
  if (!config.recaptchaEnabled) return true;
  if (!token || typeof token !== 'string' || token.length > 8192) return false;
  if (!config.recaptchaProjectId || !config.recaptchaSiteKey || !config.recaptchaApiKey || !config.recaptchaHostnames.length) {
    throw serviceError();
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
  } catch {
    throw serviceError();
  }

  if (!response.ok) throw serviceError();
  let assessment;
  try { assessment = await response.json(); } catch { throw serviceError(); }

  const properties = assessment?.tokenProperties;
  const score = assessment?.riskAnalysis?.score;
  return properties?.valid === true
    && properties.action === 'LOGIN'
    && config.recaptchaHostnames.includes(String(properties.hostname || '').toLowerCase())
    && typeof score === 'number'
    && score >= config.recaptchaMinScore;
}
