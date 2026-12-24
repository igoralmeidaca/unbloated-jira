import { useQuery } from "@tanstack/react-query"
import { ChevronDown } from "lucide-react"
import { useState } from "react"
import { Failure, SearchBox } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { metaQuery } from "@/hooks/use-data"
import type { Criteria, JiraUser } from "@/lib/types"
import { UserPicker } from "./user-picker"

interface Choice {
  value: string
  label: string
}
function MultiFilter({
  label,
  selected = [],
  options,
  onChange,
}: {
  label: string
  selected?: string[]
  options: Choice[]
  onChange: (values: string[]) => void
}) {
  const [text, setText] = useState("")
  const matches = options.filter((option) =>
    option.label.toLowerCase().includes(text.trim().toLowerCase())
  )
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Popover
        onOpenChange={(open) => {
          if (!open) setText("")
        }}
      >
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            aria-label={label}
            className="w-full justify-between"
          >
            {selected.length ? (
              <Badge variant="secondary">{selected.length} selected</Badge>
            ) : (
              <span className="text-muted-foreground">Any</span>
            )}
            <ChevronDown data-icon="inline-end" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60">
          <FieldSet>
            <FieldLegend variant="label">{label}</FieldLegend>
            <SearchBox
              label={`Search ${label.toLowerCase()}`}
              autoFocus
              value={text}
              onChange={setText}
            />
            <FieldGroup className="max-h-60 gap-2 overflow-y-auto p-1">
              {matches.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No matching options.
                </p>
              )}
              {matches.map((option) => (
                <Field orientation="horizontal" key={option.value}>
                  <FieldLabel className="flex items-center gap-2">
                    <Checkbox
                      checked={selected.includes(option.value)}
                      onCheckedChange={(checked) =>
                        onChange(
                          checked
                            ? [...selected, option.value]
                            : selected.filter((item) => item !== option.value)
                        )
                      }
                    />
                    {option.label}
                  </FieldLabel>
                </Field>
              ))}
              {!!selected.length && (
                <Button variant="ghost" size="sm" onClick={() => onChange([])}>
                  Clear
                </Button>
              )}
            </FieldGroup>
          </FieldSet>
        </PopoverContent>
      </Popover>
    </Field>
  )
}

const names = (values: { name: string }[]) =>
  Array.from(new Set(values.map((value) => value.name)))
    .sort()
    .map((name) => ({ value: name, label: name }))

export function BasicSearch({
  criteria,
  onChange,
}: {
  criteria: Criteria
  onChange: (value: Criteria) => void
}) {
  const meta = useQuery(metaQuery)
  const [picked, setPicked] = useState<JiraUser>()
  const selectedUser =
    picked?.accountId === criteria.assignee ? picked : undefined
  const assigneeLabel =
    criteria.assignee === "currentUser()"
      ? "Assigned to me"
      : criteria.assignee === "EMPTY"
        ? "Unassigned"
        : selectedUser?.displayName || criteria.assignee || "Any assignee"
  return (
    <>
      {meta.isError && (
        <Failure error={meta.error} title="Couldn’t load Jira options" />
      )}
      <FieldGroup className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {meta.isPending &&
          Array.from({ length: 4 }, (_, i) => (
            <Skeleton className="h-14" key={i} />
          ))}
        {meta.data && (
          <>
            <MultiFilter
              label="Project"
              selected={criteria.projects}
              options={meta.data.projects.map((project) => ({
                value: project.key,
                label: project.name,
              }))}
              onChange={(projects) => onChange({ ...criteria, projects })}
            />
            <MultiFilter
              label="Status"
              selected={criteria.statuses}
              options={names(meta.data.statuses)}
              onChange={(statuses) => onChange({ ...criteria, statuses })}
            />
            <MultiFilter
              label="Issue type"
              selected={criteria.issueTypes}
              options={names(meta.data.issueTypes)}
              onChange={(issueTypes) => onChange({ ...criteria, issueTypes })}
            />
            <MultiFilter
              label="Priority"
              selected={criteria.priorities}
              options={names(meta.data.priorities)}
              onChange={(priorities) => onChange({ ...criteria, priorities })}
            />
          </>
        )}
        <Field>
          <FieldLabel>Assignee</FieldLabel>
          <UserPicker
            label="Assignee"
            selected={assigneeLabel}
            selectedUser={selectedUser}
            onSelect={(user) => {
              if (user) setPicked(user)
              onChange({ ...criteria, assignee: user?.accountId })
            }}
            extras={[
              {
                label: "Any assignee",
                onSelect: () => onChange({ ...criteria, assignee: undefined }),
              },
              {
                label: "Assigned to me",
                onSelect: () =>
                  onChange({ ...criteria, assignee: "currentUser()" }),
              },
              {
                label: "Unassigned",
                onSelect: () => onChange({ ...criteria, assignee: "EMPTY" }),
              },
            ]}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="criteria-text">Contains text</FieldLabel>
          <Input
            id="criteria-text"
            value={criteria.text ?? ""}
            placeholder="Search title and description"
            onChange={(e) => onChange({ ...criteria, text: e.target.value })}
          />
        </Field>
      </FieldGroup>
    </>
  )
}
