import { useEffect, useId, useState, type KeyboardEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { useEditorState, type Editor } from "@tiptap/react"
import { UserAvatar } from "@/components/common"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import type { JiraUser } from "@/lib/types"

export function useCommentMentions(editor: Editor | null, focused: boolean) {
  const [dismissed, setDismissed] = useState("")
  const [selected, setSelected] = useState("")
  const listId = useId()
  const match = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor) return null
      const { empty, $from, from } = editor.state.selection
      if (!empty || !$from.parent.inlineContent || $from.parent.type.spec.code)
        return null
      const before = $from.parent.textBetween(0, $from.parentOffset, "\n", " ")
      const term = /(?:^|\s)@([^\s@]*)$/.exec(before)?.[1]
      return term === undefined
        ? null
        : { term, from: from - term.length - 1, to: from }
    },
  })
  const key = match ? `${match.from}:${match.term}` : ""
  const open = focused && !!match && key !== dismissed
  const term = match?.term ?? ""
  const users = useQuery({
    queryKey: ["jira", "users", term, undefined],
    queryFn: ({ signal }) =>
      api<JiraUser[]>(
        `/jira/users?query=${encodeURIComponent(term)}`,
        "GET",
        undefined,
        signal
      ),
    enabled: open && !!term,
    staleTime: 5 * 60_000,
  })
  const results = term ? (users.data ?? []) : []
  const active =
    results.find((entry) => entry.accountId === selected) ?? results[0]

  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const input = editor.view.dom
    if (open) {
      input.setAttribute("aria-controls", listId)
      if (active)
        input.setAttribute(
          "aria-activedescendant",
          `${listId}-${active.accountId}`
        )
    }
    return () => {
      input.removeAttribute("aria-controls")
      input.removeAttribute("aria-activedescendant")
    }
  }, [editor, open, listId, active])

  function insert(user: JiraUser) {
    if (!editor || !match) return
    editor
      .chain()
      .focus()
      .insertContentAt({ from: match.from, to: match.to }, [
        {
          type: "jiraInline",
          attrs: {
            adf: {
              type: "mention",
              attrs: {
                id: user.accountId,
                text: `@${user.displayName}`,
                accessLevel: "",
              },
            },
          },
        },
        { type: "text", text: " " },
      ])
      .run()
    setDismissed("")
    setSelected("")
  }

  function onKeyDown(event: KeyboardEvent) {
    if (
      !open ||
      event.nativeEvent.isComposing ||
      event.metaKey ||
      event.ctrlKey
    )
      return
    if (event.key === "Escape") {
      event.preventDefault()
      setDismissed(key)
    } else if (
      active &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")
    ) {
      event.preventDefault()
      const index = results.findIndex(
        (entry) => entry.accountId === active.accountId
      )
      const next =
        results[
          (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) %
            results.length
        ]
      setSelected(next.accountId)
      document
        .getElementById(`${listId}-${next.accountId}`)
        ?.scrollIntoView({ block: "nearest" })
    } else if (active && (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault()
      event.stopPropagation()
      insert(active)
    } else {
      return
    }
    event.stopPropagation()
  }

  return {
    onKeyDown,
    list: open && (
      <Command
        className="rounded-lg border bg-popover shadow-sm"
        shouldFilter={false}
        value={active?.accountId ?? ""}
        onValueChange={setSelected}
      >
        <CommandList
          id={listId}
          label="Jira users to mention"
          className="max-h-44"
        >
          {results.length ? (
            <CommandGroup heading="Mention a Jira user">
              {results.map((user) => (
                <CommandItem
                  key={user.accountId}
                  id={`${listId}-${user.accountId}`}
                  value={user.accountId}
                  onMouseDown={(event) => event.preventDefault()}
                  onSelect={() => insert(user)}
                >
                  <UserAvatar user={user} size="xs" />
                  {user.displayName}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : term && users.isPending ? (
            <Skeleton className="m-2 h-7" />
          ) : (
            <CommandEmpty>
              {users.isError
                ? users.error.message
                : term
                  ? "No Jira users found."
                  : "Type a name to find Jira users."}
            </CommandEmpty>
          )}
        </CommandList>
      </Command>
    ),
  }
}
