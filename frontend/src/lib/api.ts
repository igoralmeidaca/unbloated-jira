import {
  TRACE_REQUEST_HEADER,
  TRACE_RESPONSE_HEADER,
  currentTraceEpoch,
  isTracingEnabled,
  parseBackendTrace,
  recordTrace,
} from "@/lib/trace"

export class APIError extends Error {
  status: number
  retryAfterSeconds?: number
  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message)
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function roundMs(value: number) {
  return Math.max(0, Math.round(value * 100) / 100)
}

export interface ApiOptions {
  trace?: boolean
}

export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
  options?: ApiOptions
): Promise<T> {
  const tracing = options?.trace !== false && isTracingEnabled()
  const headers: Record<string, string> = {}
  const multipart = data instanceof FormData
  if (data !== undefined && !multipart)
    headers["Content-Type"] = "application/json"
  if (tracing) headers[TRACE_REQUEST_HEADER] = "1"

  const capturedEpoch = tracing ? currentTraceEpoch() : 0
  const startedAt = tracing ? performance.now() : 0
  const displayPath = `/api${path.split("?")[0]}`

  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      credentials: "same-origin",
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: multipart
        ? data
        : data === undefined
          ? undefined
          : JSON.stringify(data),
    })
  } catch (error) {
    if (
      tracing &&
      !(error instanceof DOMException && error.name === "AbortError")
    ) {
      recordTrace(
        {
          method,
          path: displayPath,
          status: 0,
          ok: false,
          startedAt,
          durationMs: roundMs(performance.now() - startedAt),
          spans: [],
          error: error instanceof Error ? error.message : "Network error",
        },
        capturedEpoch
      )
    }
    throw error
  }

  const backend = tracing
    ? parseBackendTrace(res.headers.get(TRACE_RESPONSE_HEADER))
    : null

  if (!res.ok) {
    const error = (await res.json().catch(() => null)) as {
      error?: string
    } | null
    const message = error?.error ?? `Request failed (${res.status})`
    const rawRetryAfter = res.headers.get("Retry-After")?.trim()
    const retryAfterSeconds =
      rawRetryAfter && /^\d+$/.test(rawRetryAfter)
        ? Number.parseInt(rawRetryAfter, 10)
        : undefined
    if (tracing) {
      recordTrace(
        {
          method,
          path: displayPath,
          status: res.status,
          ok: false,
          startedAt,
          durationMs: roundMs(performance.now() - startedAt),
          backendMs: backend?.durationMs,
          spans: backend?.spans ?? [],
          error: message,
        },
        capturedEpoch
      )
    }
    throw new APIError(res.status, message, retryAfterSeconds)
  }

  if (res.status === 204) {
    if (tracing) {
      recordTrace(
        {
          method,
          path: displayPath,
          status: 204,
          ok: true,
          startedAt,
          durationMs: roundMs(performance.now() - startedAt),
          backendMs: backend?.durationMs,
          parseMs: 0,
          spans: backend?.spans ?? [],
        },
        capturedEpoch
      )
    }
    return undefined as T
  }

  const parseStart = tracing ? performance.now() : 0
  const payload = (await res.json()) as T
  if (tracing) {
    const finishedAt = performance.now()
    recordTrace(
      {
        method,
        path: displayPath,
        status: res.status,
        ok: true,
        startedAt,
        durationMs: roundMs(finishedAt - startedAt),
        backendMs: backend?.durationMs,
        parseMs: roundMs(finishedAt - parseStart),
        spans: backend?.spans ?? [],
      },
      capturedEpoch
    )
  }
  return payload
}

export const issuePath = (key: string) =>
  `/jira/issues/${encodeURIComponent(key)}`
export const attachmentPath = (id: string, query = "") =>
  `/api/jira/attachments/${encodeURIComponent(id)}/content${query}`
