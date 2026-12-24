import { cn } from "@/lib/utils"
import { usePageTitle } from "@/hooks/use-page-title"
import { useQuery } from "@tanstack/react-query"
import { ArrowUp, Circle, CircleDot, Inbox } from "lucide-react"
import { useState } from "react"
import { Failure, Heading, SearchBox } from "@/components/common"
import { IssueTable } from "@/components/issues/issue-list"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { FieldGroup } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import type { DashboardData } from "@/lib/types"

const metrics = [
  {
    key: "open",
    label: "Assigned open",
    description: "Across all projects",
    Icon: Inbox,
    tone: "bg-lavender text-violet",
  },
  {
    key: "indeterminate",
    label: "In progress",
    description: "Work underway",
    Icon: CircleDot,
    tone: "bg-peach text-orange",
  },
  {
    key: "new",
    label: "To do",
    description: "Waiting to start",
    Icon: Circle,
    tone: "bg-sky text-blue",
  },
  {
    key: "high",
    label: "High priority",
    description: "High and highest open issues",
    Icon: ArrowUp,
    tone: "bg-rose text-red",
  },
]
const categories = [
  { value: "all", label: "All" },
  { value: "new", label: "To do" },
  { value: "indeterminate", label: "In progress" },
  { value: "done", label: "Done" },
]

export function DashboardPage() {
  usePageTitle("Dashboard")
  const [status, setStatus] = useState("all")
  const [text, setText] = useState("")
  const query = useQuery({
    queryKey: ["jira", "dashboard"],
    queryFn: ({ signal }) =>
      api<DashboardData>("/jira/dashboard", "GET", undefined, signal),
  })
  const issues = query.data?.issues.filter(
    (issue) =>
      (status === "all" ||
        issue.fields.status?.statusCategory?.key === status) &&
      `${issue.key} ${issue.fields.summary}`
        .toLowerCase()
        .includes(text.toLowerCase().trim())
  )
  return (
    <>
      <Heading
        title="Dashboard"
        description="A snapshot of the Jira work assigned to you."
      />
      {query.isError && <Failure error={query.error} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ key, label, description, Icon, tone }) => (
          <Card key={key} size="sm">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{label}</CardTitle>
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-lg",
                    tone
                  )}
                >
                  <Icon className="size-4" />
                </span>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {query.isPending ? (
                <Skeleton className="h-8 w-12" />
              ) : (
                <p className="text-3xl leading-none font-semibold tracking-tight">
                  {query.data?.counts[key] ?? "—"}
                </p>
              )}
              <CardDescription>{description}</CardDescription>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Assigned to me</CardTitle>
            {query.data && <Badge variant="secondary">{issues?.length}</Badge>}
          </div>
          <CardDescription>
            Filter your queue and move issues through their workflow.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap justify-between gap-3">
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={0}
              value={status}
              aria-label="Status filter"
              onValueChange={(value) => value && setStatus(value)}
            >
              {categories.map(({ value, label }) => (
                <ToggleGroupItem key={value} value={value}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <FieldGroup className="w-full sm:w-64">
              <SearchBox
                label="Filter assigned issues"
                placeholder="Filter issues…"
                value={text}
                onChange={setText}
              />
            </FieldGroup>
          </div>
          <div className="overflow-hidden rounded-lg border">
            <IssueTable issues={issues} loading={query.isPending} />
          </div>
        </CardContent>
      </Card>
    </>
  )
}
