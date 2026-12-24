import type { Criteria } from "./types"

const quote = (value: string) =>
  `"${value.replace(/[\\"]/g, "\\$&").replace(/[\r\n\t]/g, " ")}"`

export function compileJQL(criteria: Criteria) {
  const clauses: string[] = []
  const fields = {
    projects: "project",
    statuses: "status",
    issueTypes: "issuetype",
    priorities: "priority",
  } as const
  for (const [key, field] of Object.entries(fields) as [
    keyof typeof fields,
    string,
  ][]) {
    const values = criteria[key]
    if (values?.length)
      clauses.push(`${field} in (${values.map(quote).join(", ")})`)
  }
  const assignee = criteria.assignee?.trim()
  if (assignee === "currentUser()") clauses.push("assignee = currentUser()")
  else if (assignee === "EMPTY") clauses.push("assignee is EMPTY")
  else if (assignee) clauses.push(`assignee = ${quote(assignee)}`)
  if (criteria.text?.trim())
    clauses.push(`text ~ ${quote(criteria.text.trim())}`)
  return `${clauses.length ? clauses.join(" AND ") : "updated >= -90d"} ORDER BY updated DESC`
}
