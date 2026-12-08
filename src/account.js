import { createClient } from '@supabase/supabase-js';

const backendUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const publicKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';

function isAllowedBackendUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
    );
  } catch {
    return false;
  }
}

export const authConfigured = Boolean(backendUrl && publicKey && isAllowedBackendUrl(backendUrl));

export const supabase = authConfigured
  ? createClient(backendUrl, publicKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
        storageKey: 'axxcalender-auth',
      },
    })
  : null;
