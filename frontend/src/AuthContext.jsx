import React, { createContext, useContext, useMemo, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('crm_token'));
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('crm_user');
    return raw ? JSON.parse(raw) : null;
  });

  function persist(accessToken, userInfo) {
    localStorage.setItem('crm_token', accessToken);
    localStorage.setItem('crm_user', JSON.stringify(userInfo));
    setToken(accessToken);
    setUser(userInfo);
  }

  async function login(email, password) {
    const res = await api.login({ email, password });
    persist(res.accessToken, res.user);
    return res;
  }

  async function register(email, password, name, role) {
    const res = await api.register({ email, password, name, role });
    persist(res.accessToken, res.user);
    return res;
  }

  function logout() {
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    setToken(null);
    setUser(null);
  }

  const value = useMemo(() => ({ token, user, login, register, logout }), [token, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
