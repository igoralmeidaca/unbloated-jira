import { usePageTitle } from "@/hooks/use-page-title"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Failure, Heading } from "@/components/common"
import { IssueTable } from "@/components/issues/issue-list"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { WorkBreakdownCard } from "@/components/work-logs/work-breakdown-card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api } from "@/lib/api"
import type { DashboardData } from "@/lib/types"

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
      <WorkBreakdownCard />
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Assigned to me</CardTitle>
          </div>
          <CardDescription>
            Filter your queue and move issues through their workflow.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {query.isError && <Failure error={query.error} />}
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
                  {query.data && (
                    <Badge
                      variant="secondary"
                      className="h-4 min-w-4 px-1 text-[10px] tabular-nums"
                    >
                      {value === "all"
                        ? query.data.issues.length
                        : (query.data.counts[value] ?? 0)}
                    </Badge>
                  )}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="overflow-hidden rounded-lg border">
            <IssueTable
              issues={issues}
              loading={query.isPending}
              filter={{
                value: text,
                onChange: setText,
                label: "Filter assigned issues",
                placeholder: "Filter issues…",
              }}
            />
          </div>
        </CardContent>
      </Card>
    </>
  )
}
