import { Download } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Lightbox, previewable } from "./lightbox"
import { useState } from "react"
import { Fragment, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"
import { attachmentPath } from "@/lib/api"
import type { Attachment, Node } from "@/lib/types"

const attr = (node: Node, key: string) => String(node.attrs?.[key] ?? "")
function safeURL(url: string) {
  try {
    const target = new URL(url)
    return ["https:", "http:", "mailto:"].includes(target.protocol)
      ? target.href
      : undefined
  } catch {
    return undefined
  }
}

export function mediaAttachment(
  node: Node,
  attachments: Attachment[],
  mediaIds: Record<string, string>
) {
  const id = attr(node, "id")
  const alt = attr(node, "alt")
  return (
    attachments.find(
      (item) => item.mediaId === id || String(item.id) === (mediaIds[id] ?? id)
    ) ?? (alt ? attachments.find((item) => item.filename === alt) : undefined)
  )
}

function render(
  node: Node,
  attachments: Attachment[],
  mediaIds: Record<string, string>,
  onPreview: (attachment: Attachment) => void
): ReactNode {
  const content = node.content?.map((child, index) => (
    <Fragment key={index}>
      {render(child, attachments, mediaIds, onPreview)}
    </Fragment>
  ))
  switch (node.type) {
    case "doc":
      return content
    case "text": {
      return (node.marks ?? []).reduceRight<ReactNode>((text, mark) => {
        switch (mark.type) {
          case "strong":
            return <strong>{text}</strong>
          case "em":
            return <em>{text}</em>
          case "underline":
            return <u>{text}</u>
          case "strike":
            return <s>{text}</s>
          case "code":
            return <code>{text}</code>
          case "subsup":
            return attr(mark, "type") === "sub" ? (
              <sub>{text}</sub>
            ) : (
              <sup>{text}</sup>
            )
          case "link": {
            const href = safeURL(attr(mark, "href"))
            return href ? (
              <a href={href} target="_blank" rel="noreferrer">
                {text}
              </a>
            ) : (
              text
            )
          }
          default:
            return text
        }
      }, node.text)
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 2))
      const Heading = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
      return <Heading>{content}</Heading>
    }
    case "paragraph":
      return <p>{content}</p>
    case "bulletList":
      return <ul>{content}</ul>
    case "orderedList":
      return <ol start={Number(node.attrs?.order) || 1}>{content}</ol>
    case "listItem":
      return <li>{content}</li>
    case "blockquote":
      return <blockquote>{content}</blockquote>
    case "hardBreak":
      return <br />
    case "rule":
      return <Separator />
    case "codeBlock":
      return <ADFCodeBlock node={node} />
    case "table":
      return (
        <div className="overflow-auto rounded-lg border">
          <Table>
            <TableBody>{content}</TableBody>
          </Table>
        </div>
      )
    case "tableRow":
      return <TableRow>{content}</TableRow>
    case "tableCell":
      return (
        <TableCell
          className="whitespace-normal"
          colSpan={Number(node.attrs?.colspan) || undefined}
          rowSpan={Number(node.attrs?.rowspan) || undefined}
        >
          {content}
        </TableCell>
      )
    case "tableHeader":
      return (
        <TableCell
          className="bg-muted font-semibold whitespace-normal"
          colSpan={Number(node.attrs?.colspan) || undefined}
          rowSpan={Number(node.attrs?.rowspan) || undefined}
        >
          {content}
        </TableCell>
      )
    case "mention":
    case "status":
      return (
        <Badge variant="secondary">
          {attr(node, "text") || attr(node, "id")}
        </Badge>
      )
    case "emoji":
      return attr(node, "text") || attr(node, "shortName")
    case "date": {
      const date = new Date(Number(node.attrs?.timestamp))
      return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString()
    }
    case "inlineCard":
    case "blockCard":
    case "embedCard": {
      const href = safeURL(attr(node, "url"))
      return href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {href}
        </a>
      ) : null
    }
    case "media":
    case "mediaInline": {
      const inline = node.type === "mediaInline"
      const alt = attr(node, "alt")
      const attachment = mediaAttachment(node, attachments, mediaIds)
      if (attachment && previewable(attachment.mimeType)) {
        const thumbnail = attachmentPath(attachment.id, "?thumbnail=true")
        return (
          <Button
            type="button"
            variant="ghost"
            className={cn(
              "h-auto max-w-full p-0 whitespace-normal",
              inline && "inline-flex align-middle"
            )}
            aria-label={`Preview ${attachment.filename}`}
            onClick={() => onPreview(attachment)}
          >
            <img
              loading="lazy"
              className={cn(
                "max-h-80 max-w-full rounded-lg object-contain",
                inline && "max-h-28"
              )}
              src={thumbnail}
              alt={attachment.filename}
              onError={({ currentTarget }) => {
                if (currentTarget.getAttribute("src") === thumbnail)
                  currentTarget.src = attachmentPath(attachment.id)
              }}
            />
          </Button>
        )
      }
      if (attachment)
        return (
          <Button
            asChild
            size="sm"
            variant="outline"
            className={cn("max-w-full", inline && "align-middle")}
          >
            <a
              href={attachmentPath(attachment.id, "?download=true")}
              download={attachment.filename}
            >
              <Download data-icon="inline-start" />
              <span className="truncate">{attachment.filename}</span>
            </a>
          </Button>
        )
      const href =
        attr(node, "type") === "external" && safeURL(attr(node, "url"))
      return href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {alt || "Media attachment"}
        </a>
      ) : (
        <Badge variant="outline">{alt || "Media attachment"}</Badge>
      )
    }
    case "mediaGroup":
      return <div className="flex flex-wrap items-start gap-2">{content}</div>
    case "mediaSingle":
      return <div>{content}</div>
    case "panel":
      return <blockquote>{content}</blockquote>
    default:
      return content ?? null
  }
}

