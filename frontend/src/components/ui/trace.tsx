import * as React from "react"
import { cn } from "cn"
import { Collapsible as CollapsiblePrimitive } from "radix-ui"

type TraceStatus = "default" | "running" | "error" | "pending"

function Trace({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="trace"
      className={cn(
        "flex min-w-0 max-w-full flex-col gap-1 in-data-[slot=trace-collapsible-content]:ml-2.5 in-data-[slot=trace-collapsible-content]:border-l in-data-[slot=trace-collapsible-content]:border-border in-data-[slot=trace-collapsible-content]:pl-3",
        className
      )}
      {...props}
    />
  )
}

function TraceLine({
  className,
  status = "default",
  ...props
}: React.ComponentProps<"div"> & { status?: TraceStatus }) {
  return (
    <div
      data-slot="trace-line"
      data-status={status}
      className={cn(
        "flex w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-lg px-2 py-1.5 text-xs transition-colors",
        "data-[status=pending]:opacity-60",
        "data-[status=error]:text-destructive",
        "data-[status=running]:animate-pulse",
        className
      )}
      {...props}
    />
  )
}

function TraceIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center text-muted-foreground in-data-[status=error]:text-destructive [&_svg]:pointer-events-none [&_svg]:size-3.5",
        className
      )}
      {...props}
    />
  )
}

function TraceTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-title"
      className={cn(
        "min-w-0 flex-1 truncate font-medium text-foreground in-data-[status=error]:text-destructive",
        className
      )}
      {...props}
    />
  )
}

function TraceDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-description"
      className={cn(
        "shrink-0 font-mono text-xs tabular-nums text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

function TraceCollapsible({
  className,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Root>) {
  return (
    <CollapsiblePrimitive.Root
      data-slot="trace-collapsible"
      className={cn("flex min-w-0 max-w-full flex-col", className)}
      {...props}
    />
  )
}

function TraceCollapsibleTrigger({
  className,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Trigger>) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        "group/trace-trigger block w-full min-w-0 max-w-full overflow-hidden rounded-lg text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      {...props}
    />
  )
}

function TraceCollapsibleContent({
  className,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Content>) {
  return (
    <CollapsiblePrimitive.Content
      data-slot="trace-collapsible-content"
      className={cn("min-w-0 max-w-full pt-0.5 pb-1", className)}
      {...props}
    />
  )
}

export {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
}
export type { TraceStatus }
