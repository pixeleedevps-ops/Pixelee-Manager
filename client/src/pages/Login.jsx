import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Lock, ArrowRight, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Input, Field } from '../components/ui';
import Pixelito from '../components/Pixelito';
import { getLoginRecaptchaToken } from '../lib/recaptchaEnterprise';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retrySeconds, setRetrySeconds] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [shakeError, setShakeError] = useState(false);
  const shakeTimer = useRef(null);
  const credentialError = Boolean(error) && retrySeconds === 0;

  useEffect(() => {
    if (retrySeconds <= 0) return undefined;
    const timer = window.setTimeout(() => setRetrySeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [retrySeconds]);

  const formatWait = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
  };

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setShakeError(false);
    window.clearTimeout(shakeTimer.current);
    setRetrySeconds(0);
    try {
      const captchaToken = await getLoginRecaptchaToken();
      await login(email, password, captchaToken);
      navigate('/');
    } catch (cause) {
      if (cause?.status === 429 && Number.isFinite(cause?.details?.retryAfter)) {
        setRetrySeconds(Math.max(0, cause.details.retryAfter));
        setError('Se alcanzó el máximo de intentos.');
      } else if (cause?.status >= 500) {
        setError([
          cause.message || 'El servicio de acceso no está disponible temporalmente.',
          cause.code ? `Código: ${cause.code}` : '',
          cause.requestId ? `Referencia: ${cause.requestId}` : '',
        ].filter(Boolean).join(' · '));
        setEmail('');
        setPassword('');
      } else {
        setError('No se pudo iniciar sesión. Verifica tus datos o inténtalo más tarde.');
        setEmail('');
        setPassword('');
        setShakeError(true);
        shakeTimer.current = window.setTimeout(() => setShakeError(false), 420);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page min-h-[100svh] flex items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="login-shell flex w-full max-w-[1120px] flex-col lg:flex-row">
        {/* Panel lateral */}
        <div className="login-visual relative hidden w-1/2 overflow-hidden items-center justify-center text-white lg:flex">
          <div className="pixelito-pixel-field" aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => <span key={index} />)}
          </div>
          <div className="login-visual-content relative z-10 flex flex-col items-center justify-center gap-5">
            <img src="/brand-logo.png" alt="PIXELÉE Manager" className="login-brand object-contain" />
            <Pixelito size="large" error={Boolean(error) && retrySeconds === 0} />
          </div>
        </div>

        {/* Formulario */}
        <div className="login-panel flex flex-1 items-center justify-center p-5 sm:p-8">
          <div className="w-full max-w-md">
            <div className="login-mobile-brand lg:hidden flex flex-col items-center justify-center">
              <img src="/brand-logo.png" alt="PIXELÉE Manager" className="login-mobile-logo object-contain" />
              <Pixelito size="mobile" error={Boolean(error) && retrySeconds === 0} followCursor={false} />
            </div>
            <div className="login-card rounded-2xl border p-6 sm:p-8">
              <h2 className="text-xl font-bold">
                Iniciar sesión
              </h2>
              <p className="login-subtitle text-sm mt-1">
                Accede a tu espacio de trabajo.
              </p>

              <form onSubmit={submit} className={`login-form mt-6${shakeError ? ' login-form--shake' : ''}`}>
                <Field label="Correo electrónico" required>
                  <div className="relative">
                    <Mail size={15} className="login-field-icon absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input className="pl-9" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@empresa.com" aria-invalid={credentialError} aria-describedby={credentialError ? 'login-error' : undefined} />
                  </div>
                </Field>
                <Field label="Contraseña" required>
                  <div className="relative">
                    <Lock size={15} className="login-field-icon absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input className="pl-9 pr-11" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" aria-invalid={credentialError} aria-describedby={credentialError ? 'login-error' : undefined} />
                    <button
                      type="button"
                      className="password-toggle absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5"
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      aria-pressed={showPassword}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </Field>

                {error && (
                  <div id="login-error" className="login-error flex gap-2 items-start text-sm rounded-lg px-3 py-2 mb-3" role="alert" aria-live="polite">
                    <AlertCircle size={15} className="mt-0.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <Button type="submit" loading={loading} disabled={loading || retrySeconds > 0} className="login-submit w-full mt-2">
                  {retrySeconds > 0 ? `Intenta de nuevo en ${formatWait(retrySeconds)}` : <>Entrar <ArrowRight size={16} /></>}
                </Button>
              </form>

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
