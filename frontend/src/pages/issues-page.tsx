import { useQuery } from "@tanstack/react-query"
import {
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  PanelRight,
  Search,
} from "lucide-react"
import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Failure, Heading, LoadingRows } from "@/components/common"
import { FilterDialog, FilterList } from "@/components/filter-manager"
import { BasicSearch } from "@/components/issues/basic-search"
import { IssueTable } from "@/components/issues/issue-list"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { filtersQuery, searchQuery } from "@/hooks/use-data"
import { compileJQL } from "@/lib/jql-builder"
import type { Criteria, Filter } from "@/lib/types"

export function IssuesPage() {
  const [params] = useSearchParams()
  const id = params.get("filter") ?? ""
  const filters = useQuery({ ...filtersQuery, enabled: Boolean(id) })
  const filter = filters.data?.filters.find((entry) => entry.id === id)
  if (id && filters.isPending)
    return (
      <>
        <Heading title="Issues" />
        <LoadingRows />
      </>
    )
  return (
    <IssueSearch
      key={`${id}:${filter?.updatedAt ?? ""}`}
      filter={filter}
      id={id}
      error={id && filters.isError ? filters.error : undefined}
    />
  )
}

function IssueSearch({
  filter,
  id,
  error,
}: {
  filter?: Filter
  id: string
  error?: Error
}) {
  const [mode, setMode] = useState(filter?.mode ?? "basic")
  const [criteria, setCriteria] = useState<Criteria>(
    filter?.basicCriteria ?? {}
  )
  const [jql, setJql] = useState(filter?.jql ?? compileJQL({}))
  const [executed, setExecuted] = useState(filter?.jql ?? compileJQL({}))
  const [tokens, setTokens] = useState<(string | undefined)[]>([undefined])
  const [showFilters, setShowFilters] = useState(true)
  const [saving, setSaving] = useState(false)
  const active = mode === "basic" ? compileJQL(criteria) : jql.trim()
  const query = useQuery(searchQuery(executed, tokens.at(-1)))
  const page = query.data
  function run() {
    if (active) {
      setExecuted(active)
      setTokens([undefined])
    }
  }
  return (
    <>
      <Heading
        title="Issues"
        description={
          filter
            ? `Saved filter · ${filter.name}`
            : "Search Jira with filters or Jira Query Language."
        }
      >
        <Button
          variant="outline"
          onClick={() => setShowFilters((value) => !value)}
          aria-expanded={showFilters}
        >
          <PanelRight data-icon="inline-start" />
          Saved filters
        </Button>
      </Heading>
      {error && <Failure error={error} />}
      {id && !filter && !error && (
        <Failure
          error="This saved filter is no longer available."
          title="Filter unavailable"
        />
      )}
      <div
        className={
          showFilters
            ? "grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]"
            : "flex min-w-0 flex-col gap-5"
        }
      >
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Search criteria</CardTitle>
                  <CardDescription>
                    Without criteria, results include issues updated in the past
                    90 days.
                  </CardDescription>
                </div>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  spacing={0}
                  aria-label="Search mode"
                  value={mode}
                  onValueChange={(value) => {
                    if (value === "jql") {
                      setJql(compileJQL(criteria))
                      setMode(value)
                    }
                    if (value === "basic") setMode(value)
                  }}
                >
                  <ToggleGroupItem value="basic">Basic</ToggleGroupItem>
                  <ToggleGroupItem value="jql">JQL</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </CardHeader>
            <CardContent>
              <form
                id="issue-search-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  run()
                }}
              >
                {mode === "basic" ? (
                  <BasicSearch criteria={criteria} onChange={setCriteria} />
                ) : (
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="issue-jql">
                        Jira Query Language
                      </FieldLabel>
                      <InputGroup>
                        <InputGroupTextarea
                          id="issue-jql"
                          rows={3}
                          className="font-mono"
                          value={jql}
                          onChange={(e) => setJql(e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                              e.preventDefault()
                              run()
                            }
                          }}
                        />
                        <InputGroupAddon align="block-end">
                          <InputGroupButton
                            type="submit"
                            disabled={!active || query.isFetching}
                          >
                            <Search data-icon="inline-start" />
                            Run JQL
                          </InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                    </Field>
                  </FieldGroup>
                )}
              </form>
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2">
              <Button
                form="issue-search-form"
                type="submit"
                disabled={!active || query.isFetching}
              >
                {query.isFetching ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Search data-icon="inline-start" />
                )}
                Search
              </Button>
              <Button
                variant="outline"
                onClick={() => setSaving(true)}
                disabled={!active}
              >
                <BookmarkPlus data-icon="inline-start" />
                Save filter
              </Button>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <CardTitle>Results</CardTitle>
                {page && (
                  <Badge variant="secondary">
                    {page.issues.length} on this page
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {query.isError && <Failure error={query.error} />}
              {!query.isError && (
                <div
                  className="overflow-hidden rounded-lg border"
                  aria-busy={query.isFetching}
                >
                  <IssueTable
                    issues={page?.issues}
                    loading={query.isPending || query.isPlaceholderData}
                  />
                </div>
              )}
            </CardContent>
            {(tokens.length > 1 || page?.nextPageToken) && (
              <CardFooter className="justify-between gap-3">
                <Button
                  variant="outline"
                  disabled={tokens.length === 1 || query.isFetching}
                  onClick={() => setTokens((old) => old.slice(0, -1))}
                >
                  <ChevronLeft data-icon="inline-start" />
                  Previous
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {tokens.length}
                </span>
                <Button
                  variant="outline"
                  disabled={!page?.nextPageToken || query.isFetching}
                  onClick={() =>
                    setTokens((old) => [...old, page?.nextPageToken])
                  }
                >
                  Next
                  <ChevronRight data-icon="inline-end" />
                </Button>
              </CardFooter>
            )}
          </Card>
        </div>
        {showFilters && (
          <Card>
            <CardHeader>
              <CardTitle>Saved filters</CardTitle>
              <CardDescription>Reuse your Jira searches.</CardDescription>
            </CardHeader>
            <CardContent>
              <FilterList selected={id} />
            </CardContent>
          </Card>
        )}
      </div>
      {saving && (
        <FilterDialog
          filter={{
            id: "",
            name: "",
            mode,
            basicCriteria: criteria,
            jql: active,
            pinned: false,
          }}
          onClose={() => setSaving(false)}
        />
      )}
    </>
  )
}
