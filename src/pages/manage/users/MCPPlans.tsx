import {
  Button,
  Flex,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
} from "@hope-ui/solid"
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { MCPTaskList, TaskFilter, TaskSummary } from "./MCPTaskList"
import {
  FiArrowLeft,
  FiCheckCircle,
  FiClipboard,
  FiFolderPlus,
  FiInfo,
  FiSearch,
} from "solid-icons/fi"
import { useFetch, useT } from "~/hooks"
import { PResp } from "~/types"
import { localTime, localBytes, localUtcDay, useMCPResponse } from "./mcpLocale"
import { r } from "~/utils"

interface RuleMatch {
  number: number
  category?: string
  extension?: string
  name_contains?: string
  min_bytes?: number
  max_bytes?: number
  modified_from?: string
  modified_before?: string
  modified_at?: string
}

const RuleSummary = (props: { rule: RuleMatch }) => {
  const t = useT()
  const label = (key: string) => t("users.mcp_keys.rule." + key)
  const fields = () => {
    const r = props.rule
    const rows: [string, string][] = []
    if (r.category)
      rows.push(["category", t("users.mcp_keys.categories." + r.category)])
    if (r.extension) rows.push(["extension", "." + r.extension])
    if (r.name_contains) rows.push(["contains", r.name_contains])
    if (r.min_bytes !== undefined)
      rows.push(["minimum", localBytes(r.min_bytes)])
    if (r.max_bytes !== undefined)
      rows.push(["maximum", localBytes(r.max_bytes)])
    if (r.modified_from) rows.push(["from", localUtcDay(r.modified_from)])
    if (r.modified_before) rows.push(["before", localUtcDay(r.modified_before)])
    if (r.modified_at) rows.push(["actual", localUtcDay(r.modified_at)])
    return rows
  }
  return (
    <div class="mcp-rule">
      <strong>
        {label("matched")} #{props.rule.number}
      </strong>
      <dl>
        <For each={fields()}>
          {([key, value]) => (
            <div>
              <dt>{label(key)}</dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          )}
        </For>
      </dl>
    </div>
  )
}

interface RenameMatch {
  template: string
  find?: string
  replace?: string
  replacements?: number
  sequence?: string
  date?: string
}

const RenameSummary = (props: { rule: RenameMatch }) => {
  const t = useT()
  const label = (key: string) => t("users.mcp_keys.rename_rule." + key)
  const tokens = () =>
    props.rule.template.split(/(\{name\}|\{seq\}|\{date\})/).filter(Boolean)
  return (
    <div class="mcp-rule mcp-rename-summary">
      <strong>{label("template")}</strong>
      <div dir="ltr" class="mcp-rename-format">
        <For each={tokens()}>
          {(part) =>
            part.startsWith("{") ? (
              <span dir="auto">{label(part.slice(1, -1))}</span>
            ) : (
              <bdi>{part}</bdi>
            )
          }
        </For>
      </div>
      <Show when={props.rule.find}>
        <div class="mcp-rename-replace">
          {label("find")} <bdi>{props.rule.find}</bdi>{" "}
          <Show when={props.rule.replace} fallback={label("remove")}>
            {(value) => (
              <>
                {label("replace")} <bdi>{value}</bdi>
              </>
            )}
          </Show>
        </div>
      </Show>
      <p>{label("keep_extension")}</p>
    </div>
  )
}

