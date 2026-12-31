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
import {
  FiAlertCircle,
  FiCheckCircle,
  FiInfo,
  FiRefreshCw,
  FiTrash2,
} from "solid-icons/fi"
import { useFetch, useT } from "~/hooks"
import { PEmptyResp, PResp } from "~/types"
import { notify, r } from "~/utils"
import { localTime, useMCPResponse } from "./mcpLocale"
import { MCPAudit } from "./MCPAudit"
import { MCPAlertDialog, alertKinds, type AlertKind } from "./MCPAlertDialog"
import "./MCPAdminKeys.css"

export type KeyAlertRules = {
  hours: number
  failures: number
  throttles: number
  idle_days: number
  revision?: number
  disabled?: AlertKind[]
  expiry_days: number
}
export interface KeyRow {
  review?: { version: string; handled: AlertKind[] }
  id: number
  user_id: number
  username: string
  label: string
  revision: number
  policy_version: number
  policy_blocked?: boolean
  state: "active" | "paused" | "expired" | "disabled"
  expires_at: string | null
  created_at: string
  last_call_at: string | null
  alerts?: {
    failures?: number
    throttles?: number
    idle?: boolean
    expiring?: boolean
  }
}
type Decision = { action: "revoke" | "pause" | "resume"; entries: KeyRow[] }
type KeyPage = { entries: KeyRow[]; next: number; alert_rules?: KeyAlertRules }
const endpoint = "/admin/mcp-keys"
const states = ["active", "paused", "expired", "disabled"] as const

