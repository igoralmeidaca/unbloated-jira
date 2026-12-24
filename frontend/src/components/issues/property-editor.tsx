import { useQuery } from "@tanstack/react-query"
import { Pencil } from "lucide-react"
import { useId, useState } from "react"
import { Failure, Picker, SearchBox, UserAvatar } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useIssueUpdate, viewerQuery } from "@/hooks/use-data"
import type { EditField, Issue, JiraUser, Node } from "@/lib/types"
import { dateLabel, labelOf } from "@/lib/utils"
import { ADF, toMarkdown } from "./adf"
import { Priority } from "./issue-list"
import { IssueTypeBadge } from "./issue-tones"
import { UserPicker } from "./user-picker"

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {}
}
export function optionValue(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value
  const data = record(value)
  if (data.accountId !== undefined) return { accountId: data.accountId }
  if (data.id !== undefined) return { id: data.id }
  if (data.key !== undefined) return { key: data.key }
  if (data.value !== undefined) return { value: data.value }
  if (data.name !== undefined) return { name: data.name }
  return value
}
const optionID = (value: unknown) => JSON.stringify(optionValue(value))
const asNode = (value: unknown) =>
  record(value).type === "doc" ? (value as Node) : undefined

function asUser(value: unknown): JiraUser | undefined {
  const item = record(value)
  if (
    typeof item.displayName === "string" &&
    typeof item.accountId === "string"
  )
    return value as JiraUser
}

function PropertyValue({
  value,
  field,
  type,
}: {
  value: unknown
  field: string
  type?: string
}) {
  const date = dateLabel(value, type)
  const person = asUser(value)
  if (person)
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <UserAvatar user={person} size="xs" />
        <span className="truncate" title={person.displayName}>
          {person.displayName}
        </span>
      </span>
    )
  if (date)
    return (
      <time
        className="truncate tabular-nums"
        dateTime={String(value)}
        title={date.title}
      >
        {date.text}
      </time>
    )
  if (field === "priority" && value) return <Priority name={labelOf(value)} />
  if (field === "issuetype" && value)
    return <IssueTypeBadge name={labelOf(value)} />
  if (Array.isArray(value) && value.length)
    return (
      <span className="flex min-w-0 flex-wrap gap-1">
        {value.map((item, index) => {
          const member = asUser(item)
          return (
            <Badge
              key={index}
              variant="gray"
              className="max-w-full"
              title={labelOf(item)}
            >
              {member && (
                <UserAvatar user={member} size="xs" className="size-4" />
              )}
              <span className="truncate">{labelOf(item)}</span>
            </Badge>
          )
        })}
      </span>
    )
  const doc = asNode(value)
  const text = doc ? toMarkdown(doc) : labelOf(value)
  return (
    <span className="truncate" title={text || undefined}>
      {text || "—"}
    </span>
  )
}

export function PropertyEditor({
  issue,
  field,
  name,
  meta,
}: {
  issue: Issue
  field: string
  name: string
  meta?: EditField
}) {
  const [editing, setEditing] = useState(false)
  const value = issue.fields[field]
  const doc = asNode(value)
  if (editing && meta)
    return (
      <div className="min-w-0 py-1">
        <Editor
          issue={issue}
          field={field}
          meta={meta}
          close={() => setEditing(false)}
        />
      </div>
    )
  const display = (
    <PropertyValue value={value} field={field} type={meta?.schema?.type} />
  )
  return (
    <div className="grid min-w-0 grid-cols-[96px_minmax(0,1fr)] items-center gap-2 py-1">
      <span className="truncate text-xs text-muted-foreground" title={name}>
        {name}
      </span>
      {meta ? (
        <Button
          variant="property"
          size="sm"
          className="h-auto min-h-7 min-w-0 justify-between px-1 py-1 text-left"
          onClick={() => setEditing(true)}
          aria-label={`Edit ${name}`}
        >
          {display}
          <Pencil
            data-icon="inline-end"
            className="shrink-0 text-muted-foreground"
          />
        </Button>
      ) : doc ? (
        <ADF document={doc} attachments={issue.fields.attachment} />
      ) : (
        <div className="flex min-w-0 items-center px-1 text-sm">{display}</div>
      )}
    </div>
  )
}

