import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"
import { toast } from "sonner"
import { api, APIError, issuePath } from "@/lib/api"
import type {
  Filter,
  Filters,
  GitLabMergeRequestsResponse,
  GitLabSettings,
  Issue,
  IssueDetail,
  IssueLinkType,
  IssuePage,
  Meta,
  Status,
  Templates,
  Transition,
  Viewer,
} from "@/lib/types"

export const viewerQuery = queryOptions({
  queryKey: ["viewer"],
  queryFn: async ({ signal }) => {
    try {
      return await api<Viewer>("/auth/me", "GET", undefined, signal)
    } catch (error) {
      if (error instanceof APIError && error.status === 401) return null
      throw error
    }
  },
})
export const templatesQuery = queryOptions({
  queryKey: ["templates"],
  queryFn: ({ signal }) =>
    api<Templates>("/templates", "GET", undefined, signal),
})
export const filtersQuery = queryOptions({
  queryKey: ["filters"],
  queryFn: ({ signal }) => api<Filters>("/filters", "GET", undefined, signal),
})
export const metaQuery = queryOptions({
  queryKey: ["jira", "meta"],
  queryFn: ({ signal }) => api<Meta>("/jira/meta", "GET", undefined, signal),
})
export const detailQuery = (key: string, options?: { trace?: boolean }) =>
  queryOptions({
    queryKey: ["jira", "detail", key],
    queryFn: ({ signal }) =>
      api<IssueDetail>(issuePath(key), "GET", undefined, signal, options),
  })
export const activityQueryKey = (key: string) =>
  ["jira", "activity", key] as const
export const issueLinkTypesQuery = queryOptions({
  queryKey: ["jira", "issue-link-types"],
  queryFn: ({ signal }) =>
    api<{ issueLinkTypes: IssueLinkType[] }>(
      "/jira/issue-link-types",
      "GET",
      undefined,
      signal
    ),
})
export const quickSearchQuery = (term: string) =>
  queryOptions({
    queryKey: ["jira", "quick", term],
    queryFn: ({ signal }) =>
      api<IssuePage>(
        `/jira/quick-search?q=${encodeURIComponent(term)}`,
        "GET",
        undefined,
        signal
      ),
  })

export async function invalidateIssueLinks(client: QueryClient, keys: string[]) {
  await Promise.all(
    [...new Set(keys)].flatMap((key) => [
      client.invalidateQueries({ queryKey: detailQuery(key).queryKey }),
      client.invalidateQueries({ queryKey: activityQueryKey(key) }),
    ])
  )
}

export const searchQuery = (jql: string, nextPageToken?: string) =>
  queryOptions({
    queryKey: ["jira", "search", jql, nextPageToken],
    queryFn: ({ signal }) =>
      api<IssuePage>(
        "/jira/search",
        "POST",
        { jql, nextPageToken, maxResults: 50 },
        signal
      ),
    placeholderData: keepPreviousData,
  })
export const gitlabSettingsQuery = queryOptions({
  queryKey: ["settings", "gitlab"],
  queryFn: ({ signal }) =>
    api<GitLabSettings>("/settings/gitlab", "GET", undefined, signal),
})
export const gitlabMergeRequestsQuery = (key: string) =>
  queryOptions({
    queryKey: ["gitlab", "merge-requests", key],
    queryFn: ({ signal }) =>
      api<GitLabMergeRequestsResponse>(
        `/gitlab/issues/${encodeURIComponent(key)}/merge-requests`,
        "GET",
        undefined,
        signal
      ),
  })
export const transitionQuery = (key: string) =>
  queryOptions({
    queryKey: ["jira", "transitions", key],
    queryFn: async ({ signal }) =>
      (
        await api<{ transitions: Transition[] }>(
          `${issuePath(key)}/transitions`,
          "GET",
          undefined,
          signal
        )
      ).transitions,
  })

export function useFilterMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ filter, remove }: { filter: Filter; remove?: boolean }) =>
      filter.id
        ? api<Filter | undefined>(
            `/filters/${encodeURIComponent(filter.id)}`,
            remove ? "DELETE" : "PUT",
            remove ? undefined : filter
          )
        : api<Filter>("/filters", "POST", filter),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: filtersQuery.queryKey }),
    onError: (error) => toast.error(error.message),
  })
}

