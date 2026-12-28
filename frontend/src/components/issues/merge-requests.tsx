import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Pin,
  Settings,
} from "lucide-react"
import { useState } from "react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import { Failure, LoadingRows, Nothing } from "@/components/common"
import { toneDot } from "@/components/issues/issue-tones"
import { GitLabGroupsInput } from "@/components/settings/gitlab-groups-input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  gitlabMergeRequestsQuery,
  gitlabSettingsQuery,
  viewerQuery,
} from "@/hooks/use-data"
import { api } from "@/lib/api"
import type {
  GitLabMergeRequest,
  GitLabSettings,
  Viewer,
} from "@/lib/types"
import { cn } from "@/lib/utils"

const statusGroups: {
  state: GitLabMergeRequest["state"]
  label: string
  variant: "green" | "violet" | "red"
}[] = [
  { state: "open", label: "Open", variant: "green" },
  { state: "merged", label: "Merged", variant: "violet" },
  { state: "closed", label: "Closed", variant: "red" },
]

function QuickGitLabSettings({
  config,
  onSaved,
}: {
  config: GitLabSettings
  onSaved: () => void
}) {
  const [groups, setGroups] = useState<string[]>(config.groups)
  const [autoFind, setAutoFind] = useState(config.autoFind)
  const client = useQueryClient()

  const save = useMutation({
    mutationFn: () =>
      api<GitLabSettings>("/settings/gitlab", "PUT", {
        baseUrl: config.baseUrl,
        token: "",
        groups,
        autoFind,
        insecureSkipVerify: config.insecureSkipVerify,
      }),
    onSuccess: async (saved) => {
      client.setQueryData(gitlabSettingsQuery.queryKey, saved)
      client.setQueryData<Viewer>(
        viewerQuery.queryKey,
        (old) =>
          old && {
            ...old,
            gitlabConfigured: saved.configured,
            gitlabAutoFind: saved.autoFind,
          }
      )
      await client.invalidateQueries({ queryKey: ["gitlab", "merge-requests"] })
      toast.success("GitLab settings saved")
      onSaved()
    },
  })

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!save.isPending) save.mutate()
      }}
    >
      {save.isError && (
        <Failure error={save.error} title="Couldn’t save GitLab settings" />
      )}
      <FieldGroup className="gap-4">
        <Field data-disabled={save.isPending || undefined}>
          <FieldLabel htmlFor="quick-gitlab-groups">Groups to search</FieldLabel>
          <GitLabGroupsInput
            id="quick-gitlab-groups"
            groups={groups}
            onChange={setGroups}
            disabled={save.isPending}
          />
          <FieldDescription>
            Subgroups are included automatically.
          </FieldDescription>
        </Field>
        <Field orientation="horizontal" data-disabled={save.isPending || undefined}>
          <FieldContent>
            <FieldLabel htmlFor="quick-gitlab-auto-find">
              Automatically find merge requests
            </FieldLabel>
            <FieldDescription>
              Load merge requests automatically when opening an issue.
            </FieldDescription>
          </FieldContent>
          <Switch
            id="quick-gitlab-auto-find"
            checked={autoFind}
            disabled={save.isPending}
            onCheckedChange={setAutoFind}
          />
        </Field>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          Save settings
        </Button>
      </FieldGroup>
      <Separator />
      <Button variant="link" size="sm" className="w-fit px-0" asChild>
        <Link to="/settings?tab=connections" onClick={onSaved}>
          Manage GitLab connection in Settings
        </Link>
      </Button>
    </form>
  )
}

