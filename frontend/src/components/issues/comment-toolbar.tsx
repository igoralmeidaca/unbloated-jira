import { useId, useState } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import {
  AtSign,
  Bold,
  Code,
  CodeXml,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

function LinkControl({
  editor,
  disabled,
}: {
  editor: Editor
  disabled: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState("")
  const [error, setError] = useState(false)
  const hasLink = editor.isActive("link")

  function save() {
    const href = url.trim()
    let target: URL
    try {
      target = new URL(href)
      if (!["https:", "http:", "mailto:"].includes(target.protocol))
        throw new Error()
    } catch {
      setError(true)
      return
    }

    const chain = editor.chain().focus()
    if (editor.state.selection.empty && !hasLink) {
      chain
        .insertContent({
          type: "text",
          text: href,
          marks: [{ type: "link", attrs: { href: target.href } }],
        })
        .run()
    } else {
      chain.extendMarkRange("link").setLink({ href: target.href }).run()
    }
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        if (value) {
          setUrl(editor.getAttributes("link").href ?? "")
          setError(false)
        }
        setOpen(value)
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Toggle
              type="button"
              size="sm"
              aria-label="Link"
              pressed={hasLink}
              disabled={disabled}
            >
              <Link2 />
            </Toggle>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Add or edit link</TooltipContent>
      </Tooltip>
      <PopoverContent align="start">
        <FieldGroup className="gap-3">
          <Field data-invalid={error}>
            <FieldLabel htmlFor={id}>Link address</FieldLabel>
            <Input
              id={id}
              value={url}
              placeholder="https://example.com"
              aria-invalid={error}
              onChange={(event) => {
                setUrl(event.target.value)
                setError(false)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  event.stopPropagation()
                  save()
                }
              }}
            />
            {error && (
              <span className="text-sm text-destructive">
                Enter an HTTP, HTTPS, or mailto address.
              </span>
            )}
          </Field>
          <Field orientation="horizontal">
            <Button type="button" size="sm" onClick={save}>
              Apply
            </Button>
            {hasLink && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  editor
                    .chain()
                    .focus()
                    .extendMarkRange("link")
                    .unsetLink()
                    .run()
                  setOpen(false)
                }}
              >
                Remove link
              </Button>
            )}
          </Field>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

type ToolbarItem = {
  label: string
  icon: LucideIcon
  run: () => void
  active?: boolean
  disabled?: boolean
}

