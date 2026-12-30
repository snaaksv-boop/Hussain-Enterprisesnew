import type { AuthUser } from './browserSecurity';

export interface ShimRequest {
  method: string;
  path: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: Record<string, unknown>;
  headers: Record<string, string>;
  user?: AuthUser;
}

export interface ShimResponse {
  statusCode: number;
  headers: Record<string, string>;
  sent: boolean;
  body: unknown;
  isText: boolean;
  status: (code: number) => ShimResponse;
  setHeader: (name: string, value: string) => ShimResponse;
  json: (data: unknown) => ShimResponse;
  send: (data: unknown) => ShimResponse;
  sendFile: (path: string) => ShimResponse;
}

export type ShimNext = (err?: unknown) => void;
export type ShimHandler = (req: ShimRequest, res: ShimResponse, next: ShimNext) => void;

interface RouteEntry {
  method: string; // 'USE' | 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  regex: RegExp | null;
  keys: string[];
  handlers: ShimHandler[];
}

function compileRoute(pattern: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const escaped = pattern
    .replace(/\/+$/, '')
    .replace(/([.+*?^${}()|[\]\\])/g, '\\$1')
    .replace(/:([a-zA-Z0-9_]+)/g, (_m, name: string) => {
      keys.push(name);
      return '([^/]+)';
    });
  return {
    regex: new RegExp(`^${escaped || '/'}$`),
    keys,
  };
}

export class BrowserRouter {
  entries: RouteEntry[] = [];

  use(...handlers: ShimHandler[]): this {
    this.entries.push({ method: 'USE', regex: null, keys: [], handlers });
    return this;
  }

  private add(method: string, pattern: string, ...handlers: ShimHandler[]): this {
    const { regex, keys } = compileRoute(pattern);
    this.entries.push({ method, regex, keys, handlers });
    return this;
  }

  get(pattern: string, ...handlers: ShimHandler[]): this {
    return this.add('GET', pattern, ...handlers);
  }

  post(pattern: string, ...handlers: ShimHandler[]): this {
    return this.add('POST', pattern, ...handlers);
  }

  put(pattern: string, ...handlers: ShimHandler[]): this {
    return this.add('PUT', pattern, ...handlers);
  }

  patch(pattern: string, ...handlers: ShimHandler[]): this {
    return this.add('PATCH', pattern, ...handlers);
  }

  delete(pattern: string, ...handlers: ShimHandler[]): this {
    return this.add('DELETE', pattern, ...handlers);
  }
}

export function Router(): BrowserRouter {
  return new BrowserRouter();
}

export interface DispatchResult {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
  isText: boolean;
}

export async function dispatchThroughRouters(
  routers: BrowserRouter[],
  method: string,
  rawPath: string,
  query: Record<string, string>,
  body: unknown,
  user: AuthUser | null,
): Promise<DispatchResult | null> {
  const cleanPath = rawPath.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
  const upperMethod = method.toUpperCase();

  for (const router of routers) {
    // Check if any route in this router matches the path & method
    let matchedRoute: { entry: RouteEntry; params: Record<string, string> } | null = null;
    for (const entry of router.entries) {
      if (entry.method !== upperMethod || !entry.regex) continue;
      const m = entry.regex.exec(cleanPath);
      if (m) {
        const params: Record<string, string> = {};
        for (let i = 0; i < entry.keys.length; i += 1) {
          params[entry.keys[i]] = decodeURIComponent(m[i + 1]);
        }
        matchedRoute = { entry, params };
        break;
      }
    }

    if (!matchedRoute) continue;

    // Collect router-level USE middlewares that appeared before/on this router + matched handlers
    const chain: ShimHandler[] = [];
    for (const entry of router.entries) {
      if (entry.method === 'USE') {
        chain.push(...entry.handlers);
      }
    }
    chain.push(...matchedRoute.entry.handlers);

    const req: ShimRequest = {
      method: upperMethod,
      path: cleanPath,
      params: matchedRoute.params,
      query,
      body: (body && typeof body === 'object' ? body : {}) as Record<string, unknown>,
      headers: { 'x-requested-with': 'XMLHttpRequest' },
      user: user || undefined,
    };

    const res: ShimResponse = {
      statusCode: 200,
      headers: {},
      sent: false,
      body: undefined,
      isText: false,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      setHeader(name: string, value: string) {
        this.headers[name.toLowerCase()] = value;
        return this;
      },
      json(data: unknown) {
        this.body = data;
        this.isText = false;
        this.sent = true;
        return this;
      },
      send(data: unknown) {
        this.body = data;
        this.isText = typeof data === 'string';
        this.sent = true;
        return this;
      },
      sendFile(_filePath: string) {
        this.statusCode = 404;
        this.body = { error: 'Binary file not stored on static host.' };
        this.sent = true;
        return this;
      },
    };

    let idx = 0;
    let routeError: unknown = null;
    const runNext: ShimNext = (err) => {
      if (err) {
        routeError = err;
        return;
      }
      if (res.sent || idx >= chain.length) return;
      const fn = chain[idx++];
      try {
        fn(req, res, runNext);
      } catch (caught) {
        routeError = caught;
      }
    };

    runNext();

    if (routeError) {
      const msg = routeError instanceof Error ? routeError.message : String(routeError);
      return { statusCode: 500, headers: {}, body: { error: msg }, isText: false };
    }

    return {
      statusCode: res.statusCode,
      headers: res.headers,
      body: res.body,
      isText: res.isText,
    };
  }

  return null;
}

export default { Router };
