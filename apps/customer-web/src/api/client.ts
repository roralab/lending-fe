import type { ApiErrorBody } from './types';
import { msg } from '../shared/messages';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type TokenGetter = () => string | null;
let getToken: TokenGetter = () => null;
let onUnauthorized: () => void = () => {};
export function configureApi(opts: { getToken: TokenGetter; onUnauthorized: () => void }) {
  getToken = opts.getToken;
  onUnauthorized = opts.onUnauthorized;
}

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export interface RequestOptions { idempotencyKey?: string; signal?: AbortSignal }

/** JSON or multipart request to the customer API. Every write carries an Idempotency-Key. */
export async function api<T>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (method !== 'GET') headers['Idempotency-Key'] = opts.idempotencyKey ?? newKey();

  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload, signal: opts.signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', msg('NETWORK'));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, err?.code ?? 'HTTP_' + res.status, err?.message ?? msg('SERVER'), err?.fields ?? {}, err?.details ?? {});
  }
  return data as T;
}

/**
 * An upload that can say how far it has got. `fetch` cannot report upload progress, so this one
 * call goes through XMLHttpRequest — a payslip over a phone connection is long enough that a bar
 * is the difference between waiting and giving up.
 */
export function upload<T>(path: string, form: FormData, opts: {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
} = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', path);
    request.setRequestHeader('Accept', 'application/json');
    const token = getToken();
    if (token) request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.setRequestHeader('Idempotency-Key', newKey());

    request.upload.onprogress = (e) => {
      if (e.lengthComputable && opts.onProgress) opts.onProgress((e.loaded / e.total) * 100);
    };
    request.onload = () => {
      let data: unknown = null;
      try { data = request.responseText ? JSON.parse(request.responseText) : null; } catch { data = null; }
      if (request.status >= 200 && request.status < 300) {
        // The bar should read 100 before the row changes, not jump from 90 to done.
        opts.onProgress?.(100);
        resolve(data as T);
        return;
      }
      const err = (data as ApiErrorBody | null)?.error;
      if (request.status === 401) onUnauthorized();
      reject(new ApiError(request.status, err?.code ?? 'HTTP_' + request.status,
        err?.message ?? msg('SERVER'), err?.fields ?? {}, err?.details ?? {}));
    };
    request.onerror = () => reject(new ApiError(0, 'NETWORK', msg('NETWORK')));
    request.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    opts.signal?.addEventListener('abort', () => request.abort());
    request.send(form);
  });
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : msg('SERVER'));