export function CommentToolbar({
  editor,
  disabled,
  uploadDisabled,
  chooseImage,
  chooseFile,
}: {
  editor: Editor
  disabled: boolean
  uploadDisabled: boolean
  chooseImage: () => void
  chooseFile: () => void
}) {
  useEditorState({
    editor,
    selector: ({ transactionNumber }) => transactionNumber,
  })
  const chain = () => editor.chain().focus()
  const active = (name: string) => editor.isActive(name)
  const level = Number(editor.getAttributes("heading").level ?? 0)
  const history: ToolbarItem[] = [
    {
      label: "Undo",
      icon: Undo2,
      run: () => chain().undo().run(),
      disabled: !editor.can().undo(),
    },
    {
      label: "Redo",
      icon: Redo2,
      run: () => chain().redo().run(),
      disabled: !editor.can().redo(),
    },
  ]
  const marks: ToolbarItem[] = [
    {
      label: "Bold",
      icon: Bold,
      run: () => chain().toggleBold().run(),
      active: active("bold"),
    },
    {
      label: "Italic",
      icon: Italic,
      run: () => chain().toggleItalic().run(),
      active: active("italic"),
    },
    {
      label: "Underline",
      icon: Underline,
      run: () => chain().toggleUnderline().run(),
      active: active("underline"),
    },
    {
      label: "Strikethrough",
      icon: Strikethrough,
      run: () => chain().toggleStrike().run(),
      active: active("strike"),
    },
    {
      label: "Inline code",
      icon: Code,
      run: () => chain().toggleCode().run(),
      active: active("code"),
    },
  ]
  const activeMarks = marks
    .filter((mark) => mark.active)
    .map((mark) => mark.label)
  const blocks: ToolbarItem[] = [
    {
      label: "Bullet list",
      icon: List,
      run: () => chain().toggleBulletList().run(),
      active: active("bulletList"),
    },
    {
      label: "Ordered list",
      icon: ListOrdered,
      run: () => chain().toggleOrderedList().run(),
      active: active("orderedList"),
    },
    {
      label: "Blockquote",
      icon: Quote,
      run: () => chain().toggleBlockquote().run(),
      active: active("blockquote"),
    },
    {
      label: "Code block",
      icon: CodeXml,
      run: () => chain().toggleCodeBlock().run(),
      active: active("codeBlock"),
    },
    {
      label: "Horizontal rule",
      icon: Minus,
      run: () => chain().setHorizontalRule().run(),
    },
  ]
  const insert: ToolbarItem[] = [
    {
      label: "Mention a Jira user",
      icon: AtSign,
      run: () => {
        const { $from } = editor.state.selection
        const previous = $from.parent.textBetween(
          0,
          $from.parentOffset,
          "\n",
          " "
        )
        chain()
          .insertContent(previous && !/\s$/.test(previous) ? " @" : "@")
          .run()
      },
      disabled: active("codeBlock"),
    },
    {
      label: "Insert inline image",
      icon: ImagePlus,
      run: chooseImage,
      disabled: uploadDisabled,
    },
    {
      label: "Attach file",
      icon: Paperclip,
      run: chooseFile,
      disabled: uploadDisabled,
    },
  ]

  function controls(items: ToolbarItem[]) {
    return items.map(
      ({ label, icon: Icon, run, active, disabled: unavailable }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            {active === undefined ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={label}
                disabled={disabled || unavailable}
                onMouseDown={(event) => event.preventDefault()}
                onClick={run}
              >
                <Icon data-icon="inline-start" />
              </Button>
            ) : (
              <Toggle
                type="button"
                size="sm"
                aria-label={label}
                pressed={active}
                disabled={disabled || unavailable}
                onMouseDown={(event) => event.preventDefault()}
                onPressedChange={run}
              >
                <Icon />
              </Toggle>
            )}
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      )
    )
  }

  return (
    <div
      role="group"
      aria-label="Comment formatting"
      className="flex flex-wrap items-center gap-1"
    >
      <div role="group" aria-label="History" className="flex items-center">
        {controls(history)}
      </div>
      <Separator
        orientation="vertical"
        className="self-center data-[orientation=vertical]:h-5"
      />
      <Select
        disabled={disabled}
        value={level ? String(level) : "paragraph"}
        onValueChange={(value) => {
          if (value === "paragraph") chain().setParagraph().run()
          else
            chain()
              .setHeading({ level: Number(value) as 1 | 2 | 3 })
              .run()
        }}
      >
        <SelectTrigger size="sm" aria-label="Text style">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="paragraph">Paragraph</SelectItem>
            {[1, 2, 3].map((heading) => (
              <SelectItem key={heading} value={String(heading)}>
                Heading {heading}
              </SelectItem>
            ))}
            {level > 3 && (
              <SelectItem value={String(level)} disabled>
                Heading {level}
              </SelectItem>
            )}
          </SelectGroup>
        </SelectContent>
      </Select>
      <div
        role="group"
        aria-label="Text formatting"
        className="flex flex-wrap items-center"
      >
        <ToggleGroup
          type="multiple"
          size="sm"
          spacing={0}
          value={activeMarks}
          disabled={disabled}
          aria-label="Inline formatting"
          onValueChange={(next) => {
            marks
              .find((mark) => next.includes(mark.label) !== mark.active)
              ?.run()
          }}
        >
          {marks.map(({ label, icon: Icon }) => (
            <Tooltip key={label}>
              <TooltipTrigger asChild>
                <ToggleGroupItem
                  type="button"
                  value={label}
                  aria-label={label}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  <Icon />
                </ToggleGroupItem>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ))}
        </ToggleGroup>
        <LinkControl editor={editor} disabled={disabled} />
      </div>
      <Separator
        orientation="vertical"
        className="self-center data-[orientation=vertical]:h-5"
      />
      <div
        role="group"
        aria-label="Block formatting"
        className="flex flex-wrap items-center"
      >
        {controls(blocks)}
      </div>
      <Separator
        orientation="vertical"
        className="self-center data-[orientation=vertical]:h-5"
      />
      <div role="group" aria-label="Insert" className="flex items-center">
        {controls(insert)}
      </div>
    </div>
  )
}
