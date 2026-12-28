import { For, Show, createMemo } from "solid-js"
import { FiChevronRight } from "solid-icons/fi"
import { useT } from "~/hooks"
import { localTime } from "./mcpLocale"

export interface TaskSummary {
  task_id: string
  key_id: number
  operation?: "copy" | "text" | "mkdir" | "organize" | "rename" | "move"
  state: string
  created_at: string
  expires_at: string
  total: number
  succeeded: number
}

const filters = ["all", "pending", "active", "attention", "history"] as const
export type TaskFilter = (typeof filters)[number]

const group = (state: string) => {
  if (state === "pending") return "pending"
  if (["queued", "running"].includes(state)) return "active"
  if (["succeeded", "rejected", "expired"].includes(state)) return "history"
  return "attention"
}

export const MCPTaskList = (props: {
  tasks: TaskSummary[]
  filter: TaskFilter
  onFilter: (filter: TaskFilter) => void
  label: (id: number) => string
  onOpen: (task: TaskSummary) => void
  loading: boolean
  failed: boolean
}) => {
  const t = useT()
  const text = (key: string) => t("users.mcp_keys.tasks." + key)
  const count = (filter: TaskFilter) =>
    filter === "all"
      ? props.tasks.length
      : props.tasks.filter((task) => group(task.state) === filter).length
  const rows = createMemo(() =>
    props.tasks.filter(
      (task) => props.filter === "all" || group(task.state) === props.filter,
    ),
  )
  const operation = (task: TaskSummary) => {
    if (!task.operation) return t("users.mcp_keys.reviews")
    if (["text", "copy", "organize"].includes(task.operation))
      return text(task.operation)
    return t("users.mcp_keys.operations." + task.operation)
  }

  return (
    <div class="mcp-task-list">
      <label class="mcp-task-filter">
        {text("filter")}
        <select
          value={props.filter}
          onChange={(e) => props.onFilter(e.currentTarget.value as TaskFilter)}
        >
          <For each={filters}>
            {(filter) => (
              <option value={filter}>
                {text(filter)} ({count(filter)})
              </option>
            )}
          </For>
        </select>
      </label>
      <p>{text("notice")}</p>
      <Show when={props.failed}>
        <p role="alert" class="mcp-warning">
          {text("error")}
        </p>
      </Show>
      <Show when={!rows().length && !props.failed}>
        <p role="status">
          {props.loading
            ? text("loading")
            : !props.tasks.length
              ? t("users.mcp_keys.no_plans")
              : text("empty")}
        </p>
      </Show>
      <ul>
        <For each={rows()}>
          {(task) => (
            <li>
              <button
                type="button"
                class="mcp-task-row"
                data-task={task.task_id}
                onClick={() => props.onOpen(task)}
              >
                <span class="mcp-task-content">
                  <span class="mcp-task-line">
                    <strong>{operation(task)}</strong>
                    <span class="mcp-task-state" data-group={group(task.state)}>
                      {t("users.mcp_keys.states." + task.state)}
                    </span>
                  </span>
                  <span class="mcp-task-name">
                    <bdi>{props.label(task.key_id)}</bdi>{" "}
                    <span>#{task.key_id}</span>
                  </span>
                  <span class="mcp-task-line mcp-task-meta">
                    <time dateTime={task.created_at}>
                      {localTime(task.created_at)}
                    </time>
                    <Show when={task.total > 0}>
                      <span>
                        {["pending", "queued", "rejected", "expired"].includes(
                          task.state,
                        )
                          ? t("users.mcp_keys.tasks.items", {
                              count: String(task.total),
                            })
                          : t("users.mcp_keys.tasks.progress", {
                              count: String(task.succeeded),
                              total: String(task.total),
                            })}
                      </span>
                    </Show>
                  </span>
                  <Show when={task.state === "pending"}>
                    <span class="mcp-task-meta">
                      {t("users.mcp_keys.tasks.expires", {
                        time: localTime(task.expires_at),
                      })}
                    </span>
                  </Show>
                </span>
                <FiChevronRight aria-hidden="true" />
              </button>
            </li>
          )}
        </For>
      </ul>
    </div>
  )
}
