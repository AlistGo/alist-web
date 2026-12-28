import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
} from "@hope-ui/solid"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { FiRefreshCw } from "solid-icons/fi"
import { useFetch, useT } from "~/hooks"
import { PEmptyResp, PResp } from "~/types"
import { notify, r } from "~/utils"
import { useMCPResponse } from "./mcpLocale"
import "./MCPAccess.css"

type Kind = "site" | "role" | "user"
type Mode = "inherit" | "scoped" | "disabled"
const periods = ["per_minute", "per_day"] as const
type Period = (typeof periods)[number]
type Quota = Record<Period, number>
type Limit = { mode: Mode; operations: string[]; quota?: Quota }
type Rule = {
  quota?: Quota
  kind: Kind
  subject_id: number
  revision: number
  mode: Mode
  operations: string[] | null
}
type Subject = { name: string; rule: Rule; inherited: Limit; effective: Limit }
type Page = { entries: Subject[]; next: number }
const endpoint = "/admin/mcp-access"
const parseQuota = (raw: string) => {
  const value = raw.trim()
  if (!value) return 0
  return /^\d+$/.test(value) && Number(value) <= 1_000_000_000
    ? Number(value)
    : NaN
}
const strictest = (local: number, upper: number) =>
  local && upper ? Math.min(local, upper) : local || upper
const ops = [
  "browse",
  "read_text",
  "read_large_text",
  "read_document",
  "analyze",
  "hash_local",
  "request_mkdir",
  "request_write",
  "request_organize",
]
const labels: Record<string, string> = {
  read_text: "read",
  read_large_text: "large_text",
  read_document: "document",
}
const parent: Record<string, string> = {
  read_large_text: "read_text",
  hash_local: "analyze",
}

