export { cn } from "cn"

export const issueKeyPattern = /^[A-Z][A-Z0-9_]*-[1-9][0-9]*$/i

export function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  )
}

export function relativeTime(value?: string) {
  if (!value) return "—"
  const seconds = (new Date(value).getTime() - Date.now()) / 1000
  if (!Number.isFinite(seconds)) return "—"
  const units = [
    ["year", 31536000],
    ["month", 2592000],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ] as const
  for (const [unit, scale] of units) {
    if (Math.abs(seconds) >= scale)
      return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(
        Math.trunc(seconds / scale),
        unit
      )
  }
  return "Just now"
}

export function labelOf(value: unknown): string {
  if (value == null || value === "") return ""
  if (Array.isArray(value)) return value.map(labelOf).filter(Boolean).join(", ")
  if (typeof value !== "object") return String(value)
  const record = value as Record<string, unknown>
  for (const key of [
    "displayName",
    "name",
    "value",
    "key",
    "filename",
    "accountId",
    "id",
  ]) {
    if (typeof record[key] === "string" || typeof record[key] === "number")
      return String(record[key])
  }
  return JSON.stringify(value)
}

export function dateLabel(value: unknown, type?: string) {
  if (typeof value !== "string") return
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  if (
    !dateOnly &&
    type !== "date" &&
    type !== "datetime" &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)
  )
    return
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return
  if (dateOnly) {
    return {
      text: new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(date),
      title: new Intl.DateTimeFormat(undefined, {
        dateStyle: "full",
        timeZone: "UTC",
      }).format(date),
    }
  }
  return {
    text: new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date),
    title: new Intl.DateTimeFormat(undefined, {
      dateStyle: "full",
      timeStyle: "long",
    }).format(date),
  }
}
