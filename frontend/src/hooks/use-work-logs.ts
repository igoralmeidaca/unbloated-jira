import {
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { WorkColor } from "@/lib/work-colors"

export type PeriodMode = "month" | "year"

export interface ClassificationInput {
  name: string
  color: WorkColor
}

export interface Classification extends ClassificationInput {
  id: string
}

export interface WorkLogFields {
  seconds: number
  classificationId: string
  workedDate: string
  note: string
}

export interface TempoItem extends WorkLogFields {
  tempoWorklogId: string
  issueKey: string
  issueSummary: string
}

export interface WorkLog extends Omit<TempoItem, "tempoWorklogId"> {
  tempoWorklogId?: string
  id: string
}

export interface WorkLogSummary {
  totalSeconds: number
  entryCount: number
  distinctTicketCount: number
  byClassification: {
    id: string
    name: string
    color: WorkColor
    seconds: number
    percentage: number
    entryCount: number
    distinctTicketCount: number
  }[]
  buckets: { bucket: string; byClassification: Record<string, number> }[]
}

export const classificationsQuery = queryOptions({
  queryKey: ["classifications"],
  queryFn: ({ signal }) =>
    api<Classification[]>("/classifications", "GET", undefined, signal),
})

export const workLogSummaryQuery = (mode: PeriodMode, period: string) =>
  queryOptions({
    queryKey: ["work-logs", "summary", mode, period],
    queryFn: ({ signal }) =>
      api<WorkLogSummary>(
        `/work-logs/summary?${new URLSearchParams({ mode, period })}`,
        "GET",
        undefined,
        signal
      ),
  })

export const workLogsQuery = (
  mode: PeriodMode,
  period: string,
  classificationId: string,
  text: string
) =>
  queryOptions({
    queryKey: ["work-logs", "list", mode, period, classificationId, text],
    queryFn: ({ signal }) =>
      api<WorkLog[]>(
        `/work-logs?${new URLSearchParams({ mode, period, classificationId, text })}`,
        "GET",
        undefined,
        signal
      ),
  })

export function useSaveClassification(id?: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: ClassificationInput) =>
      api<Classification>(
        id ? `/classifications/${encodeURIComponent(id)}` : "/classifications",
        id ? "PUT" : "POST",
        input
      ),
    onSuccess: (saved) => {
      client.setQueryData(classificationsQuery.queryKey, (old) =>
        [...(old ?? []).filter(({ id }) => id !== saved.id), saved].sort(
          (a, b) => a.name.localeCompare(b.name)
        )
      )
      void client.invalidateQueries({ queryKey: classificationsQuery.queryKey })
      void client.invalidateQueries({ queryKey: ["work-logs"] })
    },
  })
}