function Editor({
  issue,
  field,
  meta,
  close,
}: {
  issue: Issue
  field: string
  meta: EditField
  close: () => void
}) {
  const id = useId()
  const value = issue.fields[field]
  const type = meta.schema?.type
  const array = type === "array"
  const items = meta.schema?.items
  const custom = meta.schema?.custom ?? ""
  const doc = asNode(value)
  const rich =
    !!doc ||
    field === "description" ||
    field === "environment" ||
    type === "doc" ||
    custom.endsWith(":textarea")
  const user =
    type === "user" ||
    items === "user" ||
    field === "assignee" ||
    field === "reporter"
  const options = (meta.allowedValues ?? []).filter((item) => item !== null)
  const labels =
    field === "labels" || (array && items === "string" && !options.length)
  const cascading = custom.endsWith(":cascadingselect")
  const settable = !meta.operations?.length || meta.operations.includes("set")
  const select = !cascading && options.length > 0
  const primitive =
    [
      "number",
      "integer",
      "date",
      "datetime",
      "boolean",
      "string",
      "url",
    ].includes(type ?? "") || field === "summary"
  const reference = [
    "option",
    "priority",
    "resolution",
    "issuetype",
    "project",
    "component",
    "version",
    "issuelink",
    "securitylevel",
  ].includes(type ?? items ?? "")
  const useJSON =
    !settable ||
    (!select && !user && !rich && !labels && !primitive && !reference) ||
    cascading
  const [rawMode, setRawMode] = useState(useJSON)
  const [raw, setRaw] = useState(JSON.stringify(value ?? null, null, 2))
  const [input, setInput] = useState(() =>
    rich
      ? toMarkdown(doc) || (typeof value === "string" ? value : "")
      : Array.isArray(value)
        ? value.map(labelOf).join(", ")
        : type === "datetime" && typeof value === "string"
          ? localDateTime(value)
          : typeof value === "object"
            ? labelOf(value)
            : String(value ?? "")
  )
  const [choices, setChoices] = useState<unknown[]>(
    value == null ? [] : Array.isArray(value) && array ? value : [value]
  )
  const [error, setError] = useState("")
  const [operation, setOperation] = useState(meta.operations?.[0] ?? "set")
  const update = useIssueUpdate(issue.key)
  const viewer = useQuery({ ...viewerQuery, enabled: field === "assignee" })
  const me = viewer.data?.jiraProfile
  const [optionSearch, setOptionSearch] = useState("")
  const invalid = Boolean(error)
  const invalidControl = {
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? `${id}-error` : undefined,
  }
  const visibleOptions = [
    ...options,
    ...choices.filter(
      (choice) =>
        !options.some((option) => optionID(option) === optionID(choice))
    ),
  ]
  function submit() {
    setError("")
    let next: unknown
    try {
      if (rawMode) next = JSON.parse(raw)
      else if (rich) {
        update.mutate({ markdown: { [field]: input } }, { onSuccess: close })
        return
      } else if (select || user)
        next = array
          ? choices.map(optionValue)
          : optionValue(choices[0] ?? null)
      else if (labels)
        next = input
          .split(",")
          .map((label) => label.trim())
          .filter(Boolean)
      else if (type === "boolean") next = input === "" ? null : input === "true"
      else if (["number", "integer"].includes(type ?? ""))
        next = input.trim() === "" ? null : Number(input)
      else if (type === "datetime") next = input ? toJiraDateTime(input) : null
      else if (reference) {
        const ids = input
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
        const key = type === "issuelink" ? "key" : "id"
        next = array
          ? ids.map((item) => ({ [key]: item }))
          : ids.length
            ? { [key]: ids[0] }
            : null
      } else next = input === "" ? null : input
      if (
        typeof next === "number" &&
        (!Number.isFinite(next) ||
          (type === "integer" && !Number.isInteger(next)))
      )
        throw new Error("Enter a valid number.")
      const method = settable ? "set" : operation
      if (
        method === "set" &&
        meta.required &&
        (next == null || next === "" || (Array.isArray(next) && !next.length))
      )
        throw new Error("This field is required.")
      update.mutate(
        method === "set"
          ? { fields: { [field]: next } }
          : { update: { [field]: [{ [method]: next }] } },
        { onSuccess: close }
      )
    } catch (reason) {
      setError(
        reason instanceof SyntaxError
          ? "Enter valid JSON for this field."
          : reason instanceof Error
            ? reason.message
            : "Invalid field value."
      )
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <FieldGroup className="gap-3">
        {update.isError && (
          <Failure error={update.error} title="Couldn’t update field" />
        )}
        {!settable && (
          <Picker
            id={`${id}-op`}
            label="Operation"
            value={operation}
            options={(meta.operations ?? []).map((op) => ({
              value: op,
              label: op,
            }))}
            onChange={(op) => {
              setOperation(op)
              setRaw("null")
            }}
          />
        )}
        {rawMode ? (
          <Field data-invalid={invalid || undefined}>
            <FieldLabel htmlFor={id}>{meta.name} JSON</FieldLabel>
            <Textarea
              {...invalidControl}
              className="font-mono"
              id={id}
              rows={5}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
            <FieldDescription>
              Use the Jira JSON value for this field or operation.
            </FieldDescription>
          </Field>
        ) : user ? (
          <Field>
            <FieldLabel>{meta.name}</FieldLabel>
            <UserPicker
              label={meta.name}
              selected={array ? undefined : labelOf(choices[0])}
              selectedUser={array ? undefined : asUser(choices[0])}
              issueKey={field === "assignee" ? issue.key : undefined}
              onSelect={(person) => {
                if (array && person)
                  setChoices((old) =>
                    old.some((item) => optionID(item) === optionID(person))
                      ? old
                      : [...old, person]
                  )
                else setChoices(person ? [person] : [])
              }}
              extras={[
                ...(field === "assignee" && me
                  ? [
                      {
                        label: "Assign to me",
                        user: me,
                        onSelect: () =>
                          update.mutate(
                            {
                              fields: { assignee: { accountId: me.accountId } },
                            },
                            { onSuccess: close }
                          ),
                      },
                    ]
                  : []),
                ...(!array && !meta.required
                  ? [{ label: "Unassigned", onSelect: () => setChoices([]) }]
                  : []),
              ]}
            />
            {array &&
              choices.map((person) => (
                <Button
                  key={optionID(person)}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setChoices((old) =>
                      old.filter((item) => optionID(item) !== optionID(person))
                    )
                  }
                >
                  <UserAvatar user={asUser(person)} size="xs" />
                  Remove {labelOf(person)}
                </Button>
              ))}
          </Field>
        ) : select && array ? (
          <FieldSet>
            <FieldLegend variant="label">{meta.name}</FieldLegend>
            <SearchBox
              label={`Search ${meta.name}`}
              value={optionSearch}
              onChange={setOptionSearch}
              autoFocus
            />
            <FieldGroup className="max-h-60 gap-2 overflow-y-auto p-1">
              {visibleOptions
                .filter((option) =>
                  labelOf(option)
                    .toLowerCase()
                    .includes(optionSearch.trim().toLowerCase())
                )
                .map((option) => (
                  <Field key={optionID(option)} orientation="horizontal">
                    <FieldLabel className="flex items-center gap-2">
                      <Checkbox
                        checked={choices.some(
                          (item) => optionID(item) === optionID(option)
                        )}
                        onCheckedChange={(checked) =>
                          setChoices(
                            checked
                              ? [...choices, option]
                              : choices.filter(
                                  (item) => optionID(item) !== optionID(option)
                                )
                          )
                        }
                      />
                      {labelOf(option)}
                    </FieldLabel>
                  </Field>
                ))}
            </FieldGroup>
          </FieldSet>
        ) : select ? (
          <Picker
            id={id}
            label={meta.name}
            value={String(
              visibleOptions.findIndex(
                (option) => optionID(option) === optionID(choices[0])
              )
            )}
            onChange={(index) =>
              setChoices(index === "-1" ? [] : [visibleOptions[Number(index)]])
            }
            options={[
              ...(!meta.required || choices.length === 0
                ? [{ value: "-1", label: "None" }]
                : []),
              ...visibleOptions.map((option, index) => ({
                value: String(index),
                label: labelOf(option) || String(index),
              })),
            ]}
          />
        ) : type === "boolean" ? (
          <Picker
            id={id}
            label={meta.name}
            value={input}
            onChange={setInput}
            options={[
              { value: "true", label: "Yes" },
              { value: "false", label: "No" },
            ]}
          />
        ) : (
          <Field data-invalid={invalid || undefined}>
            <FieldLabel htmlFor={id}>{meta.name}</FieldLabel>
            {rich ? (
              <Textarea
                {...invalidControl}
                id={id}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                rows={5}
              />
            ) : (
              <Input
                {...invalidControl}
                id={id}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                type={
                  type === "datetime"
                    ? "datetime-local"
                    : type === "integer"
                      ? "number"
                      : ["number", "date", "url"].includes(type ?? "")
                        ? type
                        : "text"
                }
                step={type === "number" ? "any" : undefined}
              />
            )}
            {(rich || labels || reference) && (
              <FieldDescription>
                {rich
                  ? "Markdown formatting is supported."
                  : labels
                    ? "Separate values with commas."
                    : "Use Jira IDs or an issue key where supported."}
              </FieldDescription>
            )}
          </Field>
        )}
        {error && (
          <FieldDescription
            id={`${id}-error`}
            role="alert"
            className="text-destructive"
          >
            {error}
          </FieldDescription>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={update.isPending}>
            {update.isPending && <Spinner data-icon="inline-start" />}Save
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          {!useJSON && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setRawMode((mode) => !mode)}
            >
              {rawMode ? "Use field editor" : "Edit JSON"}
            </Button>
          )}
        </div>
      </FieldGroup>
    </form>
  )
}

function localDateTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}
function toJiraDateTime(value: string) {
  return new Date(value).toISOString().replace("Z", "+0000")
}
