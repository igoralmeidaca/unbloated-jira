import { useEffect, useId, useRef, useState } from "react"
import { Node as EditorNode, type JSONContent } from "@tiptap/core"
import {
  TextSelection,
  type SelectionBookmark,
  type Transaction,
} from "@tiptap/pm/state"
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type Editor,
  type NodeViewProps,
} from "@tiptap/react"
import { Placeholder } from "@tiptap/extension-placeholder"
import { StarterKit } from "@tiptap/starter-kit"
import { Paperclip, X } from "lucide-react"
import { UserAvatar } from "@/components/common"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup } from "@/components/ui/field"
import { ShineBorder } from "@/components/ui/shine-border"
import { Spinner } from "@/components/ui/spinner"
import { usePreferences } from "@/hooks/use-preferences"
import { api, issuePath } from "@/lib/api"
import type { Attachment, JiraUser, Node } from "@/lib/types"
import { cn } from "@/lib/utils"
import { ADF } from "./adf"
import {
  AdfAttributes,
  JiraInline,
  JiraMarks,
  adfDocument,
  editorDocument,
  hasCommentContent,
  mediaEditorNode,
  uploadedMedia,
} from "./comment-document"
import { useCommentMentions } from "./comment-mentions"
import { CommentToolbar } from "./comment-toolbar"
import { previewable } from "./lightbox"

