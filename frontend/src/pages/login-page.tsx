import { usePageTitle } from "@/hooks/use-page-title"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, GitMerge, ListChecks, Search } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { Brand, Failure } from "@/components/common"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from "@/components/ui/card"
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

const highlights = [
  {
    icon: Search,
    text: "Find assigned issues, search with JQL, or open a board",
  },
  {
    icon: ListChecks,
    text: "Edit fields, change status, and join the discussion",
  },
  {
    icon: GitMerge,
    text: "Connect GitLab for merge requests or Tempo for work logs",
  },
]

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
    <main className="min-h-svh bg-sidebar">
      <div className="mx-auto grid min-h-svh w-full max-w-md content-start gap-4 px-4 py-4 sm:gap-8 sm:px-6 sm:py-12 lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_26rem] lg:content-center lg:items-center lg:gap-12 lg:px-12 xl:gap-20">
        <header className="flex flex-col items-start gap-2 lg:gap-6">
          <Brand slogan={false} showTile={false} />
          <p className="hidden text-[clamp(2.5rem,4.2vw,3.75rem)] leading-[1.05] font-semibold tracking-tight lg:block">
            All the issues.
            <span className="block text-brand">None of the bloat.</span>
          </p>
          <p className="text-base text-muted-foreground">
            Find and update your Jira Cloud issues.
          </p>
          <ul className="hidden flex-col gap-3 text-sm text-muted-foreground lg:flex">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-2.5">
                <Icon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-brand"
                />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </header>

        {viewer.isPending ? (
          <div role="status">
            <span className="sr-only">Checking your workspace session…</span>
            <Skeleton className="h-[23rem] w-full rounded-2xl" />
          </div>
        ) : (
          <Card className="gap-3 rounded-2xl shadow-none [--card-spacing:--spacing(4)] sm:gap-(--card-spacing) sm:[--card-spacing:--spacing(6)]">
            <CardHeader>
              <h1
                ref={heading}
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight outline-none"
              >
                {title}
              </h1>
              <CardDescription className="text-base">
                {register
                  ? "Next, connect Jira Cloud using your site URL, Atlassian email, and API token."
                  : "Use your Unbloated Jira workspace account."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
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
                        className="h-11"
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
                      className="h-11"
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
                      className="h-11"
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
                  className="h-11 w-full"
                  disabled={mutation.isPending || lockedOut}
                >
                  {mutation.isPending ? (
                    <>
                      <Spinner aria-hidden="true" data-icon="inline-start" />
                      {pendingAction}
                    </>
                  ) : (
                    <>
                      {register ? "Create account" : "Sign in"}
                      <ArrowRight aria-hidden="true" data-icon="inline-end" />
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
            <CardFooter className="flex-col items-stretch">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <Button
                  type="button"
                  variant="link"
                  className="h-11 px-0"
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
                    className="h-11 px-0"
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
                  workspace. If you still need help, contact the person who runs
                  this workspace.
                </p>
              )}
            </CardFooter>
          </Card>
        )}
      </div>
    </main>
  )
}
