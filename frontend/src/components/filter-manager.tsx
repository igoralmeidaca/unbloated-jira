import { useQuery } from "@tanstack/react-query"
import {
  Bookmark,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { Link } from "react-router-dom"
import { Failure, LoadingRows, Nothing } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { filtersQuery, useFilterMutation } from "@/hooks/use-data"
import { BasicSearch } from "@/components/issues/basic-search"
import { compileJQL } from "@/lib/jql-builder"
import type { Filter } from "@/lib/types"

export function FilterDialog({
  filter,
  onClose,
}: {
  filter: Filter
  onClose: () => void
}) {
  const [name, setName] = useState(filter.name)
  const [jql, setJql] = useState(filter.jql)
  const [mode, setMode] = useState(filter.mode)
  const [criteria, setCriteria] = useState(filter.basicCriteria)
  const save = useFilterMutation()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {filter.id ? "Edit saved filter" : "Save filter"}
          </DialogTitle>
          <DialogDescription>
            Save this search for quick access across the workspace.
          </DialogDescription>
        </DialogHeader>
        {save.isError && (
          <Failure error={save.error} title="Couldn’t save filter" />
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate(
              {
                filter: {
                  ...filter,
                  name,
                  jql: mode === "basic" ? compileJQL(criteria) : jql,
                  mode,
                  basicCriteria: criteria,
                },
              },
              { onSuccess: onClose }
            )
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="filter-name">Name</FieldLabel>
              <Input
                autoFocus
                id="filter-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={255}
              />
            </Field>
            <Field>
              <FieldLabel>Search mode</FieldLabel>
              <ToggleGroup
                type="single"
                value={mode}
                variant="outline"
                spacing={0}
                aria-label="Saved filter mode"
                onValueChange={(value) => {
                  if (value === "basic" || value === "jql") {
                    if (mode === "basic" && value === "jql")
                      setJql(compileJQL(criteria))
                    setMode(value)
                  }
                }}
              >
                <ToggleGroupItem value="basic">Basic</ToggleGroupItem>
                <ToggleGroupItem value="jql">JQL</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            {mode === "basic" ? (
              <BasicSearch criteria={criteria} onChange={setCriteria} />
            ) : (
              <Field>
                <FieldLabel htmlFor="filter-jql">Query</FieldLabel>
                <Textarea
                  className="font-mono"
                  id="filter-jql"
                  rows={4}
                  value={jql}
                  onChange={(e) => setJql(e.target.value)}
                  required
                />
              </Field>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={save.isPending} type="submit">
                {save.isPending && <Spinner data-icon="inline-start" />}Save
                filter
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function FilterList({ selected }: { selected?: string }) {
  const filters = useQuery(filtersQuery)
  const edit = useFilterMutation()
  const [editing, setEditing] = useState<Filter>()
  const [removing, setRemoving] = useState<Filter>()
  if (filters.isPending) return <LoadingRows count={3} />
  if (filters.isError) return <Failure error={filters.error} />
  if (!filters.data.filters.length)
    return (
      <Nothing
        title="No saved filters"
        description="Save a search from the Issues page."
      />
    )
  return (
    <div className="flex flex-col gap-1">
      {filters.data.filters.map((filter) => (
        <div key={filter.id} className="flex min-w-0 items-center gap-1">
          <Button
            asChild
            variant={selected === filter.id ? "secondary" : "ghost"}
            className="min-w-0 flex-1 justify-start"
          >
            <Link to={`/issues?filter=${encodeURIComponent(filter.id)}`}>
              {filter.pinned ? (
                <Pin data-icon="inline-start" />
              ) : (
                <Bookmark data-icon="inline-start" />
              )}
              <span className="truncate">{filter.name}</span>
              <Badge variant="outline" className="ml-auto">
                {filter.mode.toUpperCase()}
              </Badge>
            </Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Actions for ${filter.name}`}
                disabled={edit.isPending}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => setEditing(filter)}>
                  <Pencil />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() =>
                    edit.mutate({
                      filter: { ...filter, pinned: !filter.pinned },
                    })
                  }
                >
                  {filter.pinned ? <PinOff /> : <Pin />}
                  {filter.pinned ? "Unpin" : "Pin to sidebar"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setRemoving(filter)}
                >
                  <Trash2 />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ))}
      {editing && (
        <FilterDialog filter={editing} onClose={() => setEditing(undefined)} />
      )}
      <AlertDialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this filter?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.name} will be removed from your saved filters.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                removing && edit.mutate({ filter: removing, remove: true })
              }
            >
              Delete filter
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
