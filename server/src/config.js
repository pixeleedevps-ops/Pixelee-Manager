import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

// Cargar siempre el .env junto al backend, aunque Node se inicie desde otro cwd.
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

function int(v, d) {
  const n = parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : d;
}

const databaseUrl = process.env.DATABASE_URL || '';
const isSupabase = /supabase\.(co|com|net)|pooler\.supabase\.com/i.test(databaseUrl);

export const config = {
  port: int(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  // Conexión directa a Postgres de Supabase (session pooler IPv4).
  // El rol postgres tiene rolbypassrls=true: RLS se conserva intacto.
  databaseUrl,
  // Mantener el modo TLS compatible con el certificado actual del pooler.
  // Para validar también el servidor, configurar el CA de Supabase explícitamente.
  pgSsl: isSupabase ? { rejectUnauthorized: false } : undefined,

  // Supabase Auth (GoTrue). Solo la publishable key; NUNCA la service_role key.
  supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/$/, ''),
  supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '',

  recaptchaEnabled: process.env.RECAPTCHA_ENABLED === 'true',
  recaptchaProjectId: process.env.GOOGLE_CLOUD_PROJECT_ID || '',
  recaptchaSiteKey: process.env.RECAPTCHA_ENTERPRISE_SITE_KEY || '',
  recaptchaApiKey: process.env.RECAPTCHA_ENTERPRISE_API_KEY || '',
  recaptchaHostnames: (process.env.RECAPTCHA_ALLOWED_HOSTNAMES || '')
    .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean),
  recaptchaMinScore: Math.min(1, Math.max(0, Number(process.env.RECAPTCHA_MIN_SCORE) || 0.5)),

  // El registro público y la confirmación automática requieren habilitación explícita.
  allowSignup: process.env.ALLOW_SIGNUP === 'true',
  autoConfirmSignup: process.env.AUTO_CONFIRM_SIGNUP === 'true',

  // Datos del administrador inicial para `pnpm db:seed` (NO se inventan aquí).
  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || '',
};

if (!config.databaseUrl) {
  console.warn('[server] DATABASE_URL no definido: las rutas de datos devolverán 503.');
}
if (!config.supabaseUrl || !config.supabaseKey) {
  console.warn('[server] SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY no definidos: el login no funcionará.');
}
