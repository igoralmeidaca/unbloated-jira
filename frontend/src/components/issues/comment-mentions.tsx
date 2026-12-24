import { UserAvatar } from "@/components/common"
import { useQuery } from "@tanstack/react-query"
import { useId, useRef, useState } from "react"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import type { JiraUser, Node } from "@/lib/types"
import { toMarkdown } from "./adf"

export interface CommentMention {
  start: number
  accountId: string
  displayName: string
}
export interface CommentDraft {
  text: string
  mentions: CommentMention[]
}
export const emptyDraft: CommentDraft = { text: "", mentions: [] }
const label = (mention: CommentMention) => `@${mention.displayName}`

function changedMentions(draft: CommentDraft, text: string) {
  let start = 0
  while (
    start < draft.text.length &&
    start < text.length &&
    draft.text[start] === text[start]
  )
    start++
  let oldEnd = draft.text.length
  let newEnd = text.length
  while (
    oldEnd > start &&
    newEnd > start &&
    draft.text[oldEnd - 1] === text[newEnd - 1]
  ) {
    oldEnd--
    newEnd--
  }
  return draft.mentions.flatMap((mention) => {
    if (mention.start + label(mention).length <= start) return [mention]
    if (mention.start >= oldEnd)
      return [{ ...mention, start: mention.start + newEnd - oldEnd }]
    return []
  })
}

export function editCommentDraft(body: Node): CommentDraft {
  const values: CommentMention[] = []
  const marked = toMarkdown(body, (node) => {
    const accountId = node.attrs?.id
    const text = node.attrs?.text
    if (typeof accountId !== "string" || typeof text !== "string")
      return String(text ?? "")
    values.push({ accountId, displayName: text.replace(/^@/, ""), start: 0 })
    return `\uE000${values.length - 1}\uE001`
  })
  let text = ""
  let last = 0
  const mentions: CommentMention[] = []
  for (const match of marked.matchAll(/\uE000(\d+)\uE001/g)) {
    const mention = values[Number(match[1])]
    if (!mention) continue
    text += marked.slice(last, match.index)
    mentions.push({ ...mention, start: text.length })
    text += label(mention)
    last = match.index + match[0].length
  }
  return { text: text + marked.slice(last), mentions }
}

export function MentionTextarea({
  draft,
  onChange,
}: {
  draft: CommentDraft
  onChange: (draft: CommentDraft) => void
}) {
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [selected, setSelected] = useState("")
  const input = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const match = /(?:^|\s)@([^\s@]*)$/.exec(draft.text.slice(0, caret))
  const term = match?.[1] ?? ""
  const start = caret - term.length - 1
  const open =
    focused &&
    !dismissed &&
    !!match &&
    !draft.mentions.some(
      (mention) =>
        start >= mention.start && start < mention.start + label(mention).length
    )
  const users = useQuery({
    queryKey: ["jira", "users", term, undefined],
    queryFn: ({ signal }) =>
      api<JiraUser[]>(
        `/jira/users?query=${encodeURIComponent(term)}`,
        "GET",
        undefined,
        signal
      ),
    enabled: open && term.length > 0,
    staleTime: 5 * 60_000,
  })
  const results = term ? (users.data ?? []) : []
  const active =
    results.find((entry) => entry.accountId === selected) ?? results[0]

  function insert(user: JiraUser) {
    const mention = {
      start,
      accountId: user.accountId,
      displayName: user.displayName,
    }
    const value = label(mention) + " "
    const text = draft.text.slice(0, start) + value + draft.text.slice(caret)
    const delta = value.length - (caret - start)
    const mentions = draft.mentions.flatMap((item) => {
      if (item.start + label(item).length <= start) return [item]
      if (item.start >= caret) return [{ ...item, start: item.start + delta }]
      return []
    })
    onChange({ text, mentions: [...mentions, mention] })
    const next = start + value.length
    setCaret(next)
    setDismissed(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(next, next)
    })
  }

  return (
    <div className="relative">
      <Textarea
        id="comment-text"
        variant="composer"
        ref={input}
        rows={4}
        value={draft.text}
        placeholder="Write a comment…"
        required
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && active ? `${listId}-${active.accountId}` : undefined
        }
        onFocus={(event) => {
          setFocused(true)
          setCaret(event.currentTarget.selectionStart)
        }}
        onBlur={() => setFocused(false)}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onChange={(event) => {
          const text = event.currentTarget.value
          onChange({ text, mentions: changedMentions(draft, text) })
          setCaret(event.currentTarget.selectionStart)
          setSelected("")
          setDismissed(false)
        }}
        onKeyDown={(event) => {
          if (
            !open ||
            event.nativeEvent.isComposing ||
            event.metaKey ||
            event.ctrlKey
          )
            return
          if (event.key === "Escape") {
            event.preventDefault()
            setDismissed(true)
            return
          }
          if (!active) return
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault()
            const index = results.findIndex(
              (entry) => entry.accountId === active.accountId
            )
            const next =
              (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) %
              results.length
            setSelected(results[next].accountId)
            document
              .getElementById(`${listId}-${results[next].accountId}`)
              ?.scrollIntoView({ block: "nearest" })
          } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault()
            insert(active)
          }
        }}
      />
      {open && (
        <div className="absolute inset-x-0 top-full z-10 mt-1 max-w-md rounded-xl border bg-popover shadow-md">
          <Command
            shouldFilter={false}
            value={active?.accountId ?? ""}
            onValueChange={setSelected}
          >
            <CommandList
              id={listId}
              label="Jira users to mention"
              className="max-h-60"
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
        </div>
      )}
    </div>
  )
}