export function MergeRequests({
  issueKey,
  collapsed,
  collapseDisabled,
  onToggleCollapse,
  pinned = true,
  pinDisabled = false,
  onTogglePin,
  className,
}: {
  issueKey: string
  collapsed: boolean
  collapseDisabled: boolean
  onToggleCollapse: () => void
  pinned?: boolean
  pinDisabled?: boolean
  onTogglePin?: () => void
  className?: string
}) {
  const [sheetOpen, setSheetOpen] = useState(false)

  const mergeRequests = useQuery({
    ...gitlabMergeRequestsQuery(issueKey),
    enabled: !collapsed,
  })
  const settings = useQuery({
    ...gitlabSettingsQuery,
    enabled: sheetOpen,
  })

  const grouped = statusGroups
    .map((group) => ({
      ...group,
      items: (mergeRequests.data?.mergeRequests ?? []).filter(
        (mr) => mr.state === group.state
      ),
    }))
    .filter((group) => group.items.length > 0)

  return (
    <section
      aria-labelledby="issue-merge-requests-heading"
      className={cn("min-w-0 rounded-2xl border bg-tray p-1.5", className)}
    >
      <header className="flex min-w-0 items-center justify-between gap-2 px-2 py-1">
        <h2
          id="issue-merge-requests-heading"
          className="min-w-0 text-sm font-semibold"
        >
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="-ml-2 font-semibold aria-expanded:bg-transparent hover:bg-accent"
            aria-expanded={!collapsed}
            aria-controls="issue-merge-requests-body"
            disabled={collapseDisabled}
            onClick={onToggleCollapse}
          >
            Merge requests
            <ChevronDown
              data-icon="inline-end"
              className={cn("transition-transform", collapsed && "-rotate-90")}
            />
          </Button>
        </h2>
        <div className="flex items-center gap-0.5">
          {onTogglePin && (
            <Button
              variant={pinned ? "brandSoft" : "ghost"}
              size="icon-xs"
              aria-label={
                pinned
                  ? "Unpin merge requests card while scrolling"
                  : "Pin merge requests card while scrolling"
              }
              title={pinned ? "Unpin while scrolling" : "Pin while scrolling"}
              aria-pressed={pinned}
              disabled={pinDisabled}
              onClick={onTogglePin}
            >
              <Pin
                className={pinned ? "fill-current" : "text-muted-foreground"}
              />
            </Button>
          )}
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Configure GitLab merge requests"
                title="Configure GitLab merge requests"
              >
                <Settings />
              </Button>
            </SheetTrigger>
            <SheetContent className="overflow-y-auto sm:max-w-md">
              <SheetHeader>
                <SheetTitle>GitLab merge requests</SheetTitle>
                <SheetDescription>
                  Choose which GitLab groups to search and whether to load merge
                  requests automatically.
                </SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-5">
                {settings.isError && <Failure error={settings.error} />}
                {settings.isPending && <LoadingRows count={3} />}
                {settings.data && (
                  <QuickGitLabSettings
                    key={`${settings.data.baseUrl}:${settings.data.groups.join(",")}:${settings.data.autoFind}`}
                    config={settings.data}
                    onSaved={() => setSheetOpen(false)}
                  />
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <div
        id="issue-merge-requests-body"
        hidden={collapsed}
        className={cn(
          "flex flex-col gap-3 rounded-xl border bg-card p-3",
          pinned && "lg:max-h-[calc(100svh-12rem)] lg:overflow-y-auto"
        )}
      >
        {!collapsed && mergeRequests.isPending && (
          <div
            className="flex flex-col gap-2"
            aria-label="Loading merge requests"
            role="status"
          >
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-full" />
          </div>
        )}
        {!collapsed && mergeRequests.isError && (
          <Failure
            error={mergeRequests.error}
            title="Couldn’t load merge requests"
          />
        )}
        {!collapsed && mergeRequests.data && (
          <>
            {mergeRequests.data.errors.length > 0 && (
              <Alert>
                <AlertTriangle />
                <AlertDescription>
                  Some groups could not be searched:{" "}
                  {mergeRequests.data.errors.map((e) => e.group).join(", ")}.
                </AlertDescription>
              </Alert>
            )}
            {grouped.length === 0 ? (
              <Nothing
                title={`No merge requests matched ${mergeRequests.data.searchTerm}`}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {grouped.map((group) => (
                  <div key={group.state} className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <Badge variant={group.variant}>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full",
                            toneDot[group.variant]
                          )}
                        />
                        {group.label}
                        <span className="tabular-nums opacity-80">
                          {group.items.length}
                        </span>
                      </Badge>
                    </div>
                    <ul className="flex flex-col gap-1">
                      {group.items.map((mr) => (
                        <li key={mr.id} className="min-w-0">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              {mr.webUrl ? (
                                <a
                                  href={mr.webUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                                >
                                  <span className="flex min-w-0 items-baseline gap-1.5">
                                    <span className="truncate font-medium">
                                      {mr.projectName}
                                    </span>
                                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                      !{mr.iid}
                                    </span>
                                  </span>
                                  <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
                                </a>
                              ) : (
                                <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm">
                                  <span className="flex min-w-0 items-baseline gap-1.5">
                                    <span className="truncate font-medium">
                                      {mr.projectName}
                                    </span>
                                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                      !{mr.iid}
                                    </span>
                                  </span>
                                </div>
                              )}
                            </TooltipTrigger>
                            <TooltipContent side="left" className="max-w-xs">
                              {mr.draft ? `Draft · ${mr.title}` : mr.title}
                            </TooltipContent>
                          </Tooltip>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
