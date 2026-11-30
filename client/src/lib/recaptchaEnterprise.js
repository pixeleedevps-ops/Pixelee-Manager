const enabled = import.meta.env.VITE_RECAPTCHA_ENABLED === 'true';
const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || '';
let scriptLoading;

function loadEnterprise() {
  if (window.grecaptcha?.enterprise) return Promise.resolve(window.grecaptcha);
  if (scriptLoading) return scriptLoading;

  scriptLoading = new Promise((resolve, reject) => {
    const hosts = ['www.google.com', 'www.recaptcha.net'];
    const loadFrom = (index) => {
      const script = document.createElement('script');
      script.src = `https://${hosts[index]}/recaptcha/enterprise.js?render=${encodeURIComponent(siteKey)}`;
      script.async = true;
      script.defer = true;
      script.dataset.recaptchaEnterprise = 'true';
      script.onload = () => resolve(window.grecaptcha);
      script.onerror = () => {
        script.remove();
        if (index + 1 < hosts.length) return loadFrom(index + 1);
        scriptLoading = null;
        reject(new Error('No se pudo cargar la verificación antirrobots. Revisa tu conexión e intenta de nuevo.'));
      };
      document.head.appendChild(script);
    };
    loadFrom(0);
  });

  return scriptLoading;
}

export async function getLoginRecaptchaToken() {
  if (!enabled) return undefined;
  if (!siteKey) throw new Error('Falta configurar la clave pública de reCAPTCHA.');

  const recaptcha = await loadEnterprise();
  await new Promise((resolve) => recaptcha.enterprise.ready(resolve));
  const token = await recaptcha.enterprise.execute(siteKey, { action: 'LOGIN' });
  if (!token) throw new Error('No se obtuvo un token de reCAPTCHA. Intenta de nuevo.');
  return token;
}