export const MCPAdminKeys = (props: {
  enabled: boolean
  auditFilters: boolean
  alerts?: KeyAlertRules | null
}) => {
  const t = useT()
  const text = (name: string, params?: Record<string, string>) =>
    t("users.mcp_keys.site." + name, params)
  const keyText = (name: string) => t("users.mcp_keys." + name)
  const stateLabel = (state: KeyRow["state"]) =>
    state === "paused" || state === "expired" ? keyText(state) : text(state)
  const handle = useMCPResponse()
  const [username, setUsername] = createSignal("")
  const [applied, setApplied] = createSignal("")
  const [state, setState] = createSignal("")
  const [alert, setAlert] = createSignal("")
  const [rules, setRules] = createSignal(props.alerts)
  const editable = () => rules()?.revision !== undefined
  const [review, setReview] = createSignal<KeyRow>()
  const handled = (key: KeyRow, kind: AlertKind) =>
    !!key.review?.handled.includes(kind)
  const notice = (key: KeyRow, kind: AlertKind) =>
    text("notice_" + kind, {
      count: String(key.alerts?.[kind]),
      hours: String(rules()?.hours),
      days: String(kind === "idle" ? rules()?.idle_days : rules()?.expiry_days),
    })
  const [rulesOpen, setRulesOpen] = createSignal(false)
  const activeAlerts = (key: KeyRow) =>
    alertKinds.filter((kind) => !!key.alerts?.[kind])
  const ruleText = (kind: AlertKind, rules: KeyAlertRules) =>
    text("rule_" + kind, {
      hours: String(rules.hours),
      failures: String(rules.failures),
      throttles: String(rules.throttles),
      idle: String(rules.idle_days),
      expiry: String(rules.expiry_days),
    })
  const [rows, setRows] = createSignal<KeyRow[]>([])
  const [pages, setPages] = createSignal([0])
  const [next, setNext] = createSignal(0)
  const [failed, setFailed] = createSignal(false)
  const [selection, setSelection] = createSignal<number[]>([])
  const [decision, setDecision] = createSignal<Decision>()
  const [inspect, setInspect] = createSignal<KeyRow>()
  let disposed = false
  let listHeading: HTMLDivElement | undefined
  onCleanup(() => {
    disposed = true
  })
  const [loading, fetchKeys] = useFetch(
    (before: number): PResp<KeyPage> =>
      r.get(endpoint, {
        params: {
          before,
          username: username(),
          state: state(),
          alert: alert() || undefined,
        },
      }),
  )
  const [saving, apply] = useFetch((choice: Decision): PEmptyResp => {
    if (choice.action === "revoke")
      return r.post(endpoint + "/revoke", {
        keys: choice.entries.map(({ id, user_id, revision }) => ({
          id,
          user_id,
          revision,
        })),
      })
    const key = choice.entries[0]
    return r.put(
      `/admin/user/${key.user_id}/mcp-keys/${key.id}/state?revision=${key.revision}`,
      {
        paused: choice.action === "pause",
        policy_version: key.policy_version,
      },
    )
  })
  const busy = () => loading() || saving()
  const load = async (history = [0], focus = false) => {
    if (busy() || disposed) return
    setSelection([])
    setApplied(username())
    setFailed(false)
    setPages(history)
    setNext(0)
    setRows([])
    const result = await fetchKeys(history[history.length - 1])
    if (disposed) return
    handle(
      result,
      (page) => {
        if (
          !Array.isArray(page?.entries) ||
          (alert() &&
            page.entries.some(
              (key) =>
                !activeAlerts(key).some(
                  (kind) =>
                    alert() === "any" ||
                    kind === alert() ||
                    (alert() === "handled" && handled(key, kind)) ||
                    (alert() === "pending" &&
                      key.review &&
                      !handled(key, kind)),
                ),
            ))
        ) {
          setFailed(true)
          return
        }
        // Revoking the last keys on a later page can leave that cursor empty.
        if (!page.entries.length && history.length > 1) {
          void load([0], focus)
          return
        }
        if (page.alert_rules) setRules(page.alert_rules)
        setRows(page.entries)
        setNext(page.next)
        if (focus) queueMicrotask(() => listHeading?.focus())
      },
      () => setFailed(true),
    )
  }
  const closeEditor = (refresh: boolean) => {
    const editingRules = rulesOpen()
    setReview(undefined)
    setRulesOpen(false)
    if (refresh && !disposed) {
      if (editingRules) setAlert("")
      void load(editingRules ? [0] : pages(), !editingRules)
    }
  }
  const reset = () => {
    setUsername("")
    setState("")
    setAlert("")
    void load()
  }
  const toggle = (id: number) =>
    setSelection((ids) =>
      ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id],
    )
  const askRevoke = () => {
    const entries = rows().filter((key) => selection().includes(key.id))
    if (entries.length) setDecision({ action: "revoke", entries })
  }
  const confirm = async () => {
    const choice = decision()
    if (!choice || busy()) return
    const result = await apply(choice)
    if (disposed) return
    setDecision(undefined)
    handle(result, () => {
      if (choice.action === "revoke")
        notify.success(
          text("success", { count: String(choice.entries.length) }),
        )
    })
    // Never retry an uncertain mutation or reuse a stale selection.
    void load(pages(), true)
  }
  const date = (value: string | null) =>
    value ? localTime(value) : keyText("never")
  void load()
  return (
    <section class="mcp-access mcp-admin">
      <header class="mcp-row mcp-title">
        <h1>{text("title")}</h1>
        <div class="mcp-group">
          <Show when={props.alerts}>
            <Button
              class="mcp-action mcp-key-rules"
              aria-haspopup="dialog"
              disabled={busy()}
              onClick={() => setRulesOpen(true)}
            >
              <FiInfo aria-hidden="true" />
              {text("rules")}
            </Button>
          </Show>
          <Button
            class="mcp-action"
            onClick={() => void load(applied() === username() ? pages() : [0])}
            disabled={busy()}
          >
            <FiRefreshCw aria-hidden="true" />
            {t("global.refresh")}
          </Button>
        </div>
      </header>
      <p>{props.enabled ? text("intro") : keyText("disabled")}</p>
      <form
        class="mcp-site-filters"
        classList={{ "mcp-alert-filters": !!props.alerts }}
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label>
          {text("username")}
          <input
            type="search"
            value={username()}
            disabled={busy()}
            placeholder={text("exact")}
            onInput={(e) => {
              setUsername(e.currentTarget.value)
              setSelection([])
            }}
          />
        </label>
        <label>
          {text("status")}
          <select
            disabled={busy()}
            value={state()}
            onChange={(e) => {
              setState(e.currentTarget.value)
              if (state() && state() !== "active") setAlert("")
              void load()
            }}
          >
            <option value="">{text("all")}</option>
            <For each={states}>
              {(s) => <option value={s}>{stateLabel(s)}</option>}
            </For>
          </select>
        </label>
        <Show when={props.alerts}>
          <label>
            {text("alert")}
            <select
              disabled={busy()}
              value={alert()}
              onChange={(e) => {
                setAlert(e.currentTarget.value)
                if (alert() && state() !== "active") setState("")
                void load()
              }}
            >
              <option value="">{text("all_alerts")}</option>
              <option value="any">{text("any_alert")}</option>
              <Show when={editable()}>
                <option value="pending">{text("pending")}</option>
                <option value="handled">{text("handled")}</option>
              </Show>
              <For each={alertKinds}>
                {(kind) => (
                  <option
                    value={kind}
                    disabled={rules()?.disabled?.includes(kind)}
                  >
                    {text("alert_" + kind)}
                    {rules()?.disabled?.includes(kind)
                      ? " · " + text("off")
                      : ""}
                  </option>
                )}
              </For>
            </select>
          </label>
        </Show>
        <div class="mcp-group">
          <Button class="mcp-primary" type="submit" disabled={busy()}>
            {text("filter")}
          </Button>
          <Button
            class="mcp-action"
            type="button"
            onClick={reset}
            disabled={busy()}
          >
            {text("reset")}
          </Button>
        </div>
      </form>
      <Show when={applied() !== username()}>
        <p role="status" class="mcp-site-message">
          {text("apply_hint")}
        </p>
      </Show>
      <div
        class="mcp-site-list"
        aria-busy={loading()}
        hidden={applied() !== username()}
      >
        <div class="mcp-row mcp-site-bar" tabIndex={-1} ref={listHeading}>
          <div class="mcp-group">
            <Button
              class="mcp-action"
              disabled={!rows().length || busy()}
              onClick={() =>
                setSelection(
                  selection().length ? [] : rows().map((key) => key.id),
                )
              }
            >
              {text(selection().length ? "clear_page" : "select_page")}
            </Button>
            <span role="status">
              {text("selection", { count: String(selection().length) })}
            </span>
          </div>
          <Button
            disabled={!selection().length || busy()}
            class="mcp-action mcp-revoke"
            onClick={askRevoke}
          >
            <FiTrash2 aria-hidden="true" />
            {text("revoke")}
          </Button>
        </div>
        <Show when={!rows().length}>
          <p class="mcp-site-message" role="status">
            {text(
              loading()
                ? "loading"
                : failed()
                  ? "failed"
                  : username() || state() || alert()
                    ? "empty"
                    : "none",
            )}
          </p>
        </Show>
        <ul>
          <For each={rows()}>
            {(key) => (
              <li
                class="mcp-site-row"
                classList={{ "is-selected": selection().includes(key.id) }}
              >
                <div class="mcp-key-owner">
                  <label class="mcp-site-identity">
                    <input
                      type="checkbox"
                      checked={selection().includes(key.id)}
                      aria-describedby={
                        props.alerts && key.alerts
                          ? "mcp-key-alert-" + key.id
                          : undefined
                      }
                      onChange={() => toggle(key.id)}
                      aria-label={text("pick", {
                        id: String(key.id),
                        owner: key.username,
                      })}
                    />
                    <span>
                      <strong>
                        <bdi>{key.label || keyText("unnamed")}</bdi> #{key.id}
                      </strong>
                      <span>
                        <bdi>{key.username}</bdi> ·{" "}
                        {keyText(
                          key.policy_version === 1
                            ? "limited"
                            : key.policy_version === 0
                              ? "role"
                              : "unknown",
                        )}
                      </span>
                    </span>
                  </label>
                  <Show when={props.alerts && key.alerts}>
                    <span class="mcp-key-alerts" id={"mcp-key-alert-" + key.id}>
                      <For each={activeAlerts(key)}>
                        {(kind) => (
                          <span
                            data-alert={kind}
                            classList={{ "is-handled": handled(key, kind) }}
                          >
                            <Show
                              when={handled(key, kind)}
                              fallback={<FiAlertCircle aria-hidden="true" />}
                            >
                              <FiCheckCircle aria-hidden="true" />
                            </Show>
                            <span>
                              {notice(key, kind)}
                              <Show when={handled(key, kind)}>
                                {" "}
                                · {text("handled")}
                              </Show>
                            </span>
                          </span>
                        )}
                      </For>
                    </span>
                    <Show when={editable() && key.review}>
                      <button
                        type="button"
                        class="mcp-key-audit mcp-review-open"
                        aria-haspopup="dialog"
                        aria-label={text("review_key", {
                          id: String(key.id),
                          owner: key.username,
                        })}
                        disabled={busy()}
                        onClick={() => setReview(key)}
                      >
                        {text("review")}
                      </button>
                    </Show>
                  </Show>
                </div>
                <dl>
                  <div>
                    <dt>{keyText("call")}</dt>
                    <dd>{date(key.last_call_at)}</dd>
                    <Show when={props.auditFilters}>
                      <dd>
                        <button
                          type="button"
                          class="mcp-key-audit"
                          disabled={busy()}
                          aria-haspopup="dialog"
                          aria-label={text("inspect_key", {
                            owner: key.username,
                            id: String(key.id),
                          })}
                          onClick={() => setInspect(key)}
                        >
                          {keyText("stats.audit")}
                        </button>
                      </dd>
                    </Show>
                  </div>
                  <div>
                    <dt>{keyText("expires")}</dt>
                    <dd>{date(key.expires_at)}</dd>
                  </div>
                </dl>
                <div class="mcp-site-state">
                  <span data-state={key.state}>{stateLabel(key.state)}</span>
                  <Show when={key.policy_blocked}>
                    <span class="mcp-warning">{keyText("access.blocked")}</span>
                  </Show>
                  <Show
                    when={
                      (key.state === "active" || key.state === "paused") &&
                      (key.policy_version === 0 || key.policy_version === 1)
                    }
                  >
                    <Button
                      class="mcp-action"
                      disabled={
                        busy() ||
                        (key.state === "paused" &&
                          (!props.enabled || key.policy_blocked))
                      }
                      aria-label={text(
                        key.state === "paused" ? "resume_key" : "pause_key",
                        { owner: key.username, id: String(key.id) },
                      )}
                      onClick={() =>
                        setDecision({
                          action: key.state === "paused" ? "resume" : "pause",
                          entries: [key],
                        })
                      }
                    >
                      {keyText(key.state === "paused" ? "resume" : "pause")}
                    </Button>
                  </Show>
                </div>
              </li>
            )}
          </For>
        </ul>
        <Show when={next() || pages().length > 1}>
          <div class="mcp-group mcp-site-pages">
            <Button
              class="mcp-action"
              disabled={busy() || pages().length <= 1}
              onClick={() => void load(pages().slice(0, -1), true)}
            >
              {text("previous")}
            </Button>
            <span>{text("page", { page: String(pages().length) })}</span>
            <Button
              class="mcp-action"
              disabled={busy() || !next()}
              onClick={() => void load([...pages(), next()], true)}
            >
              {text("next")}
            </Button>
          </div>
        </Show>
      </div>
      <Show when={editable() && (rulesOpen() || review()) && rules()}>
        {(current) => (
          <MCPAlertDialog
            rules={current}
            target={review()}
            notice={notice}
            close={closeEditor}
          />
        )}
      </Show>
      <Show when={rulesOpen() && !editable() && rules()}>
        {(rules) => (
          <Modal
            opened
            onClose={() => setRulesOpen(false)}
            centered
            scrollBehavior="inside"
            initialFocus=".mcp-rules-close"
            motionPreset="none"
          >
            <ModalOverlay />
            <ModalContent class="mcp-access mcp-form">
              <ModalHeader>{text("rules")}</ModalHeader>
              <ModalBody>
                <p>{text("rule_scope")}</p>
                <dl class="mcp-alert-rules">
                  <For each={alertKinds}>
                    {(kind) => (
                      <div>
                        <dt>{text("alert_" + kind)}</dt>
                        <dd>{ruleText(kind, rules)}</dd>
                      </div>
                    )}
                  </For>
                </dl>
                <p>{text("rule_retention")}</p>
              </ModalBody>
              <ModalFooter>
                <Button
                  class="mcp-action mcp-rules-close"
                  onClick={() => setRulesOpen(false)}
                >
                  {t("global.close")}
                </Button>
              </ModalFooter>
            </ModalContent>
          </Modal>
        )}
      </Show>
      <Show when={inspect()}>
        {(key) => (
          <MCPAudit
            initial={{}}
            period="7d"
            ownerKey={key}
            close={() => setInspect(undefined)}
          />
        )}
      </Show>
      <Modal
        opened={!!decision()}
        onClose={() => {
          if (!saving()) setDecision(undefined)
        }}
        centered
        scrollBehavior="inside"
        closeOnOverlayClick={false}
        initialFocus=".mcp-site-cancel"
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form">
          <Show when={decision()}>
            {(choice) => (
              <>
                <ModalHeader>
                  {choice.action === "revoke"
                    ? text("confirm", { count: String(choice.entries.length) })
                    : keyText(choice.action)}
                </ModalHeader>
                <ModalBody>
                  <p>
                    {choice.action === "revoke"
                      ? text("warning")
                      : keyText("confirm_" + choice.action)}
                  </p>
                  <ul class="mcp-site-confirm">
                    <For each={choice.entries}>
                      {(key) => (
                        <li>
                          <strong>
                            <bdi>{key.username}</bdi>
                          </strong>{" "}
                          · <bdi>{key.label || keyText("unnamed")}</bdi> #
                          {key.id}
                        </li>
                      )}
                    </For>
                  </ul>
                </ModalBody>
                <ModalFooter gap="$2" flexWrap="wrap">
                  <Button
                    class="mcp-action mcp-site-cancel"
                    disabled={saving()}
                    onClick={() => setDecision(undefined)}
                  >
                    {t("global.cancel")}
                  </Button>
                  <Button
                    class={
                      choice.action === "revoke"
                        ? "mcp-site-danger"
                        : "mcp-primary"
                    }
                    loading={saving()}
                    onClick={confirm}
                  >
                    {keyText(choice.action)}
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
