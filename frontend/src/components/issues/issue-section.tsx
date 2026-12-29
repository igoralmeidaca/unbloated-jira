import { useId, type ReactNode } from "react"

export function IssueSection({
  title,
  metadata,
  action,
  children,
}: {
  title: string
  metadata?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const headingId = useId()

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3 border-t pt-[18px] pb-[22px] text-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 id={headingId} className="text-base font-semibold">
            {title}
          </h2>
          {metadata && (
            <span className="text-xs text-muted-foreground">{metadata}</span>
          )}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}