function AttachedFiles({
  node,
  editor,
  deleteNode,
  updateAttributes,
}: NodeViewProps) {
  const adf = node.attrs.adf as Node
  const attachments = node.attrs.previews as Attachment[]
  const group = adf.type === "mediaGroup"
  const files = group ? (adf.content ?? []) : [adf]
  return (
    <NodeViewWrapper
      contentEditable={false}
      className="flex flex-wrap gap-2 rounded-lg"
    >
      {files.map((file, index) => {
        const media =
          file.type === "mediaSingle"
            ? file.content?.find((child) => child.type === "media")
            : file
        return (
          <div key={index} className="flex max-w-full items-start gap-1">
            <ADF
              document={{ type: "doc", content: [file] }}
              attachments={attachments}
            />
            {(group || file.type === "media" || file.type === "mediaSingle") &&
              editor.isEditable && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${String(media?.attrs?.alt ?? "attachment")}`}
                  onClick={() => {
                    if (!editor.isEditable) return
                    if (!group || files.length === 1) deleteNode()
                    else
                      updateAttributes({
                        adf: {
                          ...adf,
                          content: files.filter(
                            (_, position) => position !== index
                          ),
                        },
                      })
                  }}
                >
                  <X data-icon="inline-start" />
                </Button>
              )}
          </div>
        )
      })}
    </NodeViewWrapper>
  )
}

const JiraBlock = EditorNode.create({
  name: "jiraBlock",
  group: "block",
  atom: true,
  addAttributes: () => ({
    adf: { default: null, rendered: false },
    previews: { default: [], rendered: false },
  }),
  renderHTML: () => ["div"],
  addNodeView() {
    return ReactNodeViewRenderer(AttachedFiles)
  },
})

const extensions = [
  StarterKit.configure({
    link: { openOnClick: false, defaultProtocol: "https" },
  }),
  Placeholder.configure({ placeholder: "Write a comment…" }),
  JiraInline,
  JiraBlock,
  JiraMarks,
  AdfAttributes,
]
const maxUpload = 25 * 1024 * 1024 - 4096

export function CommentEditor({
  issueKey,
  user,
  label,
  action,
  variant = "inline",
  initial,
  attachments,
  mediaIds,
  saving,
  onSubmit,
  onCancel,
  onUpload,
  onUploadFinished,
}: {
  issueKey: string
  user: JiraUser
  label: string
  action: string
  variant?: "inline" | "floating"
  initial?: Node
  attachments: Attachment[]
  mediaIds: Record<string, string>
  saving: boolean
  onSubmit: (body: Node) => void
  onCancel?: () => void
  onUpload: (attachment: Attachment) => void
  onUploadFinished: () => void
}) {
  const floating = variant === "floating"
  const labelId = useId()
  const descriptionId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const uploading = useRef(false)
  const [uploadingFiles, setUploadingFiles] = useState(false)
  const [uploadError, setUploadError] = useState("")
  const [focused, setFocused] = useState(false)
  const [composerFocused, setComposerFocused] = useState(false)
  const [content] = useState(() =>
    editorDocument(initial, attachments, mediaIds)
  )
  const editor = useEditor({
    extensions,
    content,
    autofocus: onCancel ? "end" : false,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    editorProps: {
      attributes: {
        class: "adf comment-document min-h-26 px-3 py-2 outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        "aria-labelledby": labelId,
        "aria-describedby": descriptionId,
      },
    },
  })
  useEffect(() => {
    editor?.setEditable(!saving, false)
  }, [editor, saving])
  const canSubmit = useEditorState({
    editor,
    selector: ({ editor }) =>
      !!editor && hasCommentContent(adfDocument(editor.getJSON())),
  })
  const { preferences } = usePreferences()
  const shineActive =
    !preferences.isPending &&
    preferences.data?.commentEditorRainbow !== false &&
    (focused || composerFocused || canSubmit)
  const mentions = useCommentMentions(editor, focused && !saving)

  async function upload(
    files: File[],
    mode: "mixed" | "inline" | "attachment",
    dropPosition?: number
  ) {
    if (!editor || !files.length) return
    if (saving || uploading.current) {
      setUploadError(
        saving
          ? "Wait for the comment to finish saving before adding more files."
          : "Wait for the current upload to finish before adding more files."
      )
      return
    }
    uploading.current = true
    setUploadingFiles(true)
    setUploadError("")
    const errors: string[] = []
    const inlineImages: JSONContent[] = []
    const fileAttachments: Attachment[] = []
    let bookmark: SelectionBookmark =
      dropPosition === undefined
        ? editor.state.selection.getBookmark()
        : TextSelection.near(
            editor.state.doc.resolve(dropPosition)
          ).getBookmark()
    const track = ({ transaction }: { transaction: Transaction }) => {
      bookmark = bookmark.map(transaction.mapping)
    }
    editor.on("transaction", track)
    try {
      for (const file of files) {
        const inline =
          mode === "inline" || (mode === "mixed" && previewable(file.type))
        if (inline && !previewable(file.type)) {
          errors.push(`${file.name}: choose a supported image format.`)
          continue
        }
        if (file.size > maxUpload) {
          errors.push(`${file.name}: exceeds the 25 MB upload limit.`)
          continue
        }
        try {
          const form = new FormData()
          form.append("file", file)
          const attachment = await api<Attachment>(
            `${issuePath(issueKey)}/attachments`,
            "POST",
            form
          )
          onUpload(attachment)
          if (!attachment.mediaId) {
            errors.push(
              `${file.name}: uploaded to Jira, but Jira did not return a media ID for the comment.`
            )
            continue
          }
          if (inline)
            inlineImages.push(
              mediaEditorNode(uploadedMedia(attachment, true), [attachment], {})
            )
          else fileAttachments.push(attachment)
        } catch (error) {
          errors.push(
            `${file.name}: ${error instanceof Error ? error.message : "Upload failed"}`
          )
        }
      }
      if (!editor.isDestroyed) {
        if (inlineImages.length)
          insertInlineImages(editor, bookmark, inlineImages)
        if (fileAttachments.length) {
          const group: Node = {
            type: "mediaGroup",
            content: fileAttachments.map((file) => uploadedMedia(file, false)),
          }
          editor.commands.insertContentAt(
            editor.state.doc.content.size,
            mediaEditorNode(group, fileAttachments, {})
          )
        }
        if (errors.length) setUploadError(errors.join("\n"))
      }
    } finally {
      editor.off("transaction", track)
      uploading.current = false
      if (!editor.isDestroyed) setUploadingFiles(false)
      onUploadFinished()
    }
  }

  return (
    <form
      className="flex items-start gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!editor || saving || uploading.current) return
        const body = adfDocument(editor.getJSON())
        if (hasCommentContent(body)) onSubmit(body)
      }}
      onKeyDownCapture={(event) => {
        if (
          event.key === "Enter" &&
          (event.metaKey || event.ctrlKey) &&
          !event.nativeEvent.isComposing &&
          editor?.view.dom.contains(event.target as HTMLElement)
        ) {
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.requestSubmit()
        }
      }}
    >
      {!floating && <UserAvatar user={user} size="sm" className="mt-1" />}
      <FieldGroup className="min-w-0 flex-1 gap-2">
        <Field className="gap-1" data-disabled={saving}>
          <div
            id={labelId}
            className={floating ? "sr-only" : "text-sm font-medium"}
          >
            {label}
          </div>
          <div
            className="relative isolate rounded-xl"
            onFocusCapture={() => setComposerFocused(true)}
            onBlurCapture={(event) => {
              if (
                !event.currentTarget.contains(
                  event.relatedTarget as globalThis.Node | null
                )
              ) {
                setComposerFocused(false)
              }
            }}
          >
            {shineActive && (
              <ShineBorder
                variant="aurora"
                borderWidth={2}
                duration={6}
                glow
                color={["var(--shine-1)", "var(--shine-2)", "var(--shine-3)"]}
              />
            )}
            <div
              className={cn(
                "relative flex flex-col gap-1 rounded-xl border bg-tray p-1 transition-colors",
                shineActive && "border-transparent"
              )}
              onDragOver={(event) => {
              if (event.dataTransfer.types.includes("Files")) {
                event.preventDefault()
                event.dataTransfer.dropEffect = "copy"
              }
            }}
            onDropCapture={(event) => {
              const files = Array.from(event.dataTransfer.files)
              if (!files.length) return
              event.preventDefault()
              const position = editor?.view.posAtCoords({
                left: event.clientX,
                top: event.clientY,
              })?.pos
              void upload(files, "mixed", position)
            }}
            onPasteCapture={(event) => {
              const files = Array.from(event.clipboardData.files)
              if (!files.length) {
                for (const item of Array.from(
                  event.clipboardData.items ?? []
                )) {
                  if (item.kind !== "file") continue
                  const file = item.getAsFile()
                  if (file) files.push(file)
                }
              }
              if (!files.length) return
              if (
                !saving &&
                !uploading.current &&
                !files.some((file) => previewable(file.type))
              )
                return
              event.preventDefault()
              void upload(files, "mixed")
            }}
          >
            {editor && (
              <CommentToolbar
                editor={editor}
                disabled={saving}
                uploadDisabled={uploadingFiles}
                chooseImage={() => imageInput.current?.click()}
                chooseFile={() => fileInput.current?.click()}
              />
            )}
            <div
              className={cn(
                "rounded-lg border bg-background shadow-xs",
                floating &&
                  "max-h-[clamp(6.5rem,calc(100svh-22rem),22rem)] overflow-y-auto"
              )}
              onKeyDownCapture={mentions.onKeyDown}
            >
              <EditorContent editor={editor} />
            </div>
            {mentions.list}
            <input
              ref={fileInput}
              hidden
              type="file"
              multiple
              onChange={(event) => {
                void upload(
                  Array.from(event.currentTarget.files ?? []),
                  "attachment"
                )
                event.currentTarget.value = ""
              }}
            />
            <input
              ref={imageInput}
              hidden
              type="file"
              multiple
              accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp"
              onChange={(event) => {
                void upload(
                  Array.from(event.currentTarget.files ?? []),
                  "inline"
                )
                event.currentTarget.value = ""
              }}
            />
            </div>
          </div>
        </Field>
        {uploadError && (
          <Alert variant="destructive">
            <AlertDescription className="whitespace-pre-line">
              {uploadError}
            </AlertDescription>
          </Alert>
        )}
        <Field
          orientation="horizontal"
          className="flex-wrap items-center justify-between gap-2"
        >
          <FieldDescription
            id={descriptionId}
            className="min-w-0 flex-[1_1_16rem]"
          >
            Drop files here or paste an image. Use ⌘/Ctrl+Enter to submit.
          </FieldDescription>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving || uploadingFiles}
              onClick={() => fileInput.current?.click()}
            >
              {uploadingFiles ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Paperclip data-icon="inline-start" />
              )}
              {uploadingFiles ? "Uploading…" : "Attach file"}
            </Button>
            {onCancel && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving || uploadingFiles}
                onClick={onCancel}
              >
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={!canSubmit || saving || uploadingFiles}
            >
              {saving && <Spinner data-icon="inline-start" />}
              {action}
            </Button>
          </div>
        </Field>
      </FieldGroup>
    </form>
  )
}

function insertInlineImages(
  editor: Editor,
  bookmark: SelectionBookmark,
  images: JSONContent[]
) {
  const { $from, $to, from, to } = bookmark.resolve(editor.state.doc)
  if ($from.sameParent($to) && $from.parent.type.name === "paragraph") {
    editor.commands.insertContentAt({ from, to }, images)
  } else {
    const position = $to.depth ? $to.after(1) : to
    editor.commands.insertContentAt(position, {
      type: "paragraph",
      content: images,
    })
  }
}
