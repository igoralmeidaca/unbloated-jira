export class APIError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    signal,
    credentials: "same-origin",
    headers:
      data === undefined ? undefined : { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  if (!res.ok) {
    const error = (await res.json().catch(() => null)) as {
      error?: string
    } | null
    throw new APIError(
      res.status,
      error?.error ?? `Request failed (${res.status})`
    )
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

export const issuePath = (key: string) =>
  `/jira/issues/${encodeURIComponent(key)}`
export const attachmentPath = (id: string, query = "") =>
  `/api/jira/attachments/${encodeURIComponent(id)}/content${query}`
