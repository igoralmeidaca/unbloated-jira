import { usePageTitle } from "@/hooks/use-page-title"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, CircleDot } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { Failure } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { viewerQuery } from "@/hooks/use-data"
import { api, APIError } from "@/lib/api"
import type { Viewer } from "@/lib/types"

function SampleIssue() {
  return (
    <section
      aria-labelledby="sample-issue-heading"
      className="min-w-0 border-t pt-6 sm:pt-8 lg:border-s lg:border-t-0 lg:ps-10 lg:pt-0 xl:ps-14"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-b pb-3">
        <h2 id="sample-issue-heading" className="text-sm font-semibold">
          Sample issue
        </h2>
        <span className="font-mono text-sm text-tone-violet-foreground">
          PLAT-218
        </span>
      </div>
      <div className="flex flex-col gap-3 py-5 sm:py-6">
        <h3 className="max-w-[25ch] text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
          Stop sending resolved alerts to on-call
        </h3>
        <p className="max-w-[54ch] text-base leading-relaxed text-muted-foreground">
          Recovery notifications still page the primary responder. Send them to
          the incident channel and page only for active alerts.
        </p>
      </div>
      <dl className="grid grid-cols-2 border-y bg-muted/50">
        <div className="flex flex-col items-start gap-1.5 px-3 py-3 sm:px-4">
          <dt className="text-sm text-muted-foreground">Status</dt>
          <dd>
            <Badge variant="violet" className="rounded-sm">
              <CircleDot aria-hidden="true" data-icon="inline-start" />
              In Progress
            </Badge>
          </dd>
        </div>
        <div className="flex flex-col items-start gap-1.5 border-s px-3 py-3 sm:px-4">
          <dt className="text-sm text-muted-foreground">Assignee</dt>
          <dd className="text-sm font-medium">Mara Chen</dd>
        </div>
      </dl>
      <div className="pt-6">
        <h4 className="text-sm font-semibold">Activity</h4>
        <ol className="mt-2 divide-y border-b">
          <li className="grid grid-cols-[3.5rem_1fr] items-baseline gap-2 py-3 text-sm sm:gap-4">
            <time
              className="font-mono text-xs text-muted-foreground"
              dateTime="11:24"
            >
              11:24
            </time>
            <p>
              <span className="font-medium">Mara Chen</span> moved this issue
              from To Do to In Progress.
            </p>
          </li>
          <li className="grid grid-cols-[3.5rem_1fr] items-baseline gap-2 py-3 text-sm sm:gap-4">
            <time
              className="font-mono text-xs text-muted-foreground"
              dateTime="09:12"
            >
              09:12
            </time>
            <div className="flex flex-col gap-1">
              <p>
                <span className="font-medium">Leo Martins</span> commented
              </p>
              <p className="text-muted-foreground">
                Confirmed in staging. Database recovery still sends a page.
              </p>
            </div>
          </li>
        </ol>
      </div>
    </section>
  )
}

