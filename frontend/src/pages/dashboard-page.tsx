import { usePageTitle } from "@/hooks/use-page-title"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Failure, Heading } from "@/components/common"
import { IssueTable } from "@/components/issues/issue-list"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { WorkBreakdownCard } from "@/components/work-logs/work-breakdown-card"
import { api } from "@/lib/api"
import type { DashboardData } from "@/lib/types"

export function DashboardPage() {
  usePageTitle("Dashboard")
  const [text, setText] = useState("")
  const query = useQuery({
    queryKey: ["jira", "dashboard"],
    queryFn: ({ signal }) =>
      api<DashboardData>("/jira/dashboard", "GET", undefined, signal),
  })
  const issues = query.data?.issues.filter((issue) =>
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