export function codeBlockText(node: Node) {
  return (
    node.content
      ?.map((child) => (child.type === "hardBreak" ? "\n" : child.text))
      .join("") ?? ""
  )
}

function ADFCodeBlock({ node }: { node: Node }) {
  const code = codeBlockText(node)
  const language = attr(node, "language").trim()
  const lines = useHighlightedCode(code, language)

  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>{language || "Code"}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton type="button" value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines
          ? lines.map((line, index) => (
              <CodeBlockLine key={index}>{line}</CodeBlockLine>
            ))
          : code.replace(/\r\n?/g, "\n").replace(/\n$/, "")}
      </CodeBlockContent>
    </CodeBlock>
  )
}

export function ADF({
  document,
  attachments = [],
  mediaIds = {},
}: {
  document?: Node | null
  attachments?: Attachment[]
  mediaIds?: Record<string, string>
}) {
  const [active, setActive] = useState<Attachment>()
  if (!document?.content?.length)
    return <p className="text-sm text-muted-foreground">No description.</p>
  return (
    <>
      <div className="adf">
        {render(document, attachments, mediaIds, setActive)}
      </div>
      <Lightbox attachment={active} close={() => setActive(undefined)} />
    </>
  )
}

export function toMarkdown(
  node?: Node | null,
  mention?: (node: Node) => string
): string {
  if (!node) return ""
  const join = (separator = "") =>
    (node.content ?? [])
      .map((child) => toMarkdown(child, mention))
      .join(separator)
  switch (node.type) {
    case "doc":
      return join("\n\n")
    case "text": {
      const raw = node.text ?? ""
      const code = node.marks?.some((mark) => mark.type === "code")
      const escaped = code ? raw : raw.replace(/[\\`*_~[\]<>#]/g, "\\$&")
      return (node.marks ?? []).reduceRight((text, mark) => {
        switch (mark.type) {
          case "strong":
            return `**${text}**`
          case "em":
            return `*${text}*`
          case "strike":
            return `~~${text}~~`
          case "code": {
            const fence = "`".repeat(
              Math.max(
                0,
                ...(text.match(/`+/g) ?? []).map((run) => run.length)
              ) + 1
            )
            return `${fence} ${text} ${fence}`
          }
          case "link":
            return `[${text}](<${attr(mark, "href")}>)`
          default:
            return text
        }
      }, escaped)
    }
    case "heading":
      return (
        "#".repeat(Math.min(6, Math.max(1, Number(node.attrs?.level) || 1))) +
        " " +
        join()
      )
    case "hardBreak":
      return "  \n"
    case "rule":
      return "---"
    case "codeBlock": {
      const code = codeBlockText(node)
      const fence = "`".repeat(
        Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length)) + 1
      )
      return `${fence}${attr(node, "language")}\n${code}\n${fence}`
    }
    case "blockquote":
      return "> " + join("\n\n").replaceAll("\n", "\n> ")
    case "bulletList":
    case "orderedList":
      return (node.content ?? [])
        .map((item, index) => {
          const prefix =
            node.type === "bulletList"
              ? "- "
              : `${(Number(node.attrs?.order) || 1) + index}. `
          return (
            prefix +
            toMarkdown(item, mention).replaceAll(
              "\n",
              "\n" + " ".repeat(prefix.length)
            )
          )
        })
        .join("\n")
    case "listItem":
      return join("\n")
    case "table": {
      const [first, ...rest] = node.content ?? []
      return first
        ? [
            toMarkdown(first, mention),
            "| " + "--- | ".repeat(first.content?.length ?? 0),
            ...rest.map((child) => toMarkdown(child, mention)),
          ].join("\n")
        : ""
    }
    case "tableRow":
      return "| " + join(" | ") + " |"
    case "tableCell":
    case "tableHeader":
      return join(" ").replaceAll("|", "\\|")
    case "mention":
      return mention?.(node) ?? attr(node, "text")
    case "emoji":
    case "status":
      return attr(node, "text") || attr(node, "shortName")
    case "inlineCard":
    case "blockCard":
    case "embedCard":
      return `<${attr(node, "url")}>`
    case "media":
    case "mediaInline":
      return attr(node, "alt")
    default:
      return join()
  }
}
