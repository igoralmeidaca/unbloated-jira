import { usePageTitle } from "@/hooks/use-page-title"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowRight } from "lucide-react"
import { useState } from "react"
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
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { viewerQuery } from "@/hooks/use-data"
import { api } from "@/lib/api"
import type { Viewer } from "@/lib/types"

export function LoginPage() {
  usePageTitle("Sign in")
  const [register, setRegister] = useState(false)
  const viewer = useQuery(viewerQuery)
  const client = useQueryClient()
  const navigate = useNavigate()
  const mutation = useMutation({
    mutationFn: (data: { name?: string; email: string; password: string }) =>
      api<Viewer>(`/auth/${register ? "register" : "login"}`, "POST", data),
    onSuccess: (user) => {
      client.setQueryData(viewerQuery.queryKey, user)
      navigate(
        user.jiraConfigured ? "/" : "/settings?tab=connections&onboarding=1",
        {
          replace: true,
        }
      )
    },
  })
  if (viewer.data) return <Navigate to="/" replace />
  return (
    <main className="grid min-h-svh bg-sidebar lg:grid-cols-[minmax(22rem,0.78fr)_1fr]">
      <section className="flex flex-col justify-between gap-10 p-6 sm:p-10 lg:p-14">
        <Brand />
        <div className="hidden max-w-xl flex-col gap-6 lg:flex">
          <Separator />
          <h1 className="text-5xl leading-[1.04] font-semibold tracking-tight xl:text-6xl">
            All the issues.
            <br />
            <span className="text-brand">None of the bloat.</span>
          </h1>
          <p className="max-w-sm text-base text-muted-foreground">
            A focused workspace for the Jira issues, boards, and filters you use
            every day.
          </p>
        </div>
        <div className="hidden text-sm font-medium text-muted-foreground lg:block">
          Jira Cloud workspace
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
                  ? "Create a local account to connect your Jira workspace."
                  : "Open your Unbloated Jira workspace."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <Tabs
                value={register ? "register" : "login"}
                onValueChange={(value) => {
                  setRegister(value === "register")
                  mutation.reset()
                }}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="login">Sign in</TabsTrigger>
                  <TabsTrigger value="register">Register</TabsTrigger>
                </TabsList>
              </Tabs>
              {mutation.isError && (
                <Failure
                  error={mutation.error}
                  title={
                    register ? "Account creation failed" : "Sign in failed"
                  }
                />
              )}
              <form
                id="login-form"
                onSubmit={(event) => {
                  event.preventDefault()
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
                disabled={mutation.isPending}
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
