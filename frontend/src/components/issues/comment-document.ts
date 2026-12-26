import {
  Extension,
  Mark,
  Node as EditorNode,
  mergeAttributes,
  type JSONContent,
} from "@tiptap/core"
import { attachmentPath } from "@/lib/api"
import type { Attachment, Node } from "@/lib/types"
import { mediaAttachment } from "./adf"
import { previewable } from "./lightbox"

const blockTypes = new Set([
  "doc",
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "rule",
])
const typeToEditor: Record<string, string> = { rule: "horizontalRule" }
const markToEditor: Record<string, string> = {
  strong: "bold",
  em: "italic",
  underline: "underline",
  strike: "strike",
  code: "code",
  link: "link",
}

function toEditor(
  node: Node,
  attachments: Attachment[],
  mediaIds: Record<string, string>,
  inline = false
): JSONContent {
  if (
    !blockTypes.has(node.type) &&
    !["text", "hardBreak"].includes(node.type)
  ) {
    const media =
      node.type === "mediaInline" || node.type === "media"
        ? mediaAttachment(node, attachments, mediaIds)
        : undefined
    return {
      type: inline ? "jiraInline" : "jiraBlock",
      attrs: {
        adf: node,
        previews: inline
          ? undefined
          : mediaPreviews(node, attachments, mediaIds),
        src:
          media && previewable(media.mimeType)
            ? attachmentPath(media.id)
            : null,
      },
    }
  }

  const attrs: Record<string, unknown> = { adfAttrs: node.attrs }
  if (node.type === "heading") attrs.level = node.attrs?.level ?? 1
  if (node.type === "orderedList") attrs.start = node.attrs?.order ?? 1
  if (node.type === "codeBlock") attrs.language = node.attrs?.language
  const childrenInline = node.type === "paragraph" || node.type === "heading"
  let content = node.content?.map((child) =>
    toEditor(child, attachments, mediaIds, childrenInline)
  )
  if (node.type === "codeBlock") {
    const text = node.content?.map((child) => child.text ?? "").join("") ?? ""
    content = text ? [{ type: "text", text }] : undefined
  }
  if (node.type === "doc" && !content?.length) content = [{ type: "paragraph" }]
  const marks: NonNullable<JSONContent["marks"]> = []
  const other: Node[] = []
  for (const mark of node.marks ?? []) {
    const type = Object.hasOwn(markToEditor, mark.type)
      ? markToEditor[mark.type]
      : undefined
    if (type)
      marks.push({
        type,
        attrs:
          mark.type === "link"
            ? { ...mark.attrs, adfAttrs: mark.attrs }
            : { adfAttrs: mark.attrs },
      })
    else other.push(mark)
  }
  if (other.length) marks.push({ type: "jiraMarks", attrs: { marks: other } })
  return {
    type: Object.hasOwn(typeToEditor, node.type)
      ? typeToEditor[node.type]
      : node.type,
    attrs,
    text: node.text,
    marks,
    content,
  }
}

export function editorDocument(
  doc: Node | undefined,
  attachments: Attachment[],
  mediaIds: Record<string, string>
) {
  return toEditor(doc ?? { type: "doc" }, attachments, mediaIds)
}

export function adfDocument(node: JSONContent): Node {
  if (["jiraInline", "jiraBlock"].includes(node.type ?? "") && node.attrs?.adf)
    return node.attrs.adf as Node
  const type = node.type === "horizontalRule" ? "rule" : (node.type ?? "doc")
  const attrs: Record<string, unknown> = { ...node.attrs?.adfAttrs }
  if (type === "heading") attrs.level = node.attrs?.level
  if (type === "orderedList") {
    if (node.attrs?.start !== 1 || attrs.order !== undefined)
      attrs.order = node.attrs?.start
  }
  if (type === "codeBlock" && node.attrs?.language)
    attrs.language = node.attrs.language
  const marks = node.marks?.flatMap<Node>((mark) => {
    if (mark.type === "jiraMarks") return (mark.attrs?.marks ?? []) as Node[]
    const adfType = Object.keys(markToEditor).find(
      (key) => markToEditor[key] === mark.type
    )
    if (!adfType) return []
    const markAttrs: Record<string, unknown> = { ...mark.attrs?.adfAttrs }
    if (adfType === "link") markAttrs.href = mark.attrs?.href
    return [
      {
        type: adfType,
        ...(Object.keys(markAttrs).length && { attrs: markAttrs }),
      },
    ]
  })
  return {
    type,
    ...(type === "doc" && { version: 1 }),
    ...(node.text !== undefined && { text: node.text }),
    ...(Object.keys(attrs).length > 0 && { attrs }),
    ...(marks?.length && { marks }),
    ...(node.content?.length && {
      content: node.content.flatMap((child) =>
        splitHeadingMedia(adfDocument(child))
      ),
    }),
  }
}

