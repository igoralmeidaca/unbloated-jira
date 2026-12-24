import { useQuery } from "@tanstack/react-query"
import { ChevronDown } from "lucide-react"
import { useEffect, useState } from "react"
import { UserAvatar } from "@/components/common"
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import type { JiraUser } from "@/lib/types"

export function UserPicker({
  label,
  selected,
  selectedUser,
  onSelect,
  issueKey,
  extras = [],
}: {
  label: string
  selected?: string
  selectedUser?: JiraUser
  onSelect: (user: JiraUser | null) => void
  issueKey?: string
  extras?: { label: string; user?: JiraUser; onSelect: () => void }[]
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [query, setQuery] = useState("")
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(text.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [text])
  const ready = query === text.trim()
  const users = useQuery({
    queryKey: ["jira", "users", query, issueKey],
    queryFn: ({ signal }) =>
      api<JiraUser[]>(
        `/jira/users?${new URLSearchParams({ query, ...(issueKey ? { issueKey } : {}) })}`,
        "GET",
        undefined,
        signal
      ),
    enabled: open && query.length >= 2,
    staleTime: 5 * 60_000,
  })
  function close() {
    setOpen(false)
    setText("")
  }
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        if (!value) setText("")
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={label}
          className="w-full justify-between"
        >
          <span className="flex min-w-0 items-center gap-1">
            {selectedUser && <UserAvatar user={selectedUser} size="xs" />}
            <span className="truncate">{selected || label}</span>
          </span>
          <ChevronDown data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder="Search Jira users…"
          />
          <CommandList>
            {!text && extras.length > 0 && (
              <CommandGroup>
                {extras.map((option) => (
                  <CommandItem
                    key={option.label}
                    onSelect={() => {
                      option.onSelect()
                      close()
                    }}
                  >
                    {option.user && <UserAvatar user={option.user} size="xs" />}
                    {option.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {ready && !!users.data?.length && (
              <CommandGroup heading="Jira users">
                {users.data.map((user) => (
                  <CommandItem
                    key={user.accountId}
                    value={user.accountId}
                    onSelect={() => {
                      onSelect(user)
                      close()
                    }}
                  >
                    <UserAvatar user={user} size="xs" />
                    {user.displayName}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {text.length >= 2 && (!ready || users.isPending) ? (
              <Skeleton className="m-2 h-7" />
            ) : (
              <CommandEmpty>
                {users.isError
                  ? users.error.message
                  : text.length >= 2
                    ? "No users found."
                    : "Enter at least two characters."}
              </CommandEmpty>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
