import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { ArrowUpRight, History, Search } from "lucide-react"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Badge } from "@/components/ui/badge"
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
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { LoadingRows } from "@/components/common"
import { api } from "@/lib/api"
import { detailQuery } from "@/hooks/use-data"
import type { Issue, IssuePage } from "@/lib/types"
import { issueKeyPattern } from "@/lib/utils"

type Recent = Pick<Issue, "key"> & { summary: string }
const recentKey = (userId: string) => `unbloated-recent-${userId}`
function readRecents(userId: string): Recent[] {
  try {
    const data: unknown = JSON.parse(
      localStorage.getItem(recentKey(userId)) ?? "[]"
    )
    return Array.isArray(data)
      ? data.filter(
          (item): item is Recent =>
            typeof item?.key === "string" && typeof item?.summary === "string"
        )
      : []
  } catch {
    return []
  }
}
export function rememberIssue(userId: string, issue: Issue) {
  const next = [
    { key: issue.key, summary: issue.fields.summary },
    ...readRecents(userId).filter((entry) => entry.key !== issue.key),
  ].slice(0, 7)
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(next))
  } catch {
    /* Storage can be disabled. */
  }
}

export function CommandSearch({
  open,
  onOpenChange,
  userId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: string
}) {
  const [input, setInput] = useState("")
  const [debounced, setDebounced] = useState("")
  const navigate = useNavigate()
  const client = useQueryClient()
  const exact = issueKeyPattern.test(input.trim())
    ? input.trim().toUpperCase()
    : ""
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(input.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [input])
  const ready = debounced === input.trim()
  const search = useQuery({
    queryKey: ["jira", "quick", debounced],
    queryFn: ({ signal }) =>
      api<IssuePage>(
        `/jira/quick-search?q=${encodeURIComponent(debounced)}`,
        "GET",
        undefined,
        signal
      ),
    enabled: open && debounced.length >= 2,
    placeholderData: keepPreviousData,
  })
  const results =
    !ready || !input.trim()
      ? []
      : (search.data?.issues ?? [])
          .map((issue) => ({ key: issue.key, summary: issue.fields.summary }))
          .filter((issue) => issue.key !== exact)
  const recents = input.trim() ? [] : readRecents(userId)
  function jump(key: string) {
    onOpenChange(false)
    setInput("")
    navigate(`/issues/${encodeURIComponent(key)}`)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) setInput("")
        onOpenChange(value)
      }}
    >
      <DialogContent className="overflow-hidden p-0" showCloseButton={false}>
        <DialogTitle className="sr-only">Quick search</DialogTitle>
        <DialogDescription className="sr-only">
          Find an issue by key or search text.
        </DialogDescription>
        <Command shouldFilter={false}>
          <CommandInput
            value={input}
            onValueChange={setInput}
            placeholder="Search issues or enter a key…"
          />
          <CommandList>
            {exact && (
              <CommandGroup heading="Jump to issue">
                <CommandItem value={exact} onSelect={() => jump(exact)}>
                  <ArrowUpRight />
                  <span>
                    Jump to <strong className="font-mono">{exact}</strong>
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
            {recents.length > 0 && (
              <CommandGroup heading="Recently viewed">
                {recents.map((issue) => (
                  <CommandItem
                    key={issue.key}
                    value={issue.key}
                    onSelect={() => jump(issue.key)}
                  >
                    <History />
                    <Badge variant="outline" className="font-mono">
                      {issue.key}
                    </Badge>
                    <span className="truncate">{issue.summary}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {results.length > 0 && (
              <CommandGroup heading="Results">
                {results.map((issue) => (
                  <CommandItem
                    key={issue.key}
                    value={issue.key}
                    onSelect={() => jump(issue.key)}
                    onMouseEnter={() =>
                      void client.prefetchQuery(detailQuery(issue.key))
                    }
                  >
                    <Search />
                    <Badge variant="outline" className="font-mono">
                      {issue.key}
                    </Badge>
                    <span className="truncate">{issue.summary}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {input.trim().length >= 2 && (!ready || search.isPending) ? (
              <LoadingRows count={3} />
            ) : (
              <CommandEmpty>
                {search.isError && ready
                  ? search.error.message
                  : input.trim().length < 2
                    ? "Enter an issue key or at least two characters."
                    : "No matching issues."}
              </CommandEmpty>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
