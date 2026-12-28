import {
  Button,
  Modal,
  ModalBody,
  ModalHeader,
  ModalFooter,
  ModalContent,
  ModalOverlay,
} from "@hope-ui/solid"
import {
  createSignal,
  createMemo,
  For,
  Show,
  onCleanup,
  onMount,
} from "solid-js"
import { FiBell, FiAlertCircle } from "solid-icons/fi"
import { useT, useUtil } from "~/hooks"
import { r, joinBase } from "~/utils"
import type { PResp } from "~/types"
import type { MCPKey } from "./MCPKeys"
import type { TaskSummary } from "./MCPTaskList"
import { localTime, useMCPResponse } from "./mcpLocale"
import "./MCPConnectionCenter.css"

type Notice = {
  id: number
  label: string
  username: string
  alerts: Record<string, number | boolean>
  handled: string[]
  version: string
}
type Feed = { alerts: Notice[]; tasks: TaskSummary[]; more: boolean }
type Consent = { client: string; redirect: string; location?: string }
const path = "/me/mcp-keys"
const permissions: Record<string, string> = {
  read_text: "read",
  read_large_text: "large_text",
  read_document: "document",
  browse: "center.browse",
}
export function MCPConnectionCenter(props: {
  keys: MCPKey[]
  rotation?: MCPKey
  refresh: () => Promise<void>
  cancel: () => void
  endpoint?: string | null
  enabled: boolean
  search?: string
}) {
  const t = useT(),
    respond = useMCPResponse(),
    { copy } = useUtil()
  const msg = (id: string) => t("users.mcp_keys.center." + id)
  const [feed, setFeed] = createSignal<Feed>()
  const [failed, setFailed] = createSignal(false)
  const [loading, setLoading] = createSignal(false)
  const [view, setView] = createSignal<"notices" | "diagnose" | "consent">()
  const [grace, setGrace] = createSignal(false)
  const [secret, setSecret] = createSignal("")
  const [pending, setPending] = createSignal(false)
  const [consent, setConsent] = createSignal<Consent>()
  const [selection, setSelection] = createSignal(0)
  const [checked, setChecked] = createSignal("")
  const active = (k: MCPKey) =>
    !k.paused &&
    !k.policy_blocked &&
    (!k.expires_at || Date.parse(k.expires_at) > Date.now())
  const candidates = () =>
    props.keys.filter(
      (k) =>
        active(k) &&
        k.policy_version === 1 &&
        !k.policy_reduced &&
        !k.unavailable_root_count &&
        k.roots?.length,
    )
  const selected = () => candidates().find((k) => k.id === selection())
  const taskName = (id: number) =>
    props.keys.find((k) => k.id === id)?.label || "#" + id
  const tasks = createMemo(() =>
    (feed()?.tasks ?? []).filter(
      (task) =>
        !["queued", "running", "expired", "rejected"].includes(task.state),
    ),
  )
  const fingerprint = () => [
    ...(feed()?.alerts ?? []).map((a) => a.version),
    ...tasks().map((x) => x.task_id + x.state),
  ]
  const [seen, setSeen] = createSignal<string[]>([])
  const count = () => fingerprint().filter((x) => !seen().includes(x)).length
  let disposed = false
  const request = new URL(location.href).searchParams.get("mcp_consent")
  const load = async () => {
    if (loading() || document.hidden) return
    setLoading(true)
    try {
      const result = await (r.get(path + "/notifications") as PResp<Feed>)
      if (disposed) return
      if (result.code !== 200) throw new Error()
      setFailed(false)
      setFeed(result.data)
    } catch {
      setFailed(true)
      setFeed(undefined)
    } finally {
      setLoading(false)
    }
  }
  const close = () => {
    if (pending()) return
    if (view() === "notices") setSeen(fingerprint())
    if (view() === "consent") {
      const url = new URL(location.href)
      url.searchParams.delete("mcp_consent")
      history.replaceState(history.state, "", url)
    }
    setView(undefined)
    props.cancel()
    setGrace(false)
    if (secret()) {
      setSecret("")
      void props.refresh()
      void load()
    }
  }
  const authorize = async (decision: "inspect" | "allow" | "deny") => {
    if (pending() || !request || window.self !== window.top) return
    const k = selected()
    if (decision === "allow" && !k) return
    setPending(true)
    try {
      const result = await (r.post(path + "/consent", {
        request,
        decision,
        key_id: k?.id,
        revision: k?.revision,
      }) as PResp<Consent>)
      if (disposed) return
      respond(
        result,
        (data) => {
          if (decision === "inspect") {
            setConsent(data)
            return
          }
          if (
            data.location &&
            data.location.startsWith(consent()!.redirect + "?")
          )
            location.assign(data.location)
        },
        () => setConsent(undefined),
      )
    } finally {
      setPending(false)
      if (!disposed) queueMicrotask(() => heading?.focus())
    }
  }
  const rotate = async () => {
    const k = props.rotation
    if (!k || pending()) return
    setPending(true)
    try {
      const result = await (r.post(
        path + "/" + k.id + "/rotate",
        { grace: grace() },
        { params: { revision: k.revision } },
      ) as PResp<{ key: string }>)
      if (!disposed)
        respond(
          result,
          (data) => setSecret(data.key),
          () => {
            props.cancel()
            setGrace(false)
            void props.refresh()
          },
        )
    } finally {
      setPending(false)
      if (!disposed && secret()) queueMicrotask(() => heading?.focus())
    }
  }
  let heading: HTMLSpanElement | undefined
  const switchView = (next: "notices" | "diagnose") => {
    if (view() === "notices") setSeen(fingerprint())
    setView(next)
    queueMicrotask(() => heading?.focus())
  }
  const diagnose = async () => {
    switchView("diagnose")
    setChecked("checking")
    try {
      const res = await fetch(joinBase("/mcp"), {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      })
      if (!disposed)
        setChecked(
          res.status === 401 &&
            res.headers.get("WWW-Authenticate")?.startsWith("Bearer")
            ? "reachable"
            : "unverified",
        )
    } catch {
      setChecked("unverified")
    }
  }
  onMount(() => {
    if (request) {
      setView("consent")
      void authorize("inspect")
    }
    void load()
    const timer = window.setInterval(load, 60000)
    document.addEventListener("visibilitychange", load)
    onCleanup(() => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", load)
    })
  })
  const title = () => msg(props.rotation ? "rotate" : view() ?? "notices")
  return (
    <>
      <Button
        class="mcp-action"
        variant="outline"
        onClick={() => {
          setView("notices")
          void load()
        }}
      >
        <FiBell aria-hidden="true" />
        {msg("notices")}
        <span aria-live="polite">
          <Show when={count()}>{count()}</Show>
        </span>
      </Button>
      <Modal
        opened={!!view() || !!props.rotation}
        onClose={close}
        centered
        size="2xl"
        scrollBehavior="inside"
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form mcp-center">
          <ModalHeader>
            <span ref={heading} tabIndex={-1}>
              {title()}
            </span>
          </ModalHeader>
          <ModalBody>
            <Show when={view() === "notices"}>
              <div class="mcp-row">
                <p>{msg("auto")}</p>
                <Button variant="outline" class="mcp-action" onClick={diagnose}>
                  {msg("diagnose")}
                </Button>
              </div>
              <Show when={failed()}>
                <p role="alert">{msg("error")}</p>
              </Show>
              <Show when={feed() && !fingerprint().length}>
                <p>{msg("empty")}</p>
              </Show>
              <For each={feed()?.alerts}>
                {(a) => (
                  <article class="mcp-event">
                    <strong>
                      <FiAlertCircle aria-hidden="true" />
                      {a.username} · {a.label} #{a.id}
                    </strong>
                    <p>
                      {Object.keys(a.alerts)
                        .filter((k) => !a.handled?.includes(k))
                        .map((k) => t("users.mcp_keys.site.alert_" + k))
                        .join(" · ")}
                    </p>
                  </article>
                )}
              </For>
              <Show when={feed()?.more}>
                <p>{msg("more")}</p>
              </Show>
              <Show when={tasks().length}>
                <p>{msg("tasks")}</p>
              </Show>
              <For each={tasks()}>
                {(task) => (
                  <article class="mcp-event">
                    <strong>
                      {taskName(task.key_id)} ·{" "}
                      {t("users.mcp_keys.states." + task.state)}
                    </strong>
                    <p>
                      {localTime(task.created_at)} · {task.succeeded} /{" "}
                      {task.total}
                    </p>
                  </article>
                )}
              </For>
            </Show>
            <Show when={view() === "diagnose"}>
              <p>{msg("probe")}</p>
              <For
                each={
                  [
                    [msg("service"), props.enabled],
                    [msg("address"), !!props.endpoint],
                    [msg("available"), props.keys.some(active)],
                    [msg("index"), props.search === "available"],
                  ] as const
                }
              >
                {(item) => (
                  <div class="mcp-row mcp-event">
                    <strong>{item[0]}</strong>
                    <span>{msg(item[1] ? "ready" : "check")}</span>
                  </div>
                )}
              </For>
              <p role="status">{msg(checked())}</p>
            </Show>
            <Show when={props.rotation}>
              {(k) => (
                <>
                  <strong>
                    {k.label} #{k.id}
                  </strong>
                  <Show
                    when={!secret()}
                    fallback={
                      <>
                        <p>{msg("save")}</p>
                        <input
                          aria-label={msg("new_key")}
                          readOnly
                          value={secret()}
                          onFocus={(e) => e.currentTarget.select()}
                        />
                      </>
                    }
                  >
                    <p>{msg("effect")}</p>
                    <label>
                      <input
                        type="checkbox"
                        checked={grace()}
                        onChange={(e) => setGrace(e.currentTarget.checked)}
                      />
                      {msg("grace")}
                    </label>
                  </Show>
                </>
              )}
            </Show>
            <Show when={view() === "consent"}>
              <Show
                when={consent()}
                fallback={
                  <p role="status">{msg(pending() ? "checking" : "invalid")}</p>
                }
              >
                {(client) => (
                  <>
                    <strong>{client.client}</strong>
                    <p>{client.redirect}</p>
                    <p>{msg("grant")}</p>
                    <Show
                      when={candidates().length}
                      fallback={<p>{msg("no_key")}</p>}
                    >
                      <label>
                        {msg("choose")}
                        <select
                          onChange={(e) =>
                            setSelection(Number(e.currentTarget.value))
                          }
                        >
                          <option value="0">{msg("choose")}</option>
                          <For each={candidates()}>
                            {(k) => (
                              <option value={k.id}>
                                {k.label} #{k.id}
                              </option>
                            )}
                          </For>
                        </select>
                      </label>
                      <Show when={selected()}>
                        {(k) => (
                          <article class="mcp-event">
                            <strong>{k.roots?.join(" · ")}</strong>
                            <p>
                              {k.operations
                                ?.map((op) =>
                                  t(
                                    "users.mcp_keys." + (permissions[op] ?? op),
                                  ),
                                )
                                .join(" · ")}
                            </p>
                          </article>
                        )}
                      </Show>
                    </Show>
                  </>
                )}
              </Show>
            </Show>
          </ModalBody>
          <ModalFooter>
            <Show when={view() === "notices"}>
              <Button class="mcp-action" disabled={loading()} onClick={load}>
                {t("global.refresh")}
              </Button>
            </Show>
            <Show when={view() === "diagnose"}>
              <Button class="mcp-action" onClick={() => switchView("notices")}>
                {msg("notices")}
              </Button>
            </Show>
            <Show
              when={view() === "consent" && consent()}
              fallback={
                <Button class="mcp-action" disabled={pending()} onClick={close}>
                  {t(
                    props.rotation && !secret()
                      ? "global.cancel"
                      : "global.close",
                  )}
                </Button>
              }
            >
              <Button
                class="mcp-action"
                disabled={pending()}
                onClick={() => authorize("deny")}
              >
                {msg("deny")}
              </Button>
              <Button
                class="mcp-primary"
                disabled={pending() || !selected()}
                onClick={() => authorize("allow")}
              >
                {msg("allow")}
              </Button>
            </Show>
            <Show when={props.rotation}>
              <Button
                class="mcp-primary"
                disabled={pending()}
                onClick={() => (secret() ? copy(secret()) : rotate())}
              >
                {secret() ? t("users.mcp_keys.copy") : msg("rotate")}
              </Button>
            </Show>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  )
}
