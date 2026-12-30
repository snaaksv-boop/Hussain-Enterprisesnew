let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
const mutationListeners = new Set<() => void>();

export function onApiMutation(fn: () => void): () => void {
  mutationListeners.add(fn);
  return () => {
    mutationListeners.delete(fn);
  };
}

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

interface FetchOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  params?: Record<string, string | number | undefined | null>;
}

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function buildUrl(path: string, params?: Record<string, string | number | undefined | null>): string {
  const fullPath = API_BASE && path.startsWith('/api') ? `${API_BASE}${path}` : path;
  if (!params) return fullPath;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${fullPath}?${s}` : fullPath;
}

export async function apiFetch<T = Record<string, unknown>>(path: string, opts: FetchOpts = {}): Promise<T> {
  const method = opts.method || 'GET';
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  if (method !== 'GET') {
    headers['X-Requested-With'] = 'XMLHttpRequest';
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(buildUrl(path, opts.params), {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/setup' && path !== '/api/auth/status') {
    onUnauthorized?.();
    throw new Error('Session expired. Please sign in again.');
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  const looksLikeHtml = contentType.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(text);
  let json: Record<string, unknown> = {};
  if (looksLikeHtml) {
    json = {
      error: `Backend API (/api) is not running on this host (HTTP ${res.status}). Static hosts like Netlify serve only frontend files. Deploy the full app on a Node.js host (AI Studio Publish, Render, Railway, or VPS), or set VITE_API_BASE_URL to your backend server URL.`,
    };
  } else {
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = { error: text.slice(0, 240) || 'Unexpected response' };
    }
  }
  if (!res.ok || looksLikeHtml) {
    throw new Error(String(json.error || `Request failed (${res.status})`));
  }
  if (method !== 'GET' && !path.startsWith('/api/auth/') && !path.startsWith('/api/sync/')) {
    for (const fn of mutationListeners) {
      try {
        fn();
      } catch { /* ignore listener errors */ }
    }
  }
  return json as T;
}

export async function apiDownloadBlob(path: string, filename: string, params?: Record<string, string | number | undefined | null>): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(buildUrl(path, params), { headers });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function apiFetchUploadDataUrl(uploadId: string): Promise<string | null> {
  if (!uploadId) return null;
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const res = await fetch(buildUrl(`/api/uploads/${encodeURIComponent(uploadId)}`), { headers });
  if (!res.ok) return null;
  const blob = await res.blob();
  return await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsDataURL(blob);
  });
}

export async function apiUploadFile(file: File, category: string): Promise<{ id: string; original_name: string; mime_type: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
  const res = await apiFetch<{ upload: { id: string; original_name: string; mime_type: string } }>('/api/uploads', {
    method: 'POST',
    body: { data_url: dataUrl, original_name: file.name, category },
  });
  return res.upload;
}

export async function loadImageAsDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