const passwordLengthHint =
  "Use 8 to 72 bytes. Emoji and some letters use more than one byte."

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  if (mins === 0) return `${secs}s`
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`
}

export function LoginPage() {
  const [register, setRegister] = useState(false)
  const [showRecovery, setShowRecovery] = useState(false)
  const [passwordError, setPasswordError] = useState(false)
  const title = register ? "Create an account" : "Sign in"
  usePageTitle(title)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = useRef(false)
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const viewer = useQuery(viewerQuery)
  const client = useQueryClient()
  const navigate = useNavigate()

  const mutation = useMutation({
    mutationFn: (data: { name?: string; email: string; password: string }) =>
      api<Viewer>(`/auth/${register ? "register" : "login"}`, "POST", data),
    onSuccess: (user) => {
      setLockoutUntil(null)
      setRemainingSeconds(0)
      client.setQueryData(viewerQuery.queryKey, user)
      navigate(
        user.jiraConfigured ? "/" : "/settings?tab=connections&onboarding=1",
        {
          replace: true,
        }
      )
    },
    onError: (error) => {
      if (
        !register &&
        error instanceof APIError &&
        error.status === 429 &&
        error.retryAfterSeconds &&
        error.retryAfterSeconds > 0
      ) {
        setLockoutUntil(Date.now() + error.retryAfterSeconds * 1000)
        setRemainingSeconds(error.retryAfterSeconds)
      }
    },
  })

  const { reset: resetMutation } = mutation

  useEffect(() => {
    if (!lockoutUntil) return
    const tick = () => {
      const next = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000))
      setRemainingSeconds(next)
      if (next === 0) {
        setLockoutUntil(null)
        resetMutation()
      }
    }
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [lockoutUntil, resetMutation])

  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false
      heading.current?.focus()
    }
  }, [register])

  function clearLockout() {
    if (lockoutUntil !== null) {
      setLockoutUntil(null)
      setRemainingSeconds(0)
    }
    if (mutation.error instanceof APIError && mutation.error.status === 429) {
      mutation.reset()
    }
  }

  if (viewer.data) return <Navigate to="/" replace />

  const lockedOut = !register && remainingSeconds > 0
  const displayError = lockedOut
    ? new Error(
        `Too many failed login attempts. Try again in ${formatCountdown(remainingSeconds)}.`
      )
    : mutation.error

  const pendingAction = register ? "Creating account…" : "Signing in…"

  return (
    <main className="min-h-svh bg-background">
      <div className="mx-auto w-full max-w-[74rem] px-4 pb-8 sm:px-8 sm:pb-12 lg:px-12">
        <header className="flex flex-col gap-1 border-b py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:py-6">
          <p className="text-lg font-semibold tracking-tight">Unbloated Jira</p>
          <p className="text-sm text-muted-foreground">
            Find, review, and update your Jira Cloud issues.
          </p>
        </header>

        <div className="grid gap-6 pt-5 sm:gap-10 sm:pt-8 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:gap-10 lg:pt-14 xl:gap-14">
          {viewer.isPending ? (
            <div role="status">
              <span className="sr-only">Checking your workspace session…</span>
              <Skeleton className="h-[21rem] w-full max-w-md rounded-md" />
            </div>
          ) : (
            <section
              aria-labelledby="workspace-access-heading"
              className="flex w-full max-w-md flex-col gap-3 sm:gap-5"
            >
              <div className="flex flex-col gap-1">
                <h1
                  id="workspace-access-heading"
                  ref={heading}
                  tabIndex={-1}
                  className="text-2xl font-semibold tracking-tight outline-none"
                >
                  {title}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {register
                    ? "Next, connect Jira Cloud using your site URL, Atlassian email, and API token."
                    : "Use your Unbloated Jira workspace account."}
                </p>
              </div>
              {(mutation.isError || lockedOut) && displayError && (
                <Failure
                  error={displayError}
                  title={
                    register ? "Account creation failed" : "Sign in failed"
                  }
                />
              )}
              <form
                className="flex flex-col gap-3 sm:gap-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (lockedOut || mutation.isPending) return
                  const values = new FormData(event.currentTarget)
                  const password = String(values.get("password"))
                  if (register) {
                    const bytes = new TextEncoder().encode(password).length
                    if (bytes < 8 || bytes > 72) {
                      setPasswordError(true)
                      event.currentTarget
                        .querySelector<HTMLInputElement>(
                          'input[name="password"]'
                        )
                        ?.focus()
                      return
                    }
                  }
                  mutation.mutate({
                    email: String(values.get("email")),
                    password,
                    ...(register && { name: String(values.get("name")) }),
                  })
                }}
              >
                <FieldGroup className="gap-2 sm:gap-4">
                  {register && (
                    <Field className="gap-1 sm:gap-1.5">
                      <FieldLabel htmlFor="login-name">Display name</FieldLabel>
                      <Input
                        className="h-11 rounded-md border-muted-foreground/75 bg-background"
                        autoComplete="name"
                        id="login-name"
                        name="name"
                        required
                        maxLength={150}
                        readOnly={mutation.isPending}
                      />
                    </Field>
                  )}
                  <Field className="gap-1 sm:gap-1.5">
                    <FieldLabel htmlFor="login-email">Email</FieldLabel>
                    <Input
                      className="h-11 rounded-md border-muted-foreground/75 bg-background"
                      autoComplete="username"
                      id="login-email"
                      name="email"
                      type="email"
                      required
                      readOnly={mutation.isPending}
                      onChange={clearLockout}
                    />
                  </Field>
                  <Field
                    className="gap-1 sm:gap-1.5"
                    data-invalid={passwordError || undefined}
                  >
                    <FieldLabel htmlFor="login-password">Password</FieldLabel>
                    <Input
                      key={register ? "new-password" : "current-password"}
                      className="h-11 rounded-md border-muted-foreground/75 bg-background"
                      autoComplete={
                        register ? "new-password" : "current-password"
                      }
                      id="login-password"
                      name="password"
                      type="password"
                      required
                      readOnly={mutation.isPending}
                      aria-invalid={passwordError || undefined}
                      aria-describedby={
                        passwordError
                          ? "login-password-error"
                          : register
                            ? "login-password-hint"
                            : undefined
                      }
                      onChange={() => setPasswordError(false)}
                    />
                    {passwordError ? (
                      <FieldError id="login-password-error">
                        {passwordLengthHint}
                      </FieldError>
                    ) : (
                      register && (
                        <FieldDescription id="login-password-hint">
                          {passwordLengthHint}
                        </FieldDescription>
                      )
                    )}
                  </Field>
                </FieldGroup>
                <span role="status" className="sr-only">
                  {mutation.isPending ? pendingAction : ""}
                </span>
                <Button
                  type="submit"
                  className="h-11 w-full justify-between rounded-md bg-tone-violet-foreground text-background hover:bg-tone-violet-foreground/90"
                  disabled={mutation.isPending || lockedOut}
                >
                  {mutation.isPending ? (
                    <>
                      {pendingAction}
                      <Spinner aria-hidden="true" data-icon="inline-end" />
                    </>
                  ) : (
                    <>
                      {register ? "Create account" : "Sign in"}
                      <ArrowRight aria-hidden="true" data-icon="inline-end" />
                    </>
                  )}
                </Button>
              </form>
              <div className="border-t">
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <Button
                    type="button"
                    variant="link"
                    className="h-11 rounded-sm px-0 text-tone-violet-foreground"
                    disabled={mutation.isPending}
                    onClick={() => {
                      focusHeading.current = true
                      setRegister(!register)
                      setShowRecovery(false)
                      setPasswordError(false)
                      setLockoutUntil(null)
                      setRemainingSeconds(0)
                      mutation.reset()
                    }}
                  >
                    {register ? "Back to sign in" : "Create an account"}
                  </Button>
                  {!register && (
                    <Button
                      type="button"
                      variant="link"
                      className="h-11 rounded-sm px-0 text-tone-violet-foreground"
                      aria-expanded={showRecovery}
                      aria-controls="login-recovery"
                      onClick={() => setShowRecovery(!showRecovery)}
                    >
                      Forgot password?
                    </Button>
                  )}
                </div>
                {!register && (
                  <p
                    id="login-recovery"
                    hidden={!showRecovery}
                    className="text-sm text-muted-foreground"
                  >
                    Check your password manager for the password saved for this
                    workspace. If you still need help, contact the person who
                    runs this workspace.
                  </p>
                )}
              </div>
            </section>
          )}
          <SampleIssue />
        </div>
      </div>
    </main>
  )
}
