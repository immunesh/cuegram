import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, projects: [] });

  const refresh = useCallback(async () => {
    try {
      const me = await api('/me');
      setState({ loading: false, user: me.user, projects: me.projects });
      return me;
    } catch {
      setState({ loading: false, user: null, projects: [] });
      return null;
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const login = async (email, password) => {
    await api('/auth/login', { method: 'POST', body: { email, password } });
    return refresh();
  };
  const signup = async (body) => {
    const r = await api('/auth/signup', { method: 'POST', body });
    await refresh();
    return r;
  };
  const logout = async () => {
    await api('/auth/logout', { method: 'POST', body: {} });
    setState({ loading: false, user: null, projects: [] });
  };

  return <AuthCtx.Provider value={{ ...state, refresh, login, signup, logout }}>{children}</AuthCtx.Provider>;
}

const CatalogCtx = createContext(null);
export const useCatalog = () => useContext(CatalogCtx);

export function CatalogProvider({ children }) {
  const [catalog, setCatalog] = useState(null);
  useEffect(() => { api('/catalog').then(setCatalog).catch(() => {}); }, []);
  return <CatalogCtx.Provider value={catalog}>{children}</CatalogCtx.Provider>;
}
