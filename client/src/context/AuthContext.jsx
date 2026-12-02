import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  api, getToken, saveSession, clearSession,
} from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [schema, setSchema] = useState(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [options, setOptions] = useState({});
  const [loading, setLoading] = useState(true);
  const optionsCache = useRef({});
  const optionsRequest = useRef(null);
  const bootstrapStarted = useRef(false);

  const loadOptions = useCallback(async (keys = [], force = false, context = {}) => {
    const contextualKeys = context.lead_id && keys.includes('accepted_quote_id') ? ['accepted_quote_id'] : [];
    const requested = [...new Set(keys.filter((key) => !contextualKeys.includes(key)))];
    if (force) requested.forEach((key) => { delete optionsCache.current[key]; });
    const missing = requested.filter((key) => !Object.hasOwn(optionsCache.current, key));
    if (!missing.length && !contextualKeys.length) return optionsCache.current;
    if (optionsRequest.current) await optionsRequest.current;
    const stillMissing = missing.filter((key) => !Object.hasOwn(optionsCache.current, key));
    if (!stillMissing.length && !contextualKeys.length) return optionsCache.current;
    try {
      let nextOptions = optionsCache.current;
      if (stillMissing.length) {
        optionsRequest.current = api('/options', { params: { keys: stillMissing.join(',') } });
        const data = await optionsRequest.current;
        optionsCache.current = { ...optionsCache.current, ...(data.options || {}) };
        nextOptions = optionsCache.current;
      }
      if (contextualKeys.length) {
        const data = await api('/options', { params: { keys: contextualKeys.join(','), lead_id: context.lead_id } });
        // This selector depends on the current lead. Keep it out of the global
        // FK cache so editing a second lead cannot reuse the first lead's quotes.
        nextOptions = { ...nextOptions, ...(data.options || {}) };
      }
      setOptions(nextOptions);
    } catch { /* el formulario mostrará sus errores de carga */ }
    finally { optionsRequest.current = null; }
    return optionsCache.current;
  }, []);

  const loadSchema = useCallback(async () => {
    setSchemaLoading(true);
    try { setSchema(await api('/schema')); }
    catch { setSchema(null); }
    finally { setSchemaLoading(false); }
  }, []);

  const bootstrap = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setPermissions([]);
      setLoading(false);
      return;
    }
    try {
      const me = await api('/auth/me');
      setUser(me.user);
      setPermissions(me.permissions || []);
      loadSchema();
    } catch (e) {
      setUser(null);
      setPermissions([]);
      clearSession();
    } finally {
      setLoading(false);
    }
  }, [loadSchema]);

  useEffect(() => {
    if (bootstrapStarted.current) return;
    bootstrapStarted.current = true;
    bootstrap();
  }, [bootstrap]);

  const applySession = async (data) => {
    saveSession(data);
    setUser(data.user);
    setPermissions(data.permissions || []);
    loadSchema();
    return data.user;
  };

  const login = async (email, password, captchaToken) => {
    const data = await api('/auth/login', { method: 'POST', body: { email, password, captchaToken } });
    return applySession(data);
  };

  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* cerrar local igualmente */ }
    clearSession();
    setUser(null);
    setPermissions([]);
    setSchema(null);
    setOptions({});
    optionsCache.current = {};
  };

  // useCallback: identidad estable. Si no, los efectos que dependen de [can]
  // entran en bucle infinito de peticiones.
  const can = useCallback(
    (perm) => permissions.includes('*') || permissions.includes(perm),
    [permissions]
  );

  return (
    <AuthContext.Provider value={{
      user, permissions, loading, schema, schemaLoading, options,
      login, logout, can, applySession, reloadOptions: loadOptions,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
