import type { DayInstead } from './types.ts';

/** An error from our server, with a message that can be shown as it is. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly code?: string,
    /** When the wished time is not free: that day as it really is. */
    readonly instead?: DayInstead,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const isFile = body instanceof Blob;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body && !isFile ? { 'Content-Type': 'application/json' } : undefined,
      body: isFile ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No connection to the office computer. Check the Wi-Fi and try again.');
  }
  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;
  throw new ApiError(
    response.status,
    data?.message ?? 'The office computer did not answer properly. Please try again.',
    data?.fields,
    data?.code,
    data?.instead,
  );
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  post: <T>(path: string, body?: object) => call<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: object) => call<T>('PUT', path, body),
  delete: <T>(path: string) => call<T>('DELETE', path),
};