// Both paths share a parent. Keep the directory visible once and give
// each filename its own line even when the path wraps on a narrow screen.
const RenamePreview = (props: {
  source: string
  target: string
  rule: RenameMatch
}) => {
  const t = useT()
  const label = (key: string) => t("users.mcp_keys.rename_rule." + key)
  const split = props.source.lastIndexOf("/")
  return (
    <div class="mcp-rename-preview">
      <dl>
        <div>
          <dt>{label("folder")}</dt>
          <dd>
            <bdi>{props.source.slice(0, split) || "/"}</bdi>
          </dd>
        </div>
        <div>
          <dt>{label("original")}</dt>
          <dd>
            <bdi>{props.source.slice(split + 1)}</bdi>
          </dd>
        </div>
        <div>
          <dt>{label("target")}</dt>
          <dd>
            <strong>
              <bdi>{props.target.slice(split + 1)}</bdi>
            </strong>
          </dd>
        </div>
      </dl>
      <Show
        when={props.rule.sequence || props.rule.date || props.rule.replacements}
      >
        <dl class="mcp-rename-values">
          <Show when={props.rule.sequence}>
            {(value) => (
              <div>
                <dt>{label("seq")}</dt>
                <dd>{value}</dd>
              </div>
            )}
          </Show>
          <Show when={props.rule.date}>
            {(value) => (
              <div>
                <dt>{label("date")}</dt>
                <dd>{value}</dd>
              </div>
            )}
          </Show>
          <Show when={props.rule.replacements}>
            {(count) => (
              <div>
                <dt>{label("count")}</dt>
                <dd>{count}</dd>
              </div>
            )}
          </Show>
        </dl>
      </Show>
    </div>
  )
}

interface Plan {
  key_id: number
  operation?: "move" | "rename" | "organize" | "mkdir"
  task_id: string
  state: string
  expires_at: string
  items: {
    month?: string
    parent_planned?: boolean
    rename_rule?: RenameMatch
    rule?: RuleMatch
    category?: string
    source?: string
    target: string
    source_driver?: string
    target_driver?: string
    size: number
    state: string
  }[]
  total_bytes: number
  server_relay: boolean
  text?: string
}

interface Verification {
  task_id: string
  item_index: number
  checked_at: string
  result: string
}

interface SelectedItem {
  plan: Plan
  index: number
  trigger: HTMLElement
}

type ReviewSource =
  | { keyId: number; label: string }
  | { keys: { id: number; label: string }[] }