export const MCPAccess = () => {
  const t = useT()
  const text = (id: string, params?: Record<string, string>) =>
    t("users.mcp_keys.access." + id, params)
  const site = (id: string, params?: Record<string, string>) =>
    t("users.mcp_keys.site." + id, params)
  const opLabel = (op: string) => t("users.mcp_keys." + (labels[op] || op))
  const handle = useMCPResponse()
  const [kind, setKind] = createSignal<Kind>("user")
  const [name, setName] = createSignal("")
  const [applied, setApplied] = createSignal("")
  const [pages, setPages] = createSignal([0])
  const [globalRule, setGlobalRule] = createSignal<Subject>()
  const [page, setPage] = createSignal<Page>()
  const [editing, setEditing] = createSignal<Subject>()
  const [mode, setMode] = createSignal<Mode>("inherit")
  const [selected, setSelected] = createSignal<string[]>([])
  const [limits, setLimits] = createSignal<Record<Period, string>>({
    per_minute: "",
    per_day: "",
  })
  const inputs: Partial<Record<Period, HTMLInputElement>> = {}
  const amount = (period: Period) => parseQuota(limits()[period])
  const invalid = (period: Period) => Number.isNaN(amount(period))
  const quotaLabel = (q?: Quota) =>
    periods
      .filter((k) => q?.[k])
      .map((k) => text(k + "_count", { count: String(q![k]) }))
      .join(text("separator"))
  const effectiveQuota = (upper?: Quota): Quota => ({
    per_minute: strictest(amount("per_minute"), upper?.per_minute ?? 0),
    per_day: strictest(amount("per_day"), upper?.per_day ?? 0),
  })
  let disposed = false
  let list: HTMLDivElement | undefined
  let section: HTMLElement | undefined
  onCleanup(() => {
    disposed = true
  })
  const [checking, fetchGlobal] = useFetch(
    (): PResp<Page> => r.get(endpoint, { params: { kind: "site" } }),
  )
  const [loading, fetchPage] = useFetch(
    (before: number): PResp<Page> =>
      r.get(endpoint, { params: { kind: kind(), name: applied(), before } }),
  )
  const [saving, save] = useFetch(
    (rule: Rule): PEmptyResp => r.put(endpoint, rule),
  )
  const busy = () => checking() || loading() || saving()
  const load = async (history = [0], focus = false) => {
    if (busy() || disposed) return
    setApplied(name())
    setPages(history)
    const [g, p] = await Promise.all([
      fetchGlobal(),
      fetchPage(history[history.length - 1]),
    ])
    if (disposed) return
    setGlobalRule(undefined)
    setPage(undefined)
    handle(g, (data) => setGlobalRule(data?.entries?.[0]))
    handle(p, (data) => {
      if (Array.isArray(data?.entries)) setPage(data)
    })
    if (focus) queueMicrotask(() => list?.focus())
  }
  const open = (s: Subject) => {
    setLimits({
      per_minute: String(s.rule.quota?.per_minute || ""),
      per_day: String(s.rule.quota?.per_day || ""),
    })
    setMode(s.rule.mode)
    setSelected(s.rule.mode === "scoped" ? s.rule.operations || [] : ["browse"])
    setEditing(s)
  }
  const toggle = (op: string, checked: boolean) =>
    setSelected((prev) =>
      checked
        ? [...prev, op]
        : prev.filter((x) => x !== op && parent[x] !== op),
    )
  const operations = () =>
    mode() === "scoped" ? ops.filter((op) => selected().includes(op)) : []
  const changed = (rule: Rule) =>
    periods.some((k) => amount(k) !== (rule.quota?.[k] ?? 0)) ||
    rule.mode !== mode() ||
    (rule.operations?.length || 0) !== operations().length ||
    operations().some((op) => !rule.operations?.includes(op))
  const submit = async (s: Subject) => {
    if (busy() || !changed(s.rule)) return
    const error = periods.find(invalid)
    if (error) {
      inputs[error]?.focus()
      return
    }
    const result = await save({
      ...s.rule,
      quota: s.rule.quota
        ? { per_minute: amount("per_minute"), per_day: amount("per_day") }
        : undefined,
      mode: mode(),
      operations: operations(),
    })
    if (disposed) return
    handle(result, () => notify.success(text("saved")))
    if (result.code === 200 || result.code === 409) {
      setEditing(undefined)
      setName(applied())
      await load(pages())
      // The reload replaces the original opener. Wait until the modal has
      // released its focus trap before focusing the refreshed row.
      requestAnimationFrame(() => {
        if (disposed || editing()) return
        const target = section?.querySelector<HTMLButtonElement>(
          `button[data-rule="${s.rule.kind}-${s.rule.subject_id}"]`,
        )
        const destination = target ?? list
        destination?.focus()
      })
    }
  }
  const preview = (upper: Limit): Limit => {
    if (mode() === "disabled" || upper.mode === "disabled")
      return { mode: "disabled", operations: [] }
    if (mode() === "inherit") return upper
    return {
      mode: "scoped",
      operations: operations().filter((op) => upper.operations.includes(op)),
    }
  }
  const title = (s: Subject) => (s.rule.kind === "site" ? text("site") : s.name)
  const summary = (limit: Limit) =>
    limit.mode === "scoped"
      ? text("count", { count: String(limit.operations.length) })
      : text(limit.mode === "disabled" ? "disabled" : "normal")
  const detail = (limit: Limit) =>
    limit.mode === "scoped"
      ? limit.operations.map(opLabel).join(text("separator"))
      : summary(limit)
  const ruleName = (rule: Rule) =>
    text(rule.mode === "inherit" && rule.kind === "site" ? "normal" : rule.mode)
  const Row = (props: { subject: Subject }) => {
    const s = props.subject
    return (
      <div class="mcp-rule-row">
        <div>
          <strong>
            <bdi>{title(s)}</bdi>
          </strong>
          <Show when={s.rule.kind !== "site"}>
            <p>
              {text(s.rule.kind)} #{s.rule.subject_id}
            </p>
          </Show>
        </div>
        <dl>
          <div>
            <dt>{text("rule")}</dt>
            <dd>
              {ruleName(s.rule)}
              <Show when={quotaLabel(s.rule.quota)}>
                {(label) => <p>{label}</p>}
              </Show>
            </dd>
          </div>
          <div>
            <dt>{text("effective")}</dt>
            <dd data-mode={s.effective.mode}>
              {summary(s.effective)}
              <Show
                when={
                  s.effective.mode !== "disabled" &&
                  quotaLabel(s.effective.quota)
                }
              >
                {(label) => <p>{label}</p>}
              </Show>
            </dd>
          </div>
        </dl>
        <Button
          class="mcp-action"
          disabled={busy()}
          aria-label={text("edit_for", { name: title(s) })}
          data-rule={s.rule.kind + "-" + s.rule.subject_id}
          onClick={() => open(s)}
        >
          {text("edit")}
        </Button>
      </div>
    )
  }
  void load()
  return (
    <section class="mcp-access mcp-admin mcp-rules" ref={section}>
      <header class="mcp-row mcp-title">
        <h1>{text("title")}</h1>
        <Button
          class="mcp-action"
          disabled={busy()}
          onClick={() => void load(name() === applied() ? pages() : [0])}
        >
          <FiRefreshCw aria-hidden="true" />
          {t("global.refresh")}
        </Button>
      </header>
      <p>{text("intro")}</p>
      <div class="mcp-rule-global">
        <Show
          when={globalRule()}
          fallback={
            <p role="status">{text(checking() ? "loading" : "failed")}</p>
          }
        >
          {(s) => <Row subject={s} />}
        </Show>
      </div>
      <form
        class="mcp-site-filters"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label>
          {text("kind")}
          <select
            value={kind()}
            disabled={busy()}
            onChange={(e) => {
              setKind(e.currentTarget.value as Kind)
              setName("")
              void load()
            }}
          >
            <option value="user">{text("user")}</option>
            <option value="role">{text("role")}</option>
          </select>
        </label>
        <label>
          {text(kind() + "_name")}
          <input
            type="search"
            value={name()}
            disabled={busy()}
            placeholder={text("exact")}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </label>
        <div class="mcp-group">
          <Button type="submit" class="mcp-primary" disabled={busy()}>
            {site("filter")}
          </Button>
          <Button
            type="button"
            class="mcp-action"
            disabled={busy()}
            onClick={() => {
              setName("")
              void load()
            }}
          >
            {site("reset")}
          </Button>
        </div>
      </form>
      <div
        class="mcp-site-list"
        ref={list}
        tabIndex={-1}
        aria-busy={loading()}
        aria-label={text(kind())}
      >
        <Show
          when={!loading() && page()?.entries.length}
          fallback={
            <p class="mcp-site-message" role="status">
              {text(loading() ? "loading" : page() ? "empty" : "failed")}
            </p>
          }
        >
          <ul>
            <For each={page()?.entries}>
              {(s) => (
                <li>
                  <Row subject={s} />
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={!!page()?.next || pages().length > 1}>
          <div class="mcp-group mcp-site-pages">
            <Button
              class="mcp-action"
              disabled={busy() || pages().length <= 1}
              onClick={() => void load(pages().slice(0, -1), true)}
            >
              {site("previous")}
            </Button>
            <span>{site("page", { page: String(pages().length) })}</span>
            <Button
              class="mcp-action"
              disabled={busy() || !page()?.next}
              onClick={() => void load([...pages(), page()!.next], true)}
            >
              {site("next")}
            </Button>
          </div>
        </Show>
      </div>
      <Modal
        opened={!!editing()}
        onClose={() => {
          if (!saving()) setEditing(undefined)
        }}
        closeOnOverlayClick={false}
        centered
        size="2xl"
        scrollBehavior="inside"
        initialFocus=".mcp-rule-mode"
        motionPreset="none"
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form mcp-rule-modal">
          <Show when={editing()}>
            {(s) => (
              <>
                <ModalHeader>{text("edit_" + s.rule.kind)}</ModalHeader>
                <ModalBody>
                  <strong>
                    <bdi>{title(s)}</bdi>
                  </strong>
                  <Show when={s.rule.kind !== "site"}>
                    <p>{text("upper", { limit: detail(s.inherited) })}</p>
                  </Show>
                  <label class="mcp-rule-choice">
                    {text("rule")}
                    <select
                      class="mcp-rule-mode"
                      disabled={saving()}
                      value={mode()}
                      onChange={(e) => setMode(e.currentTarget.value as Mode)}
                    >
                      <option value="inherit">
                        {text(s.rule.kind === "site" ? "normal" : "inherit")}
                      </option>
                      <option value="scoped">{text("scoped")}</option>
                      <option value="disabled">{text("disabled")}</option>
                    </select>
                  </label>
                  <p>{text("hint_" + mode())}</p>
                  <Show when={mode() === "scoped"}>
                    <fieldset class="mcp-rule-ops" disabled={saving()}>
                      <legend>{text("ops")}</legend>
                      <For each={ops}>
                        {(op) => (
                          <label>
                            <input
                              type="checkbox"
                              value={op}
                              checked={selected().includes(op)}
                              disabled={
                                op === "browse" ||
                                (!!parent[op] &&
                                  !selected().includes(parent[op]))
                              }
                              onChange={(e) =>
                                toggle(op, e.currentTarget.checked)
                              }
                            />
                            {opLabel(op)}
                          </label>
                        )}
                      </For>
                    </fieldset>
                  </Show>
                  <Show when={s.rule.quota}>
                    <fieldset class="mcp-quota" disabled={saving()}>
                      <legend>{text("quota")}</legend>
                      <p id="mcp-quota-hint">{text("quota_hint")}</p>
                      <For each={periods}>
                        {(period) => (
                          <div>
                            <label for={"mcp-" + period}>{text(period)}</label>
                            <input
                              id={"mcp-" + period}
                              ref={(el) => {
                                inputs[period] = el
                              }}
                              type="text"
                              inputMode="numeric"
                              value={limits()[period]}
                              placeholder={text("no_limit")}
                              aria-invalid={invalid(period)}
                              aria-describedby={
                                invalid(period)
                                  ? "mcp-error-" + period
                                  : "mcp-quota-hint"
                              }
                              onInput={(e) =>
                                setLimits({
                                  ...limits(),
                                  [period]: e.currentTarget.value,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.isComposing) {
                                  e.preventDefault()
                                  void submit(s)
                                }
                              }}
                            />
                            <Show when={invalid(period)}>
                              <p
                                class="mcp-warning"
                                role="alert"
                                id={"mcp-error-" + period}
                              >
                                {text("quota_error")}
                              </p>
                            </Show>
                          </div>
                        )}
                      </For>
                      <Show when={quotaLabel(s.inherited.quota)}>
                        {(label) => <p>{text("upper", { limit: label })}</p>}
                      </Show>
                    </fieldset>
                  </Show>
                  <div class="mcp-rule-preview" role="status">
                    <strong>{text("effective")}</strong>
                    <p>{detail(preview(s.inherited))}</p>
                    <Show
                      when={
                        s.rule.quota &&
                        preview(s.inherited).mode !== "disabled" &&
                        !periods.some(invalid)
                      }
                    >
                      <p>
                        {quotaLabel(effectiveQuota(s.inherited.quota)) ||
                          text("unlimited")}
                      </p>
                    </Show>
                    <Show
                      when={
                        mode() === "scoped" &&
                        operations().length >
                          preview(s.inherited).operations.length
                      }
                    >
                      <p>{text("capped")}</p>
                    </Show>
                  </div>
                  <p>{text("impact")}</p>
                </ModalBody>
                <ModalFooter gap="$2" flexWrap="wrap">
                  <Button
                    class="mcp-action"
                    disabled={saving()}
                    onClick={() => setEditing(undefined)}
                  >
                    {t("global.cancel")}
                  </Button>
                  <Button
                    class="mcp-primary"
                    loading={saving()}
                    disabled={!changed(s.rule) || saving()}
                    onClick={() => void submit(s)}
                  >
                    {t("users.mcp_keys.save")}
                  </Button>
                </ModalFooter>
              </>
            )}
          </Show>
        </ModalContent>
      </Modal>
    </section>
  )
}
