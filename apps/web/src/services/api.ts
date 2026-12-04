const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim();

/** Base de la API (sin barra final). En producción: https://api.midominio.com/api */
export const API_URL = (rawApiUrl && rawApiUrl.length > 0 ? rawApiUrl : "/api").replace(/\/+$/, "");

/**
 * Token CSRF en memoria. Cuando la web y la API están en subdominios distintos
 * (app.dominio.com / api.dominio.com) la cookie CSRF pertenece al host de la API
 * y `document.cookie` no puede leerla, por eso se guarda el token que devuelve
 * /auth/login y /auth/me.
 */
let csrfTokenMemory: string | undefined;

export function setCsrfToken(token: string | undefined | null) {
  csrfTokenMemory = token || undefined;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getCsrfToken(): string | undefined {
  if (csrfTokenMemory) return csrfTokenMemory;
  const match = document.cookie.match(/(?:^|; )cabana\.csrf=([^;]*)/);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  csrf?: boolean;
};

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.csrf !== false && options.method && !["GET", "HEAD"].includes(options.method)) {
    const csrf = getCsrfToken();
    if (csrf) {
      headers["X-CSRF-Token"] = csrf;
    }
  }

  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    let code = "HTTP_ERROR";
    let message = `Error HTTP ${response.status}`;
    let details: unknown;
    try {
      const body = (await response.json()) as {
        error?: { code?: string; message?: string; details?: unknown };
      };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
      details = body.error?.details;
    } catch {
      // ignore
    }
    throw new ApiClientError(response.status, code, message, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function apiGet<T>(path: string) {
  return apiRequest<T>(path);
}

export function apiPost<T>(path: string, body?: unknown, csrf = true) {
  return apiRequest<T>(path, { method: "POST", body, csrf });
}

export function apiPatch<T>(path: string, body?: unknown) {
  return apiRequest<T>(path, { method: "PATCH", body });
}

export function apiPut<T>(path: string, body?: unknown) {
  return apiRequest<T>(path, { method: "PUT", body });
}

export function apiDelete<T>(path: string) {
  return apiRequest<T>(path, { method: "DELETE", csrf: true });
}
