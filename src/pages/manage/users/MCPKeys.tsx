import {
  Button,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalCloseButton,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
  Checkbox,
} from "@hope-ui/solid"
import { createSignal, For, Show } from "solid-js"
import { useFetch, useT, useUtil } from "~/hooks"
import { PEmptyResp, PResp } from "~/types"
import { MCPActivity } from "./MCPActivity"
import type { KeyAlertRules } from "./MCPAdminKeys"
import { localTime, useMCPResponse } from "./mcpLocale"
import { r } from "~/utils"
import {
  FiActivity,
  FiArrowUp,
  FiCalendar,
  FiClock,
  FiCode,
  FiCopy,
  FiFolder,
  FiInfo,
  FiKey,
  FiLock,
  FiPlus,
  FiRefreshCw,
  FiRepeat,
  FiServer,
  FiShield,
  FiTrash2,
  FiX,
} from "solid-icons/fi"
import "./MCPKeys.css"
import { MCPClient } from "./MCPClient"
import { MCPPlans } from "./MCPPlans"
import { MCPConnectionCenter } from "./MCPConnectionCenter"

export interface MCPKey {
  previous_until?: string
  revision?: number
  paused?: boolean
  id: number
  label: string
  created_at: string
  expires_at: string | null
  last_used_at: string | null
  last_call_at?: string | null
  policy_version?: number
  policy_blocked?: boolean
  policy_reduced?: boolean
  roots?: string[]
  operations?: string[]
  unavailable_root_count?: number
}

const directPermissions = [
  ["analyze", "analyze"],
  ["hash_local", "hash_local"],
  ["read_text", "read"],
  ["read_large_text", "large_text"],
  ["read_document", "document"],
] as const
const approvalPermissions = [
  "request_mkdir",
  "request_organize",
  "request_write",
]
const canRequest = (key: MCPKey) =>
  approvalPermissions.some((op) => key.operations?.includes(op))

interface Capabilities {
  connection_center?: boolean
  quota?: {
    per_minute: number
    per_day: number
    usage: { minute_calls: number; day_calls: number }
    blocked?: { retry_at: string }
  } | null
  access_mode?: "inherit" | "scoped" | "disabled"
  access_management?: boolean
  site_keys?: boolean
  site_stats?: boolean
  site_audit_filters?: boolean
  site_key_alerts?: KeyAlertRules | null
  task_center?: boolean
  key_management?: boolean
  document_formats?: string[]
  enabled: boolean
  endpoint: string | null
  port: number
  can_create: boolean
  policy_versions: number[]
  operations: string[]
  search_state: string
}

interface Directory {
  path: string
  selectable: boolean
}

function localExpiry(old?: MCPKey, editing = false) {
  if (editing && !old?.expires_at) return ""
  const date = new Date(
    Math.min(
      editing ? Infinity : Date.now() + 30 * 86400000,
      old?.expires_at ? Date.parse(old.expires_at) : Infinity,
    ),
  )
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}

