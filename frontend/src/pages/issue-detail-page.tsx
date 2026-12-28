import { usePageTitle } from "@/hooks/use-page-title"
import { IssueTypeBadge } from "@/components/issues/issue-tones"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, ExternalLink, Pencil, RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { toast } from "sonner"
import { Failure, LoadingRows } from "@/components/common"
import { ADF, toMarkdown } from "@/components/issues/adf"
import {
  Attachments,
  ActivityPanel,
  CommentsPanel,
  LinkedItems,
} from "@/components/issues/issue-panels"
import { Properties } from "@/components/issues/templates"
import { TimeTracking } from "@/components/issues/time-tracking"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { detailQuery, useIssueUpdate, viewerQuery } from "@/hooks/use-data"
import { usePreferences } from "@/hooks/use-preferences"
import { rememberIssue } from "@/components/layout/command-search"
import type { IssueDetail, JiraUser } from "@/lib/types"
import { cn } from "@/lib/utils"

export function IssueDetailPage() {
  const { key = "" } = useParams()
  const issueKey = key.toUpperCase()
  const detail = useQuery(detailQuery(issueKey))
  usePageTitle(
    detail.data
      ? `${detail.data.issue.key} · ${detail.data.issue.fields.summary}`
      : issueKey
  )
  const viewer = useQuery(viewerQuery)
  const client = useQueryClient()
  useEffect(() => {
    if (detail.data && viewer.data)
      rememberIssue(viewer.data.id, detail.data.issue)
  }, [detail.data, viewer.data])
  async function refresh() {
    const [result] = await Promise.all([
      detail.refetch(),
      client.invalidateQueries({
        queryKey: ["jira"],
        predicate: ({ queryKey }) =>
          queryKey[2] === issueKey &&
          ["comments", "activity", "transitions"].includes(String(queryKey[1])),
      }),
    ])
    if (result.isError) toast.error(result.error.message)
  }
  if (detail.isError && !detail.data)
    return <Failure error={detail.error} title="Couldn’t open this issue" />
  if (!detail.data)
    return (
      <>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-9 w-3/4" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-40 w-full" />
            <LoadingRows />
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      </>
    )
  return (
    <IssueContent
      key={issueKey}
      detail={detail.data}
      currentUser={
        viewer.data?.jiraProfile ?? {
          accountId: "",
          displayName: viewer.data?.name ?? "You",
        }
      }
      jiraSiteUrl={viewer.data?.jiraSiteUrl}
      refreshing={detail.isFetching}
      refresh={refresh}
    />
  )
}

