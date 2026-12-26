export const base = '/resourcemonitor';
export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(base + path, {
    ...options,
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw new RequestError(0, 'OFFLINE', 'O monitor não respondeu.');
  });
  const body = await response.json().catch(() => null);
  // Com o monitor parado, quem responde é o nginx, e a resposta não é JSON.
  if (!body) throw new RequestError(response.status, 'OFFLINE', 'O monitor não respondeu.');
  if (!response.ok) throw new RequestError(response.status, body.code, body.error);
  return body;
}
