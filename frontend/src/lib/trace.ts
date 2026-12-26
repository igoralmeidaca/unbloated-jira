import { useSyncExternalStore } from "react"

export const TRACE_REQUEST_HEADER = "X-Trace"
export const TRACE_RESPONSE_HEADER = "X-Trace-Spans"

const STORAGE_KEY = "unbloated-jira:request-spans"
const MAX_TRACES = 40

export interface BackendSpan {
  name: string
  kind: "jira" | "cache" | string
  startMs: number
  durationMs: number
  status?: number
  bytes?: number
  hit?: boolean
  error?: string
}

export interface BackendTracePayload {
  durationMs: number
  spans?: BackendSpan[]
}

export interface RequestTrace {
  id: string
  method: string
  path: string
  status: number
  ok: boolean
  startedAt: number
  durationMs: number
  backendMs?: number
  parseMs?: number
  spans: BackendSpan[]
  error?: string
}

export interface TraceSnapshot {
  enabled: boolean
  route: string
  traces: RequestTrace[]
}

function readStoredEnabled(): boolean {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

let enabled = readStoredEnabled()
let route = typeof window !== "undefined" ? window.location.pathname : "/"
let epoch = 0
let sequence = 0
let traces: RequestTrace[] = []
let snapshot: TraceSnapshot = { enabled, route, traces }
const listeners = new Set<() => void>()

function emit() {
  snapshot = { enabled, route, traces }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): TraceSnapshot {
  return snapshot
}

export function isTracingEnabled(): boolean {
  return enabled
}

export function currentTraceEpoch(): number {
  return epoch
}

export function setTracingEnabled(next: boolean) {
  if (enabled === next) return
  enabled = next
  try {
    if (next) window.localStorage.setItem(STORAGE_KEY, "1")
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
  if (!next && traces.length > 0) traces = []
  emit()
}

export function syncTraceRoute(nextRoute: string) {
  if (route === nextRoute) return
  route = nextRoute
  epoch += 1
  traces = []
  emit()
}

export function clearTraces() {
  if (traces.length === 0) return
  traces = []
  emit()
}

export function recordTrace(
  entry: Omit<RequestTrace, "id">,
  capturedEpoch: number
) {
  if (!enabled || capturedEpoch !== epoch) return
  sequence += 1
  const next: RequestTrace = { ...entry, id: `trace-${sequence}` }
  traces =
    traces.length >= MAX_TRACES
      ? [...traces.slice(traces.length - MAX_TRACES + 1), next]
      : [...traces, next]
  emit()
}

export function parseBackendTrace(
  raw: string | null
): BackendTracePayload | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as BackendTracePayload
    if (typeof parsed?.durationMs !== "number") return null
    return {
      durationMs: parsed.durationMs,
      spans: Array.isArray(parsed.spans) ? parsed.spans : [],
    }
  } catch {
    return null
  }
}

export function useRequestSpans() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return {
    ...state,
    setEnabled: setTracingEnabled,
    clear: clearTraces,
  }
}
