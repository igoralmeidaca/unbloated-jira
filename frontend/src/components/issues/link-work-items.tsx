import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronsUpDown, Link2, X } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { toast } from "sonner"
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import {
  invalidateIssueLinks,
  issueLinkTypesQuery,
  quickSearchQuery,
} from "@/hooks/use-data"
import { api, issuePath } from "@/lib/api"
import type { IssueLinkType } from "@/lib/types"
import { issueKeyPattern } from "@/lib/utils"

type Relationship = {
  value: string
  typeName: string
  direction: "outward" | "inward"
  label: string
}

function relationshipOptions(types: IssueLinkType[]) {
  return types.flatMap((type) => {
    const typeName = (type.name ?? "").trim()
    if (!typeName) return []
    const outward = (type.outward ?? "").trim()
    const inward = (type.inward ?? "").trim()
    const options: Relationship[] = []
    if (outward) {
      options.push({
        value: `${type.id}:outward`,
        typeName,
        direction: "outward",
        label: outward,
      })
    }
    if (inward && inward.toLowerCase() !== outward.toLowerCase()) {
      options.push({
        value: `${type.id}:inward`,
        typeName,
        direction: "inward",
        label: inward,
      })
    }
    return options
  })
}

function RelationshipPicker({
  id,
  relationship,
  options,
  onSelect,
  disabled,
}: {
  id: string
  relationship: Relationship
  options: Relationship[]
  onSelect: (value: string) => void
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full min-w-0 justify-between"
          disabled={disabled}
        >
          <span className="truncate">{relationship.label}</span>
          <ChevronsUpDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) p-0"
      >
        <Command
          aria-label="Relationship search"
          filter={(_, search, labels) =>
            labels?.some((label) =>
              label.toLowerCase().includes(search.trim().toLowerCase())
            )
              ? 1
              : 0
          }
        >
          <CommandInput
            aria-label="Search relationships"
            placeholder="Search relationships"
          />
          <CommandList>
            <CommandEmpty>No matching relationships.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  keywords={[option.label]}
                  data-checked={option.value === relationship.value}
                  onSelect={() => {
                    onSelect(option.value)
                    setOpen(false)
                  }}
                >
                  {option.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function WorkItemPicker({
  id,
  issueKey,
  selected,
  onSelect,
  disabled,
}: {
  id: string
  issueKey: string
  selected: string[]
  onSelect: (key: string) => void
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState("")
  const [debounced, setDebounced] = useState("")
  const query = input.trim()
  const exact = issueKeyPattern.test(query) ? query.toUpperCase() : undefined
  const numeric = /^\d+$/.test(query)
  const canSearch = numeric || query.length >= 2
  const term = numeric ? query : debounced
  const ready = term === query
  const search = useQuery({
    ...quickSearchQuery(term),
    enabled: open && ready && canSearch,
  })
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 200)
    return () => window.clearTimeout(timer)
  }, [query])

  const excluded = new Set([issueKey.toUpperCase(), ...selected])
  const matches = new Map<string, string>()
  if (ready && canSearch) {
    for (const issue of search.data?.issues ?? []) {
      const key = issue.key.toUpperCase()
      if (!excluded.has(key)) matches.set(key, issue.fields?.summary ?? "")
    }
  }
  const offerExact = exact && !excluded.has(exact) && !matches.has(exact)
  const searching = canSearch && (!ready || search.isFetching)
  const searchError = canSearch && ready ? search.error : null

  function pick(key: string) {
    onSelect(key)
    setInput("")
    setOpen(false)
  }

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          className="w-full justify-between"
          disabled={disabled}
        >
          Search work items
          <ChevronsUpDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) p-0"
      >
        <Command shouldFilter={false} aria-label="Work item search">
          <CommandInput
            aria-label="Search by ticket number, key, or text"
            placeholder="Search by number, key, or text"
            value={input}
            onValueChange={setInput}
          />
          <CommandList>
            {offerExact && (
              <CommandGroup>
                <CommandItem value={exact} onSelect={() => pick(exact)}>
                  Use {exact}
                </CommandItem>
              </CommandGroup>
            )}
            {matches.size > 0 && (
              <CommandGroup>
                {Array.from(matches, ([key, summary]) => (
                  <CommandItem key={key} value={key} onSelect={() => pick(key)}>
                    <Badge variant="issueKey" className="font-mono">
                      {key}
                    </Badge>
                    <span className="truncate">{summary}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {searching && (
              <div
                role="status"
                className="flex items-center gap-2 p-2 text-sm text-muted-foreground"
              >
                <Spinner /> Searching work items…
              </div>
            )}
            {searchError && (
              <div className="p-1">
                <Alert variant="destructive">
                  <AlertDescription>{searchError.message}</AlertDescription>
                </Alert>
              </div>
            )}
            {!searching && !searchError && (
              <CommandEmpty>
                {!canSearch
                  ? "Enter a ticket number, key, or text."
                  : "No available work items."}
              </CommandEmpty>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function LinkWorkItems({ issueKey }: { issueKey: string }) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const types = useQuery({ ...issueLinkTypesQuery, enabled: open })
  const relationshipId = useId()
  const pickerId = useId()
  const [choice, setChoice] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  const [failures, setFailures] = useState<{ key: string; message: string }[]>(
    []
  )
  const options = relationshipOptions(types.data?.issueLinkTypes ?? [])
  const relationship =
    options.find((option) => option.value === choice) ??
    options.find((option) => option.label.toLowerCase() === "relates to") ??
    options[0]

  const link = useMutation({
    mutationFn: async ({
      relationship,
      targets,
    }: {
      relationship: Relationship
      targets: string[]
    }) => {
      const linked: string[] = []
      const failed: typeof failures = []
      for (const targetKey of targets) {
        try {
          await api<void>(`${issuePath(issueKey)}/links`, "POST", {
            typeName: relationship.typeName,
            direction: relationship.direction,
            targetKey,
          })
          linked.push(targetKey)
        } catch (error) {
          failed.push({
            key: targetKey,
            message:
              error instanceof Error
                ? error.message
                : "Couldn’t create the link",
          })
        }
      }
      return { linked, failed }
    },
    onSuccess: async ({ linked, failed }) => {
      setSelected(failed.map(({ key }) => key))
      setFailures(failed)
      if (linked.length) {
        toast.success(
          linked.length === 1
            ? `Linked ${linked[0]}`
            : `Linked ${linked.length} work items`
        )
      }
      if (failed.length) {
        toast.error(
          failed.length === 1
            ? `Couldn’t link ${failed[0].key}`
            : `Couldn’t link ${failed.length} work items`
        )
      }
      if (linked.length)
        await invalidateIssueLinks(client, [issueKey, ...linked])
      if (!failed.length) setOpen(false)
    },
  })

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && link.isPending) return
    if (nextOpen) {
      setChoice("")
      setSelected([])
      setFailures([])
    }
    setOpen(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm">
          <Link2 data-icon="inline-start" />
          Link work item
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        showCloseButton={!link.isPending}
        onEscapeKeyDown={(event) => {
          if (link.isPending) event.preventDefault()
        }}
        onInteractOutside={(event) => {
          if (link.isPending) event.preventDefault()
        }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>Link work item</DialogTitle>
          <DialogDescription>
            Choose how other work items relate to {issueKey}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault()
            if (!relationship || !selected.length || link.isPending) return
            setFailures([])
            link.mutate({ relationship, targets: selected })
          }}
        >
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor={relationshipId}>Relationship</FieldLabel>
              {types.isPending ? (
                <div
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <Spinner /> Loading relationships…
                </div>
              ) : types.isError ? (
                <Alert variant="destructive">
                  <AlertDescription>{types.error.message}</AlertDescription>
                  <AlertAction>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={types.isFetching}
                      onClick={() => void types.refetch()}
                    >
                      {types.isFetching ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        "Retry"
                      )}
                      {types.isFetching && (
                        <span className="sr-only">Retrying</span>
                      )}
                    </Button>
                  </AlertAction>
                </Alert>
              ) : !relationship ? (
                <Alert>
                  <AlertDescription>
                    No issue link types are available in Jira.
                  </AlertDescription>
                </Alert>
              ) : (
                <RelationshipPicker
                  id={relationshipId}
                  relationship={relationship}
                  options={options}
                  onSelect={setChoice}
                  disabled={link.isPending}
                />
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={pickerId}>Work items</FieldLabel>
              <WorkItemPicker
                id={pickerId}
                issueKey={issueKey}
                selected={selected}
                onSelect={(key) =>
                  setSelected((items) =>
                    items.includes(key) ? items : [...items, key]
                  )
                }
                disabled={link.isPending}
              />
              {selected.length > 0 && (
                <ul
                  aria-label="Selected work items"
                  className="flex flex-wrap gap-2"
                >
                  {selected.map((key) => (
                    <li key={key}>
                      <Badge asChild variant="secondary">
                        <button
                          type="button"
                          aria-label={`Remove ${key}`}
                          disabled={link.isPending}
                          onClick={() => {
                            setSelected((items) =>
                              items.filter((item) => item !== key)
                            )
                            setFailures((items) =>
                              items.filter((item) => item.key !== key)
                            )
                          }}
                        >
                          {key}
                          <X data-icon="inline-end" />
                        </button>
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Field>
            {failures.length > 0 && (
              <Alert variant="destructive">
                <AlertDescription>
                  <ul className="flex list-none flex-col gap-1">
                    {failures.map(({ key, message }) => (
                      <li key={key}>
                        <strong>{key}</strong> {message}
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
          </FieldGroup>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={link.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={!relationship || !selected.length || link.isPending}
            >
              {link.isPending ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Link2 data-icon="inline-start" />
              )}
              {selected.length > 1
                ? `Link ${selected.length} work items`
                : "Create link"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