function IssueContent({
  detail,
  currentUser,
  jiraSiteUrl,
  refreshing,
  refresh,
}: {
  detail: IssueDetail
  currentUser: JiraUser
  jiraSiteUrl?: string
  refreshing: boolean
  refresh: () => Promise<void>
}) {
  const { issue } = detail
  const [summary, setSummary] = useState<string>()
  const [description, setDescription] = useState<string>()
  const [tab, setTab] = useState("comments")
  const update = useIssueUpdate(issue.key)
  const { preferences, save: savePreferences } = usePreferences()
  const fields = issue.fields
  const detailPreferenceDisabled = !preferences.isSuccess || savePreferences.isPending
  const pinnedProperties =
    preferences.data?.pinnedDetailCards?.properties ?? true
  const pinnedTimeTracking =
    preferences.data?.pinnedDetailCards?.timeTracking ?? true
  const collapsedProperties =
    preferences.data?.collapsedDetailCards?.properties ?? false
  const collapsedTimeTracking =
    preferences.data?.collapsedDetailCards?.timeTracking ?? false
  const bothPinned = pinnedProperties && pinnedTimeTracking
  const singlePinned = pinnedProperties !== pinnedTimeTracking
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(issue.key)
      toast.success(`Copied ${issue.key}`)
    } catch {
      toast.error("Couldn’t copy the issue key")
    }
  }
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-1">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <Breadcrumb className="min-w-0">
            <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-2">
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to="/issues">Issues</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              {fields.project && (
                <>
                  <BreadcrumbSeparator>/</BreadcrumbSeparator>
                  <BreadcrumbItem className="min-w-0">
                    <span className="truncate" title={fields.project.name}>
                      {fields.project.name}
                    </span>
                  </BreadcrumbItem>
                </>
              )}
              {fields.issuetype && (
                <>
                  <BreadcrumbSeparator>/</BreadcrumbSeparator>
                  <BreadcrumbItem>
                    <IssueTypeBadge name={fields.issuetype.name} />
                  </BreadcrumbItem>
                </>
              )}
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem>
                <BreadcrumbPage className="whitespace-nowrap">
                  <Badge variant="issueKey" className="font-mono">
                    {issue.key}
                  </Badge>
                </BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant="ghost"
              size="xs"
              aria-label="Copy key"
              title="Copy key"
              onClick={() => void copyKey()}
            >
              <Copy data-icon="inline-start" />
              <span className="hidden xl:inline">Copy key</span>
            </Button>
            {jiraSiteUrl && (
              <Button variant="ghost" size="xs" asChild>
                <a
                  href={`${jiraSiteUrl}/browse/${encodeURIComponent(issue.key)}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open in Jira"
                  title="Open in Jira"
                >
                  <ExternalLink data-icon="inline-start" />
                  <span className="hidden xl:inline">Open in Jira</span>
                </a>
              </Button>
            )}
            <Separator
              orientation="vertical"
              className="mx-1 h-4 self-center"
            />
            <Button
              variant="ghost"
              size="xs"
              disabled={refreshing}
              aria-label="Refresh"
              title="Refresh"
              onClick={() => void refresh()}
            >
              {refreshing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCw data-icon="inline-start" />
              )}
              <span className="hidden xl:inline">Refresh</span>
            </Button>
          </div>
        </div>
        {summary === undefined ? (
          <div className="flex items-start gap-2">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight text-balance wrap-break-word">
              {fields.summary}
            </h1>
            {detail.editmeta.fields?.summary && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Edit summary"
                onClick={() => setSummary(fields.summary)}
              >
                <Pencil />
              </Button>
            )}
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (summary.trim())
                update.mutate(
                  { fields: { summary: summary.trim() } },
                  { onSuccess: () => setSummary(undefined) }
                )
            }}
          >
            <FieldGroup className="gap-2">
              <Field>
                <FieldLabel htmlFor="edit-summary">Summary</FieldLabel>
                <Input
                  autoFocus
                  id="edit-summary"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  required
                  maxLength={255}
                />
              </Field>
              <Field orientation="horizontal">
                <Button
                  type="submit"
                  disabled={update.isPending || !summary.trim()}
                >
                  {update.isPending && <Spinner data-icon="inline-start" />}Save
                  summary
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSummary(undefined)}
                >
                  Cancel
                </Button>
              </Field>
            </FieldGroup>
          </form>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <CardTitle>Description</CardTitle>
              {detail.editmeta.fields?.description &&
                description === undefined && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setDescription(toMarkdown(fields.description))
                    }
                  >
                    <Pencil data-icon="inline-start" />
                    Edit
                  </Button>
                )}
            </div>
          </CardHeader>
          <CardContent>
            {description === undefined ? (
              <ADF
                document={fields.description}
                attachments={fields.attachment}
                mediaIds={detail.mediaIds}
              />
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  if (description === toMarkdown(fields.description)) {
                    setDescription(undefined)
                    return
                  }
                  update.mutate(
                    { markdown: { description } },
                    { onSuccess: () => setDescription(undefined) }
                  )
                }}
              >
                <FieldGroup className="gap-3">
                  <Field>
                    <FieldLabel htmlFor="edit-description" className="sr-only">
                      Description
                    </FieldLabel>
                    <Textarea
                      autoFocus
                      id="edit-description"
                      rows={10}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                    <FieldDescription>
                      Markdown formatting is supported.
                    </FieldDescription>
                  </Field>
                  <Field orientation="horizontal">
                    <Button type="submit" disabled={update.isPending}>
                      {update.isPending && <Spinner data-icon="inline-start" />}
                      Save description
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setDescription(undefined)}
                    >
                      Cancel
                    </Button>
                  </Field>
                </FieldGroup>
              </form>
            )}
          </CardContent>
        </Card>
        <Attachments attachments={fields.attachment ?? []} />
        <LinkedItems
          issue={issue}
          children={detail.children}
          token={detail.childrenNextPageToken}
        />
        <Card>
          <CardHeader>
            <CardTitle>Discussion and history</CardTitle>
            <CardDescription>
              Read the conversation or review Jira field changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs value={tab} onValueChange={setTab} className="gap-4">
              <TabsList>
                <TabsTrigger value="comments">Comments</TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>
              <TabsContent value="comments">
                {tab === "comments" && (
                  <CommentsPanel
                    issueKey={issue.key}
                    currentUser={currentUser}
                    attachments={fields.attachment}
                    mediaIds={detail.mediaIds}
                  />
                )}
              </TabsContent>
              <TabsContent value="activity">
                {tab === "activity" && <ActivityPanel issueKey={issue.key} />}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
      <aside
        className={cn(
          "flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1",
          bothPinned
            ? "self-start lg:sticky lg:top-4"
            : singlePinned
              ? "lg:self-stretch"
              : "self-start"
        )}
      >
        <Properties
          collapsed={collapsedProperties}
          collapseDisabled={detailPreferenceDisabled}
          onToggleCollapse={() =>
            savePreferences.mutate({
              collapsedDetailCards: { properties: !collapsedProperties },
            })
          }
          detail={detail}
          pinned={pinnedProperties}
          pinDisabled={detailPreferenceDisabled}
          className={
            pinnedProperties && !pinnedTimeTracking
              ? "z-10 lg:sticky lg:top-4"
              : undefined
          }
          onTogglePin={() =>
            savePreferences.mutate({
              pinnedDetailCards: { properties: !pinnedProperties },
            })
          }
        />
        <TimeTracking
          collapsed={collapsedTimeTracking}
          collapseDisabled={detailPreferenceDisabled}
          onToggleCollapse={() =>
            savePreferences.mutate({
              collapsedDetailCards: { timeTracking: !collapsedTimeTracking },
            })
          }
          detail={detail}
          pinned={pinnedTimeTracking}
          pinDisabled={detailPreferenceDisabled}
          className={
            !pinnedProperties && pinnedTimeTracking
              ? "lg:sticky lg:top-4"
              : undefined
          }
          onTogglePin={() =>
            savePreferences.mutate({
              pinnedDetailCards: { timeTracking: !pinnedTimeTracking },
            })
          }
        />
      </aside>
    </div>
  )
}
