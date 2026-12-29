import { CircleAlert, Inbox, Search } from "lucide-react"
import type { ReactNode } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import type { JiraUser } from "@/lib/types"
import { cn, initials } from "@/lib/utils"

export function UserAvatar({
  user,
  size = "default",
  className,
}: {
  user?: Pick<JiraUser, "displayName" | "avatarUrls"> | null
  size?: "default" | "sm" | "xs"
  className?: string
}) {
  const urls = user?.avatarUrls
  const avatar =
    urls?.["48x48"] ||
    urls?.["32x32"] ||
    Object.values(urls ?? {}).find(Boolean)
  const name = user?.displayName || "Jira user"
  return (
    <Avatar size={size} className={className} aria-hidden="true">
      {avatar && (
        <AvatarImage
          src={`/api/jira/avatar?url=${encodeURIComponent(avatar)}`}
          alt=""
        />
      )}
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}

export function Brand({
  slogan = true,
  showTile = true,
}: {
  slogan?: boolean
  showTile?: boolean
}) {
  return (
    <div className="flex items-center gap-2">
      {showTile && (
        <span
          aria-hidden="true"
          className="grid size-9.5 shrink-0 place-items-center rounded-lg border border-logo-border bg-logo text-base leading-none font-bold tracking-[-0.04em] text-logo-foreground shadow-logo select-none"
        >
          UN
        </span>
      )}
      <div className="min-w-0">
        <div className="text-[17px] leading-[1.15] font-bold tracking-tight whitespace-nowrap">
          {showTile ? <span className="sr-only">Un</span> : "Un"}
          <span className="relative mx-px inline-block rounded-[4px] bg-tone-violet px-1 font-medium tracking-normal text-tone-violet-foreground after:pointer-events-none after:absolute after:inset-x-0.5 after:top-[55%] after:h-[1.5px] after:rounded-[1px] after:bg-brand">
            bloated
          </span>{" "}
          Jira
        </div>
        {slogan && (
          <div className="mt-1 text-[11px] leading-none whitespace-nowrap text-muted-foreground">
            All the issues. None of the bloat.
          </div>
        )}
      </div>
    </div>
  )
}

export function Heading({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl leading-tight font-semibold tracking-tight">
          {title}
        </h1>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </div>
  )
}

export function Failure({
  error,
  title = "Couldn’t load this content",
}: {
  error: unknown
  title?: string
}) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {error instanceof Error ? error.message : String(error)}
      </AlertDescription>
    </Alert>
  )
}

export function Nothing({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Inbox />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}

export function LoadingRows({ count = 6 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3 p-4" aria-label="Loading" role="status">
      {Array.from({ length: count }, (_, i) => (
        <div className="flex items-center gap-4" key={i}>
          <Skeleton className="size-8 shrink-0" />
          <Skeleton className="h-5 flex-1" />
          <Skeleton className="hidden h-5 w-24 sm:block" />
        </div>
      ))}
    </div>
  )
}

export function SearchBox({
  value,
  onChange,
  label,
  placeholder = label,
  className,
  autoFocus,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  className?: string
  autoFocus?: boolean
}) {
  return (
    <Field className={className}>
      <InputGroup>
        <InputGroupInput
          aria-label={label}
          autoFocus={autoFocus}
          onKeyDown={
            autoFocus
              ? (event) => {
                  if (event.key === "Enter") event.preventDefault()
                }
              : undefined
          }
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
      </InputGroup>
    </Field>
  )
}

export interface Choice {
  value: string
  label: string
}
export function Picker({
  label,
  value,
  onChange,
  options,
  placeholder,
  className,
  id,
  hiddenLabel,
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Choice[]
  placeholder?: string
  className?: string
  id?: string
  hiddenLabel?: boolean
  disabled?: boolean
}) {
  return (
    <Field
      className={cn("min-w-0", className)}
      data-disabled={disabled || undefined}
    >
      {!hiddenLabel && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-label={label} className="w-full">
          <SelectValue placeholder={placeholder ?? label} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}
