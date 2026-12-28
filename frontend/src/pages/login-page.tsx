import { usePageTitle } from "@/hooks/use-page-title"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Clock, GitMerge, ListChecks } from "lucide-react"
import { useEffect, useState } from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { Brand, Failure } from "@/components/common"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { viewerQuery } from "@/hooks/use-data"
import { api, APIError } from "@/lib/api"
import type { Viewer } from "@/lib/types"

const highlights = [
  { icon: ListChecks, text: "Custom field layouts and saved filters" },
  { icon: Clock, text: "Tempo work logs and time breakdowns" },
  { icon: GitMerge, text: "GitLab merge requests beside every issue" },
]

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  if (mins === 0) return `${secs}s`
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`
}

export function LoginPage() {
  usePageTitle("Sign in")
  const [register, setRegister] = useState(false)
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

  function clearLockout() {
    if (lockoutUntil !== null) {
      setLockoutUntil(null)
      setRemainingSeconds(0)
    }
    if (
      mutation.error instanceof APIError &&
      mutation.error.status === 429
    ) {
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

  return (
    <main className="grid min-h-svh bg-sidebar lg:grid-cols-[minmax(22rem,0.82fr)_1fr]">
      <section className="flex flex-col items-center justify-center px-6 pt-8 pb-6 sm:px-10 lg:items-start lg:p-14">
        <div className="flex max-w-md flex-col items-center gap-6 lg:items-start">
          <Brand slogan={false} />
          <div className="hidden flex-col gap-5 lg:flex">
            <h1 className="text-5xl leading-[1.04] font-semibold tracking-tight xl:text-6xl">
              All the issues.
              <br />
              <span className="text-brand">None of the bloat.</span>
            </h1>
            <p className="text-base leading-relaxed text-muted-foreground">
              A fast, quiet Jira Cloud client built for everyday engineering
              work.
            </p>
            <ul className="flex flex-col gap-2.5 pt-1 text-sm text-muted-foreground">
              {highlights.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-2.5">
                  <Icon className="size-4 shrink-0 text-brand" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <section className="flex items-center justify-center rounded-t-2xl bg-background p-5 sm:p-10 lg:m-3 lg:rounded-2xl lg:border">
        {viewer.isPending ? (
          <Skeleton className="h-[390px] w-full max-w-md" />
        ) : (
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle className="text-2xl">
                {register ? "Create your account" : "Sign in"}
              </CardTitle>
              <CardDescription>
                {register
                  ? "Create a local account to get started."
                  : "Enter your email and password to continue."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <Tabs
                value={register ? "register" : "login"}
                onValueChange={(value) => {
                  setRegister(value === "register")
                  setLockoutUntil(null)
                  setRemainingSeconds(0)
                  mutation.reset()
                }}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="login">Sign in</TabsTrigger>
                  <TabsTrigger value="register">Register</TabsTrigger>
                </TabsList>
              </Tabs>
              {(mutation.isError || lockedOut) && displayError && (
                <Failure
                  error={displayError}
                  title={
                    register ? "Account creation failed" : "Sign in failed"
                  }
                />
              )}
              <form
                id="login-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (lockedOut) return
                  const values = new FormData(event.currentTarget)
                  mutation.mutate({
                    email: String(values.get("email")),
                    password: String(values.get("password")),
                    ...(register && { name: String(values.get("name")) }),
                  })
                }}
              >
                <FieldGroup>
                  {register && (
                    <Field>
                      <FieldLabel htmlFor="login-name">Display name</FieldLabel>
                      <Input
                        autoComplete="name"
                        id="login-name"
                        name="name"
                        required
                        maxLength={150}
                      />
                    </Field>
                  )}
                  <Field>
                    <FieldLabel htmlFor="login-email">Email</FieldLabel>
                    <Input
                      autoComplete="username"
                      id="login-email"
                      name="email"
                      placeholder="you@example.com"
                      type="email"
                      required
                      onChange={clearLockout}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="login-password">Password</FieldLabel>
                    <Input
                      autoComplete={
                        register ? "new-password" : "current-password"
                      }
                      id="login-password"
                      name="password"
                      type="password"
                      required
                      minLength={register ? 8 : undefined}
                    />
                  </Field>
                </FieldGroup>
              </form>
            </CardContent>
            <CardFooter>
              <Button
                form="login-form"
                type="submit"
                className="w-full"
                disabled={mutation.isPending || lockedOut}
              >
                {mutation.isPending && <Spinner data-icon="inline-start" />}
                {register ? "Create account" : "Sign in"}
                <ArrowRight data-icon="inline-end" />
              </Button>
            </CardFooter>
          </Card>
        )}
      </section>
    </main>
  )
}
