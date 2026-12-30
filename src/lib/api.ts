import { dispatchLocalRequest } from '../engine/localDispatcher';
import { getUploadDataUrl } from '../engine/browserSecurity';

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

export function buildUrl(path: string, params?: Record<string, string | number | undefined | null>): string {
  if (!params) return path;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}

function normalizeQuery(params?: Record<string, string | number | undefined | null>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!params) return out;
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') out[k] = String(v);
  }
  return out;
}

export async function apiFetch<T = Record<string, unknown>>(path: string, opts: FetchOpts = {}): Promise<T> {
  const method = opts.method || 'GET';
  const query = normalizeQuery(opts.params);

  // Split any query string embedded directly in `path`
  const qIdx = path.indexOf('?');
  const cleanPath = qIdx >= 0 ? path.slice(0, qIdx) : path;
  if (qIdx >= 0) {
    const sp = new URLSearchParams(path.slice(qIdx + 1));
    sp.forEach((val, key) => {
      if (!(key in query)) query[key] = val;
    });
  }

  const res = await dispatchLocalRequest(method, cleanPath, { body: opts.body, query });

  if (res.statusCode === 401) {
    onUnauthorized?.();
    const errBody = (res.body || {}) as Record<string, unknown>;
    throw new Error(String(errBody.error || 'Please sign in with Google to continue.'));
  }

  if (res.statusCode < 200 || res.statusCode >= 300) {
    const errBody = (res.body || {}) as Record<string, unknown>;
    throw new Error(String(errBody.error || `Request failed (${res.statusCode})`));
  }

  if (method !== 'GET' && !cleanPath.startsWith('/api/auth/') && !cleanPath.startsWith('/api/sync/')) {
    for (const fn of mutationListeners) {
      try {
        fn();
      } catch { /* ignore listener errors */ }
    }
  }

  // Clone JSON payload so UI mutations never alter engine buffers
  if (res.isText) return res.body as T;
  return (res.body !== undefined ? JSON.parse(JSON.stringify(res.body)) : {}) as T;
}

export async function apiDownloadBlob(
  path: string,
  filename: string,
  params?: Record<string, string | number | undefined | null>,
): Promise<void> {
  const res = await dispatchLocalRequest('GET', path, { query: normalizeQuery(params) });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`Download failed (${res.statusCode})`);
  }
  const contentType = res.headers['content-type'] || 'application/octet-stream';
  const content = typeof res.body === 'string' ? res.body : JSON.stringify(res.body ?? {}, null, 2);
  const blob = new Blob([content], { type: contentType });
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
  return getUploadDataUrl(uploadId);
}

export async function apiUploadFile(
  file: File,
  category: string,
): Promise<{ id: string; original_name: string; mime_type: string }> {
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