export function useIssueUpdate(key: string) {
  const client = useQueryClient()
  const queryKey = detailQuery(key).queryKey
  return useMutation({
    mutationFn: (data: {
      fields?: Record<string, unknown>
      markdown?: Record<string, string>
      update?: Record<string, unknown>
    }) => api<Issue>(issuePath(key), "PUT", data),
    onMutate: async (data) => {
      const fields = Object.fromEntries(
        Object.entries(data.fields ?? {}).filter(
          ([, value]) =>
            value === null ||
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean"
        )
      )
      await client.cancelQueries({ queryKey })
      if (!Object.keys(fields).length) return
      const before = client.getQueryData<IssueDetail>(queryKey)
      client.setQueryData<IssueDetail>(
        queryKey,
        (old) =>
          old && {
            ...old,
            issue: {
              ...old.issue,
              fields: { ...old.issue.fields, ...fields },
            },
          }
      )
      return before
    },
    onError: (error, _, before) => {
      if (before) client.setQueryData(queryKey, before)
      toast.error(error.message)
    },
    onSuccess: (issue) => {
      client.setQueryData<IssueDetail>(
        queryKey,
        (old) => old && { ...old, issue }
      )
      toast.success("Issue updated")
    },
    onSettled: () =>
      client.invalidateQueries({
        queryKey: ["jira"],
        predicate: ({ queryKey: k }) =>
          ["detail", "dashboard", "search", "board", "activity"].includes(
            String(k[1])
          ),
      }),
  })
}

export function useTransition() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      key,
      transition,
      fields,
    }: {
      key: string
      transition: Transition
      fields?: Record<string, unknown>
    }) =>
      api<void>(`${issuePath(key)}/transitions`, "POST", {
        transitionId: transition.id,
        fields,
      }),
    onMutate: async ({ key, transition }) => {
      const predicate = ({ queryKey }: { queryKey: readonly unknown[] }) =>
        queryKey[0] === "jira" &&
        ["detail", "search", "dashboard", "board"].includes(String(queryKey[1]))
      await client.cancelQueries({ predicate })
      const before = client.getQueriesData<IssueDetail | IssuePage>({
        predicate,
      })
      const apply = (issue: Issue): Issue =>
        issue.key === key
          ? {
              ...issue,
              fields: {
                ...issue.fields,
                status: { ...issue.fields.status, ...transition.to } as Status,
              },
            }
          : issue
      for (const [queryKey, value] of before) {
        if (!value) continue
        if ("issue" in value && value.issue.key === key)
          client.setQueryData(queryKey, { ...value, issue: apply(value.issue) })
        if (
          "issues" in value &&
          value.issues.some((issue) => issue.key === key)
        )
          client.setQueryData(queryKey, {
            ...value,
            issues: value.issues.map(apply),
          })
      }
      return before
    },
    onError: (error, { key }, before) => {
      for (const [queryKey, value] of before ?? []) {
        if (!value) continue
        client.setQueryData<IssueDetail | IssuePage>(queryKey, (current) => {
          if (!current) return current
          if ("issue" in value && "issue" in current && value.issue.key === key)
            return {
              ...current,
              issue: {
                ...current.issue,
                fields: {
                  ...current.issue.fields,
                  status: value.issue.fields.status,
                },
              },
            }
          if ("issues" in value && "issues" in current) {
            const previous = value.issues.find((issue) => issue.key === key)
            if (previous)
              return {
                ...current,
                issues: current.issues.map((issue) =>
                  issue.key === key
                    ? {
                        ...issue,
                        fields: {
                          ...issue.fields,
                          status: previous.fields.status,
                        },
                      }
                    : issue
                ),
              }
          }
          return current
        })
      }
      toast.error(error.message)
    },
    onSuccess: () => toast.success("Status updated"),
    onSettled: (_, __, { key }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: transitionQuery(key).queryKey }),
        client.invalidateQueries({
          queryKey: ["jira"],
          predicate: ({ queryKey }) =>
            ["detail", "search", "dashboard", "board", "activity"].includes(
              String(queryKey[1])
            ),
        }),
      ]),
  })
}
