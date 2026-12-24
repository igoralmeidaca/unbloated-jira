import { usePageTitle } from "@/hooks/use-page-title"
import { IssueTypeBadge } from "@/components/issues/issue-tones"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Copy, ExternalLink, Pencil, RefreshCw } from "lucide-react"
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
import { StatusBadge } from "@/components/issues/issue-list"
import { Properties } from "@/components/issues/templates"
import { Badge } from "@/components/ui/badge"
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
import { rememberIssue } from "@/components/layout/command-search"
import type { IssueDetail } from "@/lib/types"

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
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.9fr)_minmax(18rem,1fr)]">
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
      accountId={viewer.data?.jiraProfile?.accountId}
      jiraSiteUrl={viewer.data?.jiraSiteUrl}
      refreshing={detail.isFetching}
      refresh={refresh}
    />
  )
}

function IssueContent({
  detail,
  accountId,
  jiraSiteUrl,
  refreshing,
  refresh,
}: {
  detail: IssueDetail
  accountId?: string
  jiraSiteUrl?: string
  refreshing: boolean
  refresh: () => Promise<void>
}) {
  const { issue } = detail
  const [summary, setSummary] = useState<string>()
  const [description, setDescription] = useState<string>()
  const [tab, setTab] = useState("comments")
  const update = useIssueUpdate(issue.key)
  const fields = issue.fields
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(issue.key)
      toast.success(`Copied ${issue.key}`)
    } catch {
      toast.error("Couldn’t copy the issue key")
    }
  }
  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/issues">
              <ArrowLeft data-icon="inline-start" />
              Issues
            </Link>
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void copyKey()}>
              <Copy data-icon="inline-start" />
              Copy key
            </Button>
            {jiraSiteUrl && (
              <Button variant="outline" size="sm" asChild>
                <a
                  href={`${jiraSiteUrl}/browse/${encodeURIComponent(issue.key)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink data-icon="inline-start" />
                  Open in Jira
                </a>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              {refreshing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCw data-icon="inline-start" />
              )}
              Refresh
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="issueKey" className="font-mono">
            {issue.key}
          </Badge>
          {fields.issuetype && <IssueTypeBadge name={fields.issuetype.name} />}
          <StatusBadge status={fields.status} />
        </div>
        {summary === undefined ? (
          <div className="flex items-start gap-2">
            <h1 className="min-w-0 text-3xl font-semibold tracking-tight wrap-break-word">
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
        {fields.project && (
          <p className="text-sm text-muted-foreground">{fields.project.name}</p>
        )}
      </div>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.9fr)_minmax(18rem,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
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
                      <FieldLabel
                        htmlFor="edit-description"
                        className="sr-only"
                      >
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
                        {update.isPending && (
                          <Spinner data-icon="inline-start" />
                        )}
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
                      accountId={accountId}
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
        <Properties detail={detail} />
      </div>
    </>
  )
}