function splitHeadingMedia(node: Node): Node[] {
  if (
    node.type !== "heading" ||
    !node.content?.some((child) => child.type === "mediaInline")
  )
    return [node]

  const blocks: Node[] = []
  for (const child of node.content) {
    const type = child.type === "mediaInline" ? "paragraph" : "heading"
    const last = blocks.at(-1)
    if (last?.type === type) last.content?.push(child)
    else
      blocks.push(
        type === "heading"
          ? { ...node, content: [child] }
          : { type, content: [child] }
      )
  }
  const result = blocks.filter(
    (block) => block.type === "paragraph" || hasCommentContent(block)
  )
  const firstHeading = result.find((block) => block.type === "heading")
  for (const block of result) {
    if (
      block.type === "heading" &&
      block !== firstHeading &&
      block.attrs?.localId
    ) {
      block.attrs = { ...block.attrs }
      delete block.attrs.localId
    }
  }
  return result
}

export function hasCommentContent(node: Node): boolean {
  if (node.type === "text") return Boolean(node.text?.trim())
  if (
    [
      "doc",
      "paragraph",
      "heading",
      "blockquote",
      "bulletList",
      "orderedList",
      "listItem",
      "codeBlock",
      "mediaGroup",
      "mediaSingle",
      "panel",
      "table",
      "tableRow",
      "tableCell",
      "tableHeader",
    ].includes(node.type)
  )
    return node.content?.some(hasCommentContent) ?? false
  return node.type !== "hardBreak"
}

export function uploadedMedia(attachment: Attachment, inline: boolean): Node {
  return {
    type: inline ? "mediaInline" : "media",
    attrs: {
      id: attachment.mediaId,
      type: "file",
      collection: "",
      alt: attachment.filename,
    },
  }
}

function label(node: Node): string {
  return String(
    node.attrs?.text ??
      node.attrs?.alt ??
      node.attrs?.shortName ??
      node.attrs?.url ??
      node.text ??
      node.content?.map(label).filter(Boolean).join(" ") ??
      node.type
  )
}

const atomAttributes = () => ({
  adf: { default: null, rendered: false },
  src: { default: null },
})

export const JiraInline = EditorNode.create({
  name: "jiraInline",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: atomAttributes,
  renderHTML({ node, HTMLAttributes }) {
    const adf = node.attrs.adf as Node | null
    if (!adf) return ["span"]
    return node.attrs.src
      ? [
          "img",
          mergeAttributes(HTMLAttributes, {
            alt: label(adf),
            class:
              "inline-block max-h-28 max-w-full rounded object-contain align-middle",
          }),
        ]
      : [
          "span",
          { class: "rounded bg-muted px-1 align-baseline text-sm" },
          label(adf),
        ]
  },
  renderText({ node }) {
    return node.attrs.adf ? label(node.attrs.adf as Node) : ""
  },
})

export const AdfAttributes = Extension.create({
  name: "adfAttributes",
  addGlobalAttributes() {
    return [
      {
        types: [
          ...Array.from(blockTypes, (type) =>
            Object.hasOwn(typeToEditor, type) ? typeToEditor[type] : type
          ),
          "hardBreak",
          ...Object.values(markToEditor),
        ],
        attributes: { adfAttrs: { default: null, rendered: false } },
      },
    ]
  },
})

export function mediaEditorNode(
  node: Node,
  attachments: Attachment[],
  mediaIds: Record<string, string>
) {
  return toEditor(node, attachments, mediaIds, node.type === "mediaInline")
}

export const JiraMarks = Mark.create({
  name: "jiraMarks",
  addAttributes: () => ({ marks: { default: [], rendered: false } }),
  renderHTML: () => ["span", 0],
})

function mediaPreviews(
  node: Node,
  attachments: Attachment[],
  mediaIds: Record<string, string>
) {
  const previews: Attachment[] = []
  function collect(child: Node) {
    if (child.type === "media" || child.type === "mediaInline") {
      const match = mediaAttachment(child, attachments, mediaIds)
      if (match)
        previews.push({ ...match, mediaId: String(child.attrs?.id ?? "") })
    }
    child.content?.forEach(collect)
  }
  collect(node)
  return previews
}