export const MCPKeys = (props: {
  userId?: number
  onSiteAccess?: (
    access:
      | {
          enabled: boolean
          policies: boolean
          stats: boolean
          auditFilters: boolean
          alerts?: KeyAlertRules | null
        }
      | undefined,
  ) => void
}) => {
  const t = useT()
  const handleResp = useMCPResponse()
  const [editing, setEditing] = createSignal<MCPKey>()
  const [rotation, setRotation] = createSignal<MCPKey>()
  const [docs, setDocs] = createSignal(false)
  const { copy } = useUtil()
  const endpoint = props.userId
    ? `/admin/user/${props.userId}/mcp-keys`
    : "/me/mcp-keys"
  const [loaded, setLoaded] = createSignal(false)
  const [keys, setKeys] = createSignal<MCPKey[]>([])
  const [caps, setCaps] = createSignal<Capabilities>()
  const [legacy, setLegacy] = createSignal(false)
  const [mode, setMode] = createSignal<"role" | "limited">()
  const [replace, setReplace] = createSignal<number>()
  const [label, setLabel] = createSignal("")
  const [expiry, setExpiry] = createSignal("")
  const [roots, setRoots] = createSignal<string[]>([])
  const [analyze, setAnalyze] = createSignal(false)
  const [hashLocal, setHashLocal] = createSignal(false)
  const [read, setRead] = createSignal(false)
  const [largeText, setLargeText] = createSignal(false)
  const [write, setWrite] = createSignal(false)
  const [organize, setOrganize] = createSignal(false)
  const [mkdir, setMkdir] = createSignal(false)
  const [path, setPath] = createSignal("/")
  const [dirs, setDirs] = createSignal<Directory[]>([])
  const [secret, setSecret] = createSignal("")
  const [loading, list] = useFetch((): PResp<MCPKey[]> => r.get(endpoint))
  const [checking, check] = useFetch(
    (): PResp<Capabilities> => r.get(endpoint + "/capabilities"),
  )
  const [browsing, browse] = useFetch(
    (path: string): PResp<Directory[]> =>
      r.get(endpoint + "/directories", { params: { path } }),
  )
  const limited = () => mode() === "limited"
  const scoped = () => !!caps()?.policy_versions.includes(1)
  const enabled = () => legacy() || !!(caps()?.can_create && caps()?.enabled)
  const payload = () => ({
    label: label().trim(),
    expires_at:
      editing() && expiry() === localExpiry(editing(), true)
        ? editing()?.expires_at ?? null
        : expiry()
          ? new Date(expiry()).toISOString()
          : null,
    ...(limited()
      ? {
          policy_version: 1,
          roots: roots(),
          operations: [
            "browse",
            ...(analyze() ? ["analyze"] : []),
            ...(analyze() && hashLocal() ? ["hash_local"] : []),
            ...(read() ? ["read_text"] : []),
            ...(read() && largeText() ? ["read_large_text"] : []),
            ...(docs() ? ["read_document"] : []),
            ...(write() ? ["request_write"] : []),
            ...(organize() ? ["request_organize"] : []),
            ...(mkdir() ? ["request_mkdir"] : []),
          ],
        }
      : {}),
  })
  const [creating, create] = useFetch(
    (): PResp<{ key: string; metadata: MCPKey }> =>
      r.post(endpoint + (limited() ? "/scoped" : ""), payload()),
  )
  const [updating, update] = useFetch(
    (k: MCPKey, state: boolean): PEmptyResp =>
      r.put(
        endpoint +
          "/" +
          k.id +
          (state ? "/state" : "") +
          "?revision=" +
          (k.revision ?? 0),
        state
          ? { paused: !k.paused, policy_version: k.policy_version ?? 0 }
          : { policy_version: k.policy_version ?? 0, ...payload() },
      ),
  )
  const [revoking, revoke] = useFetch(
    (id: number): PEmptyResp => r.delete(`${endpoint}/${id}`),
  )
  const formatTime = (value: string | null) =>
    value ? localTime(value) : t("users.mcp_keys.never")
  const expired = (key: MCPKey) =>
    !!key.expires_at && Date.parse(key.expires_at) <= Date.now()
  const busy = () =>
    loading() ||
    checking() ||
    creating() ||
    updating() ||
    revoking() ||
    browsing()
  const [setup, setSetup] = createSignal(false)
  const refresh = async () => {
    const [res, info] = await Promise.all([list(), check()])
    handleResp(res, (items) => {
      setKeys(items ?? [])
      setLoaded(true)
    })
    setLegacy(info.code === 404)
    props.onSiteAccess?.(
      info.code === 200 && info.data?.site_keys === true
        ? {
            enabled: info.data.enabled,
            policies: !!info.data.access_management,
            stats: !!info.data.site_stats,
            auditFilters:
              !!info.data.site_stats && !!info.data.site_audit_filters,
            alerts: info.data.site_key_alerts,
          }
        : undefined,
    )
    setCaps(
      info.code === 200 && Array.isArray(info.data?.policy_versions)
        ? info.data
        : undefined,
    )
  }
  let folderRequest = 0
  const openFolder = async (dir: string) => {
    const current = ++folderRequest
    const resp = await browse(dir)
    if (current !== folderRequest || !limited()) return
    handleResp(resp, (items) => {
      setPath(dir)
      setDirs(items)
    })
  }
  const start = (next: "limited" | "role", old?: MCPKey, edit = false) => {
    setEditing(edit ? old : undefined)
    setMode(next)
    setReplace(edit ? undefined : old?.id)
    setLabel(old?.label ?? "")
    setExpiry(next === "limited" || edit ? localExpiry(old, edit) : "")
    setRoots(edit ? old?.roots ?? [] : [])
    setAnalyze(edit && !!old?.operations?.includes("analyze"))
    setHashLocal(edit && !!old?.operations?.includes("hash_local"))
    setRead(edit && !!old?.operations?.includes("read_text"))
    setLargeText(edit && !!old?.operations?.includes("read_large_text"))
    setDocs(edit && !!old?.operations?.includes("read_document"))
    setWrite(edit && !!old?.operations?.includes("request_write"))
    setOrganize(edit && !!old?.operations?.includes("request_organize"))
    setMkdir(edit && !!old?.operations?.includes("request_mkdir"))
    setDirs([])
    setPath("/")
    if (next === "limited") void openFolder("/")
  }
  const submit = async () => {
    if (busy() || secret() || !mode()) return
    const key = editing()
    if (key) {
      if (!window.confirm(t("users.mcp_keys.confirm_edit"))) return
      handleResp(
        await update(key, false),
        () => {
          close()
          void refresh()
        },
        (_, code) => {
          if (code === 409) {
            close()
            void refresh()
          }
        },
      )
      return
    }
    const res = await create()
    handleResp(
      res,
      ({ key, metadata }) => {
        setKeys((items) => [metadata, ...items])
        setSecret(key)
      },
      () => {
        void refresh()
      },
    )
  }
  const close = () => {
    if (creating() || updating()) return
    setEditing(undefined)
    folderRequest++
    setMode(undefined)
    setSecret("")
    setReplace(undefined)
  }
  void refresh()

  return (
    <section class="mcp-access" classList={{ "mcp-embedded": !!props.userId }}>
      <header class="mcp-row mcp-title">
        <div>
          <Heading as={props.userId ? "h2" : "h1"}>
            {t("users.mcp_keys.heading")}
          </Heading>
          <p>{t("users.mcp_keys.intro")}</p>
        </div>
        <div class="mcp-group">
          <Show when={!props.userId && caps()?.connection_center && loaded()}>
            <MCPConnectionCenter
              keys={keys()}
              rotation={rotation()}
              cancel={() => setRotation(undefined)}
              refresh={refresh}
              endpoint={caps()?.endpoint}
              enabled={enabled()}
              search={caps()?.search_state}
            />
          </Show>
          <Show when={!props.userId && caps()?.task_center}>
            <MCPPlans keys={keys()} />
          </Show>
          <Show when={!props.userId && caps()?.key_management}>
            <MCPActivity keys={keys()} />
          </Show>
          <Button
            class="mcp-action"
            variant="outline"
            loading={loading() || checking()}
            disabled={busy() || !!mode()}
            onClick={refresh}
          >
            <FiRefreshCw aria-hidden="true" />
            {t("global.refresh")}
          </Button>
        </div>
      </header>

      <Show
        when={
          caps()?.access_mode === "disabled" || caps()?.access_mode === "scoped"
        }
      >
        <p class="mcp-access-note" role="status">
          {t(
            caps()?.access_mode === "disabled"
              ? "users.mcp_keys.access.denied"
              : "users.mcp_keys.access.limited",
          )}
        </p>
      </Show>
      <section
        class="mcp-server"
        hidden={caps()?.access_mode === "disabled"}
        aria-busy={checking()}
      >
        <div class="mcp-server-body">
          <div class="mcp-group">
            <h2>
              <FiServer aria-hidden="true" />
              {t("users.mcp_keys.server")}
            </h2>
            <Show when={caps()?.enabled}>
              <span class="mcp-online">{t("users.mcp_keys.enabled")}</span>
            </Show>
          </div>
          <Show when={!checking() && !caps()}>
            <p role="status">
              {legacy()
                ? t("users.mcp_keys.legacy")
                : t("users.mcp_keys.unavailable")}
            </p>
          </Show>
          <Show when={caps()}>
            {(cap) => (
              <Show
                when={cap.enabled}
                fallback={<p>{t("users.mcp_keys.disabled")}</p>}
              >
                <Show
                  when={cap.endpoint}
                  fallback={
                    <p>
                      {t("users.mcp_keys.url_missing")} {cap.port}
                    </p>
                  }
                >
                  {(url) => (
                    <div class="mcp-group mcp-address">
                      <div class="mcp-url">
                        <code dir="ltr">{url}</code>
                        <Button
                          class="mcp-action"
                          variant="ghost"
                          size="sm"
                          onClick={() => copy(url)}
                        >
                          <FiCopy aria-hidden="true" />
                          {t("users.mcp_keys.address")}
                        </Button>
                      </div>
                      <Button
                        class="mcp-action"
                        variant="outline"
                        onClick={() => setSetup(true)}
                      >
                        <FiCode aria-hidden="true" />
                        {t("users.mcp_keys.setup")}
                      </Button>
                    </div>
                  )}
                </Show>
                <Show when={cap.search_state === "unavailable"}>
                  <p class="mcp-info">
                    <FiInfo aria-hidden="true" />
                    {t("users.mcp_keys.index")}
                  </p>
                </Show>
              </Show>
            )}
          </Show>
        </div>
      </section>

      <Show when={caps()?.access_mode !== "disabled" && caps()?.quota}>
        {(q) => (
          <section
            class="mcp-usage"
            aria-label={t("users.mcp_keys.access.usage")}
          >
            <div class="mcp-group">
              <strong>{t("users.mcp_keys.access.usage")}</strong>
              <Show when={q.per_minute > 0}>
                <span>
                  {t("users.mcp_keys.access.minute_left", {
                    left: String(
                      Math.max(0, q.per_minute - q.usage.minute_calls),
                    ),
                    total: String(q.per_minute),
                  })}
                </span>
              </Show>
              <Show when={q.per_day > 0}>
                <span>
                  {t("users.mcp_keys.access.day_left", {
                    left: String(Math.max(0, q.per_day - q.usage.day_calls)),
                    total: String(q.per_day),
                  })}
                </span>
              </Show>
            </div>
            <Show
              when={q.blocked}
              fallback={<p>{t("users.mcp_keys.access.usage_hint")}</p>}
            >
              {(block) => (
                <p class="mcp-warning" role="status">
                  {t("users.mcp_keys.access.retry", {
                    time: localTime(block.retry_at),
                  })}
                </p>
              )}
            </Show>
          </section>
        )}
      </Show>
      <div class="mcp-row mcp-toolbar">
        <h2>
          {t("users.mcp_keys.list")}{" "}
          <Show when={loaded()}>
            <span class="mcp-count">{keys().length}</span>
          </Show>
        </h2>
        <Show when={enabled()}>
          <div class="mcp-group">
            <Show when={legacy() || caps()?.policy_versions.includes(0)}>
              <Button
                class="mcp-action"
                disabled={busy()}
                variant="outline"
                onClick={() => start("role")}
              >
                <FiShield aria-hidden="true" />
                {t("users.mcp_keys.role")}
              </Button>
            </Show>
            <Show when={scoped()}>
              <Button
                class="mcp-action mcp-primary"
                disabled={busy()}
                onClick={() => start("limited")}
              >
                <FiPlus aria-hidden="true" />
                {t("users.mcp_keys.new")}
              </Button>
            </Show>
          </div>
        </Show>
      </div>
      <Show when={loaded() && keys().length === 0}>
        <div class="mcp-card mcp-empty">
          <FiKey aria-hidden="true" />
          <h3>{t("users.mcp_keys.no_keys")}</h3>
          <Show when={enabled()}>
            <p>{t("users.mcp_keys.first_key")}</p>
          </Show>
        </div>
      </Show>
      <For each={keys()}>
        {(key) => (
          <article class="mcp-card mcp-key">
            <div class="mcp-row">
              <div class="mcp-group mcp-identity">
                <span class="mcp-key-icon">
                  <FiKey aria-hidden="true" />
                </span>
                <h3>
                  <bdi>{key.label || t("users.mcp_keys.unnamed")}</bdi>{" "}
                  <span>#{key.id}</span>
                </h3>
                <span
                  class="mcp-policy"
                  classList={{ "mcp-role": !key.policy_version }}
                >
                  <Show
                    when={key.policy_version === 1}
                    fallback={<FiShield aria-hidden="true" />}
                  >
                    <FiFolder aria-hidden="true" />
                  </Show>
                  {key.policy_version === 1
                    ? t("users.mcp_keys.limited")
                    : key.policy_version
                      ? t("users.mcp_keys.unknown")
                      : t("users.mcp_keys.role")}
                </span>
                <Show when={key.paused}>
                  <span class="mcp-warning">{t("users.mcp_keys.paused")}</span>
                </Show>
                <Show
                  when={
                    key.previous_until &&
                    Date.parse(key.previous_until) > Date.now()
                  }
                >
                  <span class="mcp-warning">
                    {t("users.mcp_keys.center.until")}{" "}
                    {formatTime(key.previous_until!)}
                  </span>
                </Show>
                <Show when={key.policy_blocked || key.policy_reduced}>
                  <span class="mcp-warning">
                    {t(
                      key.policy_blocked
                        ? "users.mcp_keys.access.blocked"
                        : "users.mcp_keys.access.reduced",
                    )}
                  </span>
                </Show>
                <Show when={expired(key)}>
                  <span class="mcp-warning">{t("users.mcp_keys.expired")}</span>
                </Show>
              </div>
              <div class="mcp-group mcp-actions">
                <Show
                  when={
                    !props.userId &&
                    caps()?.connection_center &&
                    !key.paused &&
                    !expired(key) &&
                    !key.policy_blocked
                  }
                >
                  <Button
                    class="mcp-action"
                    size="sm"
                    variant="outline"
                    disabled={busy() || !enabled()}
                    onClick={() => setRotation(key)}
                  >
                    {t("users.mcp_keys.center.rotate")}
                  </Button>
                </Show>
                <Show
                  when={
                    !props.userId &&
                    !key.paused &&
                    !expired(key) &&
                    canRequest(key)
                  }
                >
                  <MCPPlans keyId={key.id} label={key.label} />
                </Show>
                <Show
                  when={
                    caps()?.key_management &&
                    !expired(key) &&
                    (!key.policy_version || key.policy_version === 1)
                  }
                >
                  <Button
                    class="mcp-action"
                    size="sm"
                    variant="outline"
                    disabled={busy() || !enabled() || key.policy_blocked}
                    onClick={() =>
                      start(key.policy_version ? "limited" : "role", key, true)
                    }
                  >
                    {t("users.mcp_keys.edit")}
                  </Button>
                  <Button
                    class="mcp-action"
                    size="sm"
                    variant="outline"
                    disabled={
                      busy() ||
                      (!!key.paused && (!enabled() || key.policy_blocked))
                    }
                    onClick={async () => {
                      if (
                        !window.confirm(
                          (key.label || "") +
                            " #" +
                            key.id +
                            " · " +
                            t(
                              key.paused
                                ? "users.mcp_keys.confirm_resume"
                                : "users.mcp_keys.confirm_pause",
                            ),
                        )
                      )
                        return
                      handleResp(
                        await update(key, true),
                        () => void refresh(),
                        () => void refresh(),
                      )
                    }}
                  >
                    {t(
                      key.paused
                        ? "users.mcp_keys.resume"
                        : "users.mcp_keys.pause",
                    )}
                  </Button>
                </Show>
                <Show
                  when={
                    !key.policy_version &&
                    !expired(key) &&
                    scoped() &&
                    enabled()
                  }
                >
                  <Button
                    class="mcp-action"
                    size="sm"
                    disabled={busy()}
                    variant="outline"
                    onClick={() => start("limited", key)}
                  >
                    <FiRepeat aria-hidden="true" />
                    {t("users.mcp_keys.switch")}
                  </Button>
                </Show>
                <Button
                  class="mcp-action mcp-revoke"
                  size="sm"
                  variant="outline"
                  colorScheme="danger"
                  disabled={busy() || !!mode()}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        key.label +
                          " #" +
                          key.id +
                          " · " +
                          t("users.mcp_keys.confirm_revoke"),
                      )
                    )
                      return
                    handleResp(await revoke(key.id), () =>
                      setKeys((items) => items.filter((x) => x.id !== key.id)),
                    )
                  }}
                >
                  <FiTrash2 aria-hidden="true" />
                  {t("users.mcp_keys.revoke")}
                </Button>
              </div>
            </div>
            <Show when={key.policy_version === 1 && !key.policy_blocked}>
              <div class="mcp-scope">
                <div class="mcp-group">
                  <For each={key.roots}>
                    {(dir) => (
                      <code>
                        <FiFolder aria-hidden="true" />
                        <bdi>{dir}</bdi>
                      </code>
                    )}
                  </For>
                </div>
                <Show when={key.unavailable_root_count}>
                  <p class="mcp-warning">{t("users.mcp_keys.inactive")}</p>
                </Show>
                <dl class="mcp-permissions">
                  <div>
                    <dt>{t("users.mcp_keys.direct_access")}</dt>
                    <dd>
                      <ul>
                        <li>{t("users.mcp_keys.browse")}</li>
                        <For each={directPermissions}>
                          {([operation, label]) => (
                            <Show when={key.operations?.includes(operation)}>
                              <li>{t("users.mcp_keys." + label)}</li>
                            </Show>
                          )}
                        </For>
                      </ul>
                    </dd>
                  </div>
                  <Show when={canRequest(key)}>
                    <div>
                      <dt>{t("users.mcp_keys.needs_approval")}</dt>
                      <dd>
                        <ul>
                          <For each={approvalPermissions}>
                            {(operation) => (
                              <Show when={key.operations?.includes(operation)}>
                                <li>{t("users.mcp_keys." + operation)}</li>
                              </Show>
                            )}
                          </For>
                        </ul>
                      </dd>
                    </div>
                  </Show>
                </dl>
              </div>
            </Show>
            <dl class="mcp-stats">
              <div>
                <dt>
                  <FiCalendar aria-hidden="true" />
                  {t("users.mcp_keys.created")}
                </dt>
                <dd>{formatTime(key.created_at)}</dd>
              </div>
              <div>
                <dt>
                  <FiClock aria-hidden="true" />
                  {t("users.mcp_keys.expires")}
                </dt>
                <dd>{formatTime(key.expires_at)}</dd>
              </div>
              <div>
                <dt>
                  <FiLock aria-hidden="true" />
                  {t("users.mcp_keys.last_used")}
                </dt>
                <dd>{formatTime(key.last_used_at)}</dd>
              </div>
              <Show when={key.last_call_at !== undefined}>
                <div>
                  <dt>
                    <FiActivity aria-hidden="true" />
                    {t("users.mcp_keys.call")}
                  </dt>
                  <dd>
                    {key.last_call_at
                      ? formatTime(key.last_call_at)
                      : t("users.mcp_keys.waiting")}
                  </dd>
                </div>
              </Show>
            </dl>
          </article>
        )}
      </For>
      <Modal
        opened={setup()}
        onClose={() => setSetup(false)}
        size="2xl"
        centered
        scrollBehavior="inside"
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form">
          <ModalHeader>
            <FiCode aria-hidden="true" />
            {t("users.mcp_keys.setup")}
          </ModalHeader>
          <ModalCloseButton aria-label={t("global.close")} />
          <ModalBody>
            <Show when={caps()?.endpoint}>
              {(url) => <MCPClient endpoint={url} />}
            </Show>
          </ModalBody>
        </ModalContent>
      </Modal>
      <Modal
        opened={!!mode()}
        onClose={close}
        initialFocus=".mcp-form input"
        size="2xl"
        centered
        scrollBehavior="inside"
        closeOnOverlayClick={false}
        closeOnEsc={!creating()}
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form">
          <ModalHeader>
            <FiKey aria-hidden="true" />
            {secret()
              ? t("users.mcp_keys.ready")
              : editing()
                ? t("users.mcp_keys.edit")
                : replace()
                  ? t("users.mcp_keys.switch")
                  : limited()
                    ? t("users.mcp_keys.new")
                    : t("users.mcp_keys.role")}
          </ModalHeader>
          <Show when={!secret()}>
            <ModalCloseButton
              disabled={creating() || updating()}
              aria-label={t("global.close")}
            />
          </Show>
          <ModalBody>
            <Show
              when={secret()}
              fallback={
                <VStack w="$full" alignItems="stretch" spacing="$3">
                  <Text size="sm">
                    {limited()
                      ? t("users.mcp_keys.required")
                      : t("users.mcp_keys.scope")}
                  </Text>
                  <Show when={replace()}>
                    <Text size="sm">
                      #{replace()} ·{" "}
                      {t(
                        caps()?.access_mode === "scoped"
                          ? "users.mcp_keys.access.replace"
                          : "users.mcp_keys.keep",
                      )}
                    </Text>
                  </Show>
                  <Show when={editing()?.policy_reduced}>
                    <Text class="mcp-warning">
                      {t("users.mcp_keys.access.save_reduced")}
                    </Text>
                  </Show>
                  <Show when={editing()?.unavailable_root_count}>
                    <Text class="mcp-warning">
                      {t("users.mcp_keys.drop_inactive")}
                    </Text>
                  </Show>
                  <Flex wrap="wrap" gap="$3" w="$full">
                    <FormControl flex="1 1 12rem" minW="0">
                      <FormLabel for="mcp-label">
                        {limited()
                          ? t("users.mcp_keys.name")
                          : t("users.mcp_keys.label")}
                      </FormLabel>
                      <Input
                        id="mcp-label"
                        maxLength={128}
                        value={label()}
                        onInput={(e) => setLabel(e.currentTarget.value)}
                      />
                    </FormControl>
                    <FormControl flex="1 1 14rem" minW="0">
                      <FormLabel for="mcp-expiry">
                        {t("users.mcp_keys.expiry")}
                      </FormLabel>
                      <Input
                        id="mcp-expiry"
                        type="datetime-local"
                        value={expiry()}
                        onInput={(e) => setExpiry(e.currentTarget.value)}
                      />
                    </FormControl>
                  </Flex>
                  <Show when={limited()}>
                    <Text fontWeight="$semibold">
                      {t("users.mcp_keys.folders")} ({roots().length}/20)
                    </Text>
                    <div class="mcp-group mcp-selected">
                      <For each={roots()}>
                        {(dir) => (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={t("users.mcp_keys.remove_folder", {
                              path: dir,
                            })}
                            onClick={() =>
                              setRoots((items) =>
                                items.filter((x) => x !== dir),
                              )
                            }
                          >
                            <bdi>{dir}</bdi>
                            <FiX aria-hidden="true" />
                          </Button>
                        )}
                      </For>
                    </div>
                    <Flex wrap="wrap" alignItems="center" gap="$2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy() || path() === "/"}
                        onClick={() =>
                          openFolder(
                            path().slice(0, path().lastIndexOf("/")) || "/",
                          )
                        }
                      >
                        <FiArrowUp aria-hidden="true" />
                        {t("users.mcp_keys.parent")}
                      </Button>
                      <Text size="sm" css={{ overflowWrap: "anywhere" }}>
                        {path()}
                      </Text>
                    </Flex>
                    <VStack
                      w="$full"
                      alignItems="start"
                      spacing="$1"
                      class="mcp-folders"
                      maxH="14rem"
                      overflowY="auto"
                    >
                      <Show when={!dirs().length && !browsing()}>
                        <Text size="sm">{t("users.mcp_keys.empty")}</Text>
                      </Show>
                      <For each={dirs()}>
                        {(dir) => (
                          <Flex
                            alignItems="center"
                            justifyContent="space-between"
                            wrap="wrap"
                            gap="$2"
                            w="$full"
                          >
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy()}
                              onClick={() => openFolder(dir.path)}
                              css={{
                                whiteSpace: "normal",
                                overflowWrap: "anywhere",
                                height: "auto",
                              }}
                            >
                              <FiFolder aria-hidden="true" />
                              <bdi>{dir.path.split("/").pop()}</bdi>
                            </Button>
                            <Show when={dir.selectable}>
                              <Button
                                size="sm"
                                variant="outline"
                                aria-label={t("users.mcp_keys.select_folder", {
                                  path: dir.path,
                                })}
                                disabled={
                                  busy() ||
                                  roots().length >= 20 ||
                                  roots().includes(dir.path)
                                }
                                onClick={() =>
                                  setRoots((items) => [...items, dir.path])
                                }
                              >
                                {t("users.mcp_keys.select")}
                              </Button>
                            </Show>
                          </Flex>
                        )}
                      </For>
                    </VStack>
                    <Show when={caps()?.operations.includes("read_text")}>
                      <Checkbox
                        checked={read()}
                        onChange={(e) => {
                          setRead(e.currentTarget.checked)
                          if (!e.currentTarget.checked) setLargeText(false)
                        }}
                      >
                        {t("users.mcp_keys.read")}
                      </Checkbox>
                    </Show>
                    <Text size="sm">
                      {read()
                        ? t("users.mcp_keys.notice")
                        : t("users.mcp_keys.browse")}
                    </Text>
                    <Show
                      when={
                        read() && caps()?.operations.includes("read_large_text")
                      }
                    >
                      <Checkbox
                        checked={largeText()}
                        onChange={(e) => setLargeText(e.currentTarget.checked)}
                      >
                        {t("users.mcp_keys.large_text")}
                      </Checkbox>
                      <Text size="sm">{t("users.mcp_keys.large_notice")}</Text>
                    </Show>
                    <Show when={caps()?.operations.includes("read_document")}>
                      <Checkbox
                        checked={docs()}
                        onChange={(e) => setDocs(e.currentTarget.checked)}
                      >
                        {t("users.mcp_keys.document")} (
                        {caps()?.document_formats?.join(", ")})
                      </Checkbox>
                      <Show when={docs()}>
                        <Text size="sm">
                          {t("users.mcp_keys.document_notice")}
                        </Text>
                      </Show>
                    </Show>
                    <Show when={caps()?.operations.includes("analyze")}>
                      <Checkbox
                        checked={analyze()}
                        onChange={(e) => {
                          setAnalyze(e.currentTarget.checked)
                          if (!e.currentTarget.checked) setHashLocal(false)
                        }}
                      >
                        {t("users.mcp_keys.analyze")}
                      </Checkbox>
                      <Show when={analyze()}>
                        <Text size="sm">
                          {t("users.mcp_keys.analyze_notice")}
                        </Text>
                        <Show when={caps()?.operations.includes("hash_local")}>
                          <VStack alignItems="stretch" spacing="$1" ps="$5">
                            <Checkbox
                              checked={hashLocal()}
                              onChange={(e) =>
                                setHashLocal(e.currentTarget.checked)
                              }
                            >
                              {t("users.mcp_keys.hash_local")}
                            </Checkbox>
                            <Text size="sm">
                              {t("users.mcp_keys.hash_local_notice")}
                            </Text>
                          </VStack>
                        </Show>
                      </Show>
                    </Show>
                    <Show when={caps()?.operations.includes("request_write")}>
                      <Checkbox
                        checked={write()}
                        onChange={(e) => setWrite(e.currentTarget.checked)}
                      >
                        {t("users.mcp_keys.request_write")}
                      </Checkbox>
                      <Show when={write()}>
                        <Text size="sm">
                          {t("users.mcp_keys.write_notice")}
                        </Text>
                      </Show>
                    </Show>
                    <Show when={caps()?.operations.includes("request_mkdir")}>
                      <Checkbox
                        checked={mkdir()}
                        onChange={(e) => setMkdir(e.currentTarget.checked)}
                      >
                        {t("users.mcp_keys.request_mkdir")}
                      </Checkbox>
                      <Show when={mkdir()}>
                        <Text size="sm">
                          {t("users.mcp_keys.mkdir_notice")}
                        </Text>
                      </Show>
                    </Show>
                    <Show
                      when={caps()?.operations.includes("request_organize")}
                    >
                      <Checkbox
                        checked={organize()}
                        onChange={(e) => setOrganize(e.currentTarget.checked)}
                      >
                        {t("users.mcp_keys.request_organize")}
                      </Checkbox>
                      <Show when={organize()}>
                        <Text size="sm">
                          {t("users.mcp_keys.organize_notice")}
                        </Text>
                      </Show>
                    </Show>
                  </Show>
                </VStack>
              }
            >
              <VStack alignItems="start" spacing="$3">
                <Show when={replace()}>
                  <Text>
                    #{replace()} ·{" "}
                    {t(
                      caps()?.access_mode === "scoped"
                        ? "users.mcp_keys.access.replace"
                        : "users.mcp_keys.keep",
                    )}
                  </Text>
                </Show>
                <Text>{t("users.mcp_keys.once")}</Text>
                <Input
                  readOnly
                  ref={(el) => queueMicrotask(() => el.focus())}
                  value={secret()}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label={t("users.mcp_keys.ready")}
                />
                <Show when={caps()?.endpoint}>
                  {(url) => <MCPClient endpoint={url} secret={secret()} />}
                </Show>
              </VStack>
            </Show>
          </ModalBody>
          <ModalFooter gap="$2" flexWrap="wrap">
            <Button
              variant="outline"
              class="mcp-action"
              disabled={creating() || updating()}
              onClick={close}
            >
              {secret() ? t("global.close") : t("global.cancel")}
            </Button>
            <Show
              when={!secret()}
              fallback={
                <Button class="mcp-primary" onClick={() => copy(secret())}>
                  <FiCopy aria-hidden="true" />
                  {t("users.mcp_keys.copy")}
                </Button>
              }
            >
              <Button
                class="mcp-primary"
                loading={creating() || updating()}
                disabled={
                  busy() ||
                  !enabled() ||
                  (limited() &&
                    (!scoped() || !label().trim() || !roots().length))
                }
                onClick={submit}
              >
                {t(editing() ? "users.mcp_keys.save" : "users.mcp_keys.create")}
              </Button>
            </Show>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </section>
  )
}
