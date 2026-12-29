import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api } from "@/lib/api"

export type BoardView = "list" | "kanban"
export interface TableColumns {
  order: string[]
  hidden: string[]
  widths: Record<string, number>
}
export interface TimeTrackingPreference {
  estimateField: string
  spentField: string
}
export interface PinnedDetailCards {
  properties: boolean
  mergeRequests: boolean
  timeTracking: boolean
}
export interface CollapsedDetailCards {
  properties: boolean
  mergeRequests: boolean
  timeTracking: boolean
}
export interface Preferences {
  columns: TableColumns
  pinnedBoards: string[]
  boardViews: Record<string, BoardView>
  issueTemplates: Record<string, string>
  timeTracking: TimeTrackingPreference
  groupByStatus: boolean
  groupWorkLogsByDay: boolean
  beamAnimations: boolean
  commentEditorRainbow: boolean
  pinnedDetailCards: PinnedDetailCards
  collapsedDetailCards: CollapsedDetailCards
}
export type PreferenceUpdate = Partial<
  Omit<Preferences, "pinnedDetailCards" | "collapsedDetailCards">
> & {
  pinnedDetailCards?: Partial<PinnedDetailCards>
  collapsedDetailCards?: Partial<CollapsedDetailCards>
}
const key = ["preferences"]

export function usePreferences() {
  const client = useQueryClient()
  const preferences = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api<Preferences>("/preferences", "GET", undefined, signal),
  })
  const save = useMutation({
    scope: { id: "workspace-preferences" },
    mutationFn: async (change: PreferenceUpdate) => {
      await client.cancelQueries({ queryKey: key })
      return api<Preferences>("/preferences", "PUT", change)
    },
    onSuccess: (value) => client.setQueryData(key, value),
    onError: (error) => toast.error(error.message),
  })
  return { preferences, save }
}