export const MCPPlans = (props: ReviewSource) => {
  const t = useT()
  const handleResp = useMCPResponse()
  const center = "keys" in props
  const [task, setTask] = createSignal<TaskSummary>()
  const [tasks, setTasks] = createStore<TaskSummary[]>([])
  const [filter, setFilter] = createSignal<TaskFilter>("all")
  const [failed, setFailed] = createSignal(false)
  const overview = () => center && !task()
  const keyId = () => ("keyId" in props ? props.keyId : task()?.key_id)
  const label = (id?: number) =>
    "keys" in props
      ? props.keys.find((key) => key.id === id)?.label ||
        t("users.mcp_keys.unnamed")
      : props.label
  const base = () => "/me/mcp-keys/" + keyId() + "/plans"
  const triggerTitle = () =>
    t(center ? "users.mcp_keys.tasks.title" : "users.mcp_keys.reviews")
  let body: HTMLDivElement | undefined
  let titleElement: HTMLDivElement | undefined
  const [opened, setOpened] = createSignal(false)
  const [plans, setPlans] = createSignal<Plan[]>([])
  const [selected, setSelected] = createSignal<SelectedItem>()
  const [report, setReport] = createSignal<Verification>()
  const [checking, setChecking] = createSignal(false)
  const verifyText = (key: string) => t("users.mcp_keys.verification." + key)
  let heading: HTMLDivElement | undefined
  let checkRequest: AbortController | undefined
  const [loadingTasks, listTasks] = useFetch(
    (): PResp<TaskSummary[]> => r.get("/me/mcp-keys/tasks"),
  )
  const [loading, list] = useFetch(
    (): PResp<Plan[]> =>
      r.get(base(), { params: { task_id: task()?.task_id } }),
  )
  const [saving, decide] = useFetch(
    (p: Plan, action: "approve" | "reject"): PResp<Plan> =>
      r.post(
        base() +
          "/" +
          p.task_id +
          "/" +
          action +
          (p.operation ? "?operation=" + encodeURIComponent(p.operation) : ""),
      ),
  )
  const title = (p: Plan) =>
    p.state === "unreadable"
      ? t("users.mcp_keys.reviews")
      : p.operation === "organize" && p.items.some((item) => item.month)
        ? t("users.mcp_keys.monthly_sort")
        : p.operation === "organize" && p.items.some((item) => item.rule)
          ? t("users.mcp_keys.rule.title")
          : p.operation
            ? t("users.mcp_keys.operations." + p.operation)
            : t(
                p.server_relay
                  ? "users.mcp_keys.relay"
                  : "users.mcp_keys.draft",
              )
  const state = (key: string) => t("users.mcp_keys.states." + key)
  let timer: number | undefined
  let generation = 0
  const close = () => {
    if (saving()) return
    generation++
    window.clearTimeout(timer)
    checkRequest?.abort()
    setSelected(undefined)
    setReport(undefined)
    setOpened(false)
    setPlans([])
    setTask(undefined)
    setTasks([])
    setFilter("all")
    setFailed(false)
  }
  onCleanup(() => {
    checkRequest?.abort()
    generation++
    window.clearTimeout(timer)
  })
  const refresh = async () => {
    window.clearTimeout(timer)
    const current = ++generation
    if (overview()) {
      const res = await listTasks()
      if (current !== generation || !opened()) return
      handleResp(
        res,
        (rows) => {
          setFailed(false)
          const focused = document.activeElement
          const hadFocus =
            focused instanceof HTMLElement && body?.contains(focused)
          setTasks(reconcile(rows, { key: "task_id" }))
          if (hadFocus && !focused?.isConnected)
            body?.querySelector("select")?.focus()
          const active = rows.some((row) =>
            ["queued", "running"].includes(row.state),
          )
          timer = window.setTimeout(refresh, active ? 3000 : 15000)
        },
        () => {
          setTasks([])
          setFailed(true)
        },
      )
      return
    }
    const res = await list()
    if (current !== generation || !opened()) return
    handleResp(
      res,
      (result) => {
        setFailed(false)
        const currentTask = task()
        const rows = currentTask
          ? result.filter(
              (p) =>
                p.task_id === currentTask.task_id &&
                p.key_id === currentTask.key_id,
            )
          : result
        setPlans(rows)
        if (rows.some((p) => ["queued", "running"].includes(p.state))) {
          timer = window.setTimeout(refresh, 2000)
        } else {
          const next = Math.min(
            ...rows
              .filter((p) => p.state === "pending")
              .map((p) => Date.parse(p.expires_at)),
          )
          if (Number.isFinite(next))
            timer = window.setTimeout(
              refresh,
              Math.max(5000, next - Date.now() + 250),
            )
        }
      },
      () => {
        setFailed(true)
        setPlans([])
      },
    )
  }
  const openTask = (row: TaskSummary) => {
    setTask(row)
    setFailed(false)
    setPlans([])
    void refresh()
    queueMicrotask(() => {
      body?.scrollTo(0, 0)
      titleElement?.focus()
    })
  }
  const backToTasks = () => {
    if (saving()) return
    const previous = task()?.task_id
    setTask(undefined)
    setPlans([])
    setFailed(false)
    void refresh()
    queueMicrotask(() => {
      const buttons =
        body?.querySelectorAll<HTMLButtonElement>("button[data-task]")
      const trigger =
        buttons &&
        Array.from(buttons).find((el) => el.dataset.task === previous)
      const target = trigger ?? titleElement
      target?.focus()
    })
  }
  const verify = async (selection: SelectedItem) => {
    window.clearTimeout(timer)
    const current = ++generation
    setReport(undefined)
    setChecking(true)
    setSelected(selection)
    queueMicrotask(() => heading?.focus())
    const task = selection.plan.task_id
    checkRequest = new AbortController()
    const request: PResp<Verification> = r.get(
      base() + "/" + encodeURIComponent(task) + "/verify",
      { timeout: 25000, signal: checkRequest.signal },
    )
    const res = await request
    if (current !== generation || !opened()) return
    if (
      res.code === 200 &&
      res.data?.task_id === task &&
      res.data.item_index === selection.index
    )
      setReport(res.data)
    setChecking(false)
  }
  const backToReviews = () => {
    const current = selected()
    if (!current) return
    checkRequest?.abort()
    generation++
    setSelected(undefined)
    setReport(undefined)
    setChecking(false)
    queueMicrotask(() => current.trigger.focus())
    if (plans().some((p) => ["pending", "queued", "running"].includes(p.state)))
      timer = window.setTimeout(refresh, 2000)
  }
  // Hope's focus trap handles Escape on document capture. A nested back
  // action must keep that trap active until the dialog itself closes.
  createEffect(() => {
    if (!opened()) return
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        !(event.target instanceof Node) ||
        !body?.parentElement?.contains(event.target) ||
        (!task() && !selected() && !saving())
      )
        return
      event.stopPropagation()
      event.preventDefault()
      if (saving()) return
      if (selected()) backToReviews()
      else backToTasks()
    }
    window.addEventListener("keydown", onEscape, true)
    onCleanup(() => window.removeEventListener("keydown", onEscape, true))
  })
  const review = async (p: Plan, action: "approve" | "reject") => {
    if (
      action === "approve" &&
      !window.confirm(
        (p.operation === "mkdir"
          ? t("users.mcp_keys.confirm_mkdir")
          : p.operation
            ? title(p) + "\n" + t("users.mcp_keys.confirm_organize")
            : t("users.mcp_keys.confirm")) +
          "\n" +
          p.items
            .map((i) =>
              p.operation && i.source ? i.source + " → " + i.target : i.target,
            )
            .join("\n"),
      )
    )
      return
    window.clearTimeout(timer)
    handleResp(await decide(p, action))
    if (opened()) await refresh()
  }
  return (
    <>
      <Button
        class="mcp-action"
        size="sm"
        variant="outline"
        onClick={() => {
          setOpened(true)
          void refresh()
        }}
      >
        <FiClipboard aria-hidden="true" />
        {triggerTitle()}
      </Button>
      <Modal
        opened={opened()}
        onClose={() =>
          selected() ? backToReviews() : task() ? backToTasks() : close()
        }
        size="2xl"
        centered
        scrollBehavior="inside"
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form mcp-reviews">
          <ModalHeader
            ref={titleElement}
            tabIndex={-1}
            css={{ overflowWrap: "anywhere" }}
          >
            <Show when={!overview()} fallback={triggerTitle()}>
              {selected() ? verifyText("title") : t("users.mcp_keys.reviews")} #
              {keyId()}
            </Show>
          </ModalHeader>
          <ModalBody ref={body}>
            <Show when={overview() && opened()}>
              <MCPTaskList
                tasks={tasks}
                filter={filter()}
                onFilter={setFilter}
                label={label}
                onOpen={openTask}
                loading={loadingTasks()}
                failed={failed()}
              />
            </Show>
            <Show when={!overview()}>
              <Show when={label(keyId())}>
                <div class="mcp-review-key">
                  <bdi>{label(keyId())}</bdi>
                </div>
              </Show>
              <Show when={selected()}>
                {(selection) => {
                  const item = selection.plan.items[selection.index]
                  const matched = () =>
                    ["at_target", "at_source"].includes(report()?.result ?? "")
                  return (
                    <div class="mcp-check">
                      <div
                        ref={heading}
                        tabIndex={-1}
                        class="mcp-check-context"
                      >
                        {title(selection.plan)} · {item.source_driver} ·{" "}
                        {localBytes(item.size)}
                      </div>
                      <dl>
                        <dt>{t("users.mcp_keys.original_path")}</dt>
                        <dd>
                          <bdi>{item.source}</bdi>
                        </dd>
                        <dt>{t("users.mcp_keys.target_path")}</dt>
                        <dd>
                          <bdi>{item.target}</bdi>
                        </dd>
                      </dl>
                      <div
                        role="status"
                        aria-atomic="true"
                        class="mcp-check-result"
                        classList={{ "is-match": matched() }}
                      >
                        <Show
                          when={matched()}
                          fallback={<FiInfo aria-hidden="true" />}
                        >
                          <FiCheckCircle aria-hidden="true" />
                        </Show>
                        <div>
                          <strong>
                            {checking()
                              ? verifyText("loading")
                              : verifyText(report()?.result ?? "error")}
                          </strong>
                          <Show when={report()}>
                            {(r) => (
                              <p>
                                {verifyText("checked")} ·{" "}
                                {localTime(r.checked_at)}
                              </p>
                            )}
                          </Show>
                        </div>
                      </div>
                      <p>{verifyText("notice")}</p>
                    </div>
                  )
                }}
              </Show>
              <VStack
                style={{ display: selected() ? "none" : "flex" }}
                alignItems="stretch"
                spacing="$3"
              >
                <Text size="sm">{t("users.mcp_keys.review_notice")}</Text>
                <Show when={!plans().length}>
                  <Text role="status">
                    {t(
                      loading()
                        ? "users.mcp_keys.tasks.loading"
                        : failed()
                          ? "users.mcp_keys.tasks.error"
                          : task()
                            ? "users.mcp_keys.tasks.missing"
                            : "users.mcp_keys.no_plans",
                    )}
                  </Text>
                </Show>
                <For each={plans()}>
                  {(p) => (
                    <VStack
                      alignItems="stretch"
                      spacing="$2"
                      py="$3"
                      borderTop="1px solid $neutral5"
                      css={{ overflowWrap: "anywhere" }}
                    >
                      <Flex wrap="wrap" justifyContent="space-between" gap="$2">
                        <Text fontWeight="$semibold">
                          {title(p)}{" "}
                          <Show when={p.state !== "unreadable"}>
                            ·{" "}
                            {p.operation === "mkdir"
                              ? p.items.length
                              : localBytes(p.total_bytes)}
                          </Show>
                        </Text>
                        <Text fontWeight="$semibold">{state(p.state)}</Text>
                      </Flex>
                      <Show
                        when={
                          p.state === "interrupted" || p.state === "unreadable"
                        }
                      >
                        <Text size="sm" fontWeight="$semibold">
                          {t(
                            p.state === "interrupted"
                              ? "users.mcp_keys.interrupted_notice"
                              : "users.mcp_keys.unreadable_notice",
                          )}
                        </Text>
                      </Show>
                      <Text size="xs">
                        #{p.task_id}{" "}
                        <Show when={p.state === "pending"}>
                          {" "}
                          · {t("users.mcp_keys.expires")}{" "}
                          {localTime(p.expires_at)}
                        </Show>
                      </Text>
                      <Show when={p.operation && p.state === "pending"}>
                        <Text
                          size="sm"
                          fontWeight="$semibold"
                          color="$warning11"
                        >
                          {t(
                            p.operation === "mkdir"
                              ? "users.mcp_keys.mkdir_warning"
                              : "users.mcp_keys.organize_warning",
                          )}
                        </Text>
                      </Show>
                      <Show when={p.items[0]?.rename_rule}>
                        {(rule) => <RenameSummary rule={rule} />}
                      </Show>
                      <Show when={p.operation === "mkdir"}>
                        <ol class="mcp-folder-list">
                          <For each={p.items}>
                            {(item) => (
                              <li
                                classList={{
                                  "is-child": !!item.parent_planned,
                                }}
                              >
                                <FiFolderPlus aria-hidden="true" />
                                <div>
                                  <bdi>{item.target}</bdi>
                                  <p>
                                    <Show when={item.parent_planned}>
                                      {t("users.mcp_keys.mkdir_child")} ·{" "}
                                    </Show>
                                    {item.target_driver} · {state(item.state)}
                                  </p>
                                </div>
                              </li>
                            )}
                          </For>
                        </ol>
                      </Show>
                      <For each={p.operation === "mkdir" ? [] : p.items}>
                        {(item, index) => (
                          <VStack
                            alignItems="start"
                            spacing="$1"
                            p="$2"
                            bg="$neutral3"
                            borderRadius="$md"
                            css={{ whiteSpace: "pre-wrap" }}
                          >
                            <Show when={item.month}>
                              <Text size="xs" fontWeight="$semibold">
                                {t("users.mcp_keys.modified_month")} ·{" "}
                                {item.month}
                              </Text>
                            </Show>
                            <Show when={item.category && !item.rule?.category}>
                              <Text size="xs" fontWeight="$semibold">
                                {t(
                                  "users.mcp_keys.categories." + item.category,
                                )}
                              </Text>
                            </Show>
                            <Show when={item.target_driver}>
                              <Text size="xs">
                                {item.source_driver &&
                                item.source_driver !== item.target_driver
                                  ? item.source_driver + " → "
                                  : ""}
                                {item.target_driver}
                              </Text>
                            </Show>
                            <Show
                              when={item.rename_rule}
                              fallback={
                                <>
                                  <Show when={item.source}>
                                    <Text size="sm">
                                      {t("users.mcp_keys.original_path")} ·{" "}
                                      <bdi>{item.source}</bdi>
                                    </Text>
                                  </Show>
                                  <Text size="sm" fontWeight="$semibold">
                                    {t("users.mcp_keys.target_path")} ·{" "}
                                    <bdi>{item.target}</bdi>
                                  </Text>
                                </>
                              }
                            >
                              {(rule) => (
                                <RenamePreview
                                  source={item.source!}
                                  target={item.target}
                                  rule={rule}
                                />
                              )}
                            </Show>
                            <Text size="xs">
                              {localBytes(item.size)} · {state(item.state)}
                            </Text>
                            <Show when={item.rule}>
                              {(rule) => <RuleSummary rule={rule} />}
                            </Show>
                            <Show
                              when={
                                p.operation &&
                                ["unconfirmed", "interrupted"].includes(
                                  p.state,
                                ) &&
                                [
                                  "relocation_unconfirmed",
                                  "interrupted",
                                ].includes(item.state)
                              }
                            >
                              <Button
                                class="mcp-action"
                                variant="outline"
                                disabled={loading() || saving()}
                                onClick={(
                                  e: MouseEvent & {
                                    currentTarget: HTMLButtonElement
                                  },
                                ) =>
                                  void verify({
                                    plan: p,
                                    index: index(),
                                    trigger: e.currentTarget,
                                  })
                                }
                              >
                                <FiSearch aria-hidden="true" />
                                {verifyText("title")}
                              </Button>
                            </Show>
                          </VStack>
                        )}
                      </For>
                      <Show when={p.text}>
                        <Text
                          as="pre"
                          p="$2"
                          bg="$neutral3"
                          size="sm"
                          css={{
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {p.text}
                        </Text>
                      </Show>
                      <Show when={p.state === "pending"}>
                        <Flex gap="$2" wrap="wrap">
                          <Button
                            class="mcp-primary"
                            size="sm"
                            disabled={
                              saving() ||
                              loading() ||
                              Date.parse(p.expires_at) <= Date.now()
                            }
                            onClick={() => review(p, "approve")}
                          >
                            {t("users.mcp_keys.approve")}
                          </Button>
                          <Button
                            class="mcp-action"
                            size="sm"
                            variant="outline"
                            disabled={saving() || loading()}
                            onClick={() => review(p, "reject")}
                          >
                            {t("users.mcp_keys.reject")}
                          </Button>
                        </Flex>
                      </Show>
                    </VStack>
                  )}
                </For>
              </VStack>
            </Show>
          </ModalBody>
          <ModalFooter gap="$2" flexWrap="wrap">
            <Show when={selected()}>
              {(selection) => (
                <>
                  <Button
                    variant="outline"
                    class="mcp-action"
                    onClick={backToReviews}
                  >
                    <FiArrowLeft aria-hidden="true" />
                    {verifyText("back")}
                  </Button>
                  <Button
                    class="mcp-primary"
                    loading={checking()}
                    disabled={checking()}
                    onClick={() => void verify(selection)}
                  >
                    {verifyText("again")}
                  </Button>
                </>
              )}
            </Show>
            <Show when={!selected()}>
              <Show when={task()}>
                <Button
                  class="mcp-action"
                  disabled={saving()}
                  onClick={backToTasks}
                >
                  <FiArrowLeft aria-hidden="true" />
                  {t("users.mcp_keys.tasks.back")}
                </Button>
              </Show>
              <Button
                class="mcp-action"
                variant="outline"
                disabled={saving()}
                loading={overview() ? loadingTasks() : loading()}
                onClick={refresh}
              >
                {t("global.refresh")}
              </Button>
              <Button class="mcp-action" disabled={saving()} onClick={close}>
                {t("global.close")}
              </Button>
            </Show>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  )
}
