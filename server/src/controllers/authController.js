import { queryOne } from '../db.js';
import {
  signInWithPassword, refreshSession, getAuthUser, signOut,
} from '../services/supabaseAuth.js';
import { permissionsFor, ROLE_LABELS, clearAuthCache } from '../middleware/auth.js';
import { clearLoginFailures, recordLoginFailure } from '../middleware/loginRateLimit.js';
import { verifyLoginRecaptcha } from '../services/recaptchaEnterprise.js';

/**
 * Obtiene el perfil previamente provisionado por administración. El login
 * nunca crea perfiles ni concede roles automáticamente.
 */
export async function ensureProfile(authUser) {
  return queryOne(`select id, full_name, email, phone, role, is_active,
      fecha_creacion as created_at, fecha_actualizacion as updated_at
    from public.perfiles where id = $1`, [authUser.id]);
}

function publicUser(profile, authEmail) {
  return {
    id: profile.id,
    full_name: profile.full_name,
    email: profile.email || authEmail,
    phone: profile.phone,
    role: profile.role,
    roleLabel: ROLE_LABELS[profile.role] || profile.role,
    is_active: profile.is_active,
  };
}

/** POST /api/auth/login */
export async function login(req, res) {
  const { email, password, captchaToken } = req.body || {};
  if (!email || !password) {
    return res.status(401).json({ error: 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.' });
  }
  if (!await verifyLoginRecaptcha(captchaToken, req.hostname)) {
    recordLoginFailure(req.loginAttemptKey);
    return res.status(401).json({ error: 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.' });
  }
  let session;
  try {
    session = await signInWithPassword(String(email).trim(), String(password));
  } catch (error) {
    if (error.status === 401) {
      recordLoginFailure(req.loginAttemptKey);
      return res.status(401).json({ error: 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.' });
    }
    throw error;
  }
  clearLoginFailures(req.loginAttemptKey);
  const authUser = session.user || await getAuthUser(session.access_token);
  if (!authUser) return res.status(401).json({ error: 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.' });

  let profile;
  try {
    profile = await ensureProfile(authUser);
  } catch (cause) {
    const timedOut = cause?.code === 'ETIMEDOUT' || /connection terminated due to connection timeout|connect(?:ion)? timeout/i.test(String(cause?.message || ''));
    const error = new Error('La sesión de Supabase es válida, pero el servidor no pudo consultar el perfil en Postgres.');
    error.status = 503;
    error.code = timedOut ? 'AUTH_PROFILE_DB_CONNECTION_TIMEOUT' : 'AUTH_PROFILE_DB_QUERY_FAILED';
    error.cause = cause;
    throw error;
  }
  if (!profile || !profile.is_active) return res.status(401).json({ error: 'No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.' });
  return res.json({
    token: session.access_token,
    refreshToken: session.refresh_token,
    expiresIn: session.expires_in,
    user: publicUser(profile, authUser.email),
    permissions: permissionsFor(profile.role),
  });
}

/** POST /api/auth/refresh */
export async function refresh(req, res) {
  const { refreshToken } = req.body || {};
  if (!refreshToken) return res.status(400).json({ error: 'Falta el refresh token.' });
  const session = await refreshSession(String(refreshToken));
  return res.json({
    token: session.access_token,
    refreshToken: session.refresh_token,
    expiresIn: session.expires_in,
  });
}

/** GET /api/auth/me */
export async function me(req, res) {
  return res.json({
    user: publicUser(req.user, req.user.authEmail),
    permissions: req.perms,
  });
}

/** POST /api/auth/logout */
export async function logout(req, res) {
  try {
    if (req.accessToken) await signOut(req.accessToken);
  } catch { /* la sesión local se cierra igualmente */ }
  clearAuthCache();
  return res.json({ ok: true });
}
