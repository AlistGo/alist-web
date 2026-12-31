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
import { useFetch, useT } from "~/hooks"
import { PResp } from "~/types"
import { r } from "~/utils"
import { localTime, useMCPResponse } from "./mcpLocale"

export type AuditFilter = {
  username?: string
  tool?: string
  outcome?: string
  source?: string
  key_id?: string
}
type Entry = {
  id: number
  username: string
  user_id: number
  tool: string
  key_id?: number
  source: "key" | "http" | "stdio"
  created_at: string
  duration_ms: number
  outcome: string
  limit_kind?: "minute" | "day"
}
type Page = { entries: Entry[]; next: number }

export const MCPAudit = (props: {
  initial: AuditFilter
  period: string
  tools?: string[]
  auditFilters?: boolean
  ownerKey?: { id: number; username: string; user_id: number; label: string }
  close: () => void
}) => {
  const t = useT(),
    handle = useMCPResponse()
  const text = (id: string, params?: Record<string, string>) =>
    t("users.mcp_keys.stats." + id, params)
  const site = (id: string, params?: Record<string, string>) =>
    t("users.mcp_keys.site." + id, params)
  const state = (key: string) => t("users.mcp_keys.states." + key)
  const [filter, setFilter] = createSignal<AuditFilter>(props.initial)
  const [period, setPeriod] = createSignal(props.period)
  const invalidID = () => {
    const id = filter().key_id
    return !!id && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
  }
  let idInput: HTMLInputElement | undefined
  const [draft, setDraft] = createSignal(false)
  const [page, setPage] = createSignal<Page>()
  const [history, setHistory] = createSignal([0])
  let disposed = false
  let list: HTMLDivElement | undefined
  onCleanup(() => {
    disposed = true
  })
  const [loading, fetchEvents] = useFetch(
    (before: number): PResp<Page> =>
      r.get("/admin/mcp-audit", {
        params: {
          period: period(),
          before,
          ...filter(),
          ...(props.ownerKey && {
            key_id: String(props.ownerKey.id),
            source: "key",
            username: props.ownerKey.username,
          }),
        },
      }),
  )
  const load = async (pages = [0], focus = false) => {
    if (loading()) return
    if (invalidID()) {
      idInput?.focus()
      return
    }
    // Disabling a focused form control can move focus to the document body,
    // outside the modal's Escape handler. Park it on the persistent results.
    const opener = document.activeElement
    list?.focus({ preventScroll: true })
    setDraft(false)
    setHistory(pages)
    setPage(undefined)
    const res = await fetchEvents(pages[pages.length - 1])
    if (disposed) return
    handle(res, (data) => {
      // A stale server or proxy must never show a broader result as a key's log.
      const key = props.ownerKey
      const id = key?.id ?? Number(filter().key_id)
      const source = id ? "key" : filter().source
      if (
        Array.isArray(data?.entries) &&
        data.entries.every(
          (row) =>
            (!key || row.user_id === key.user_id) &&
            (!id || row.key_id === id) &&
            (!source || row.source === source),
        )
      )
        setPage(data)
    })
    if (document.activeElement === list) {
      if (focus) list?.scrollIntoView({ block: "start" })
      else if (opener instanceof HTMLElement && opener.closest(".mcp-audit"))
        opener.focus({ preventScroll: true })
    }
  }
  const change = (values: AuditFilter) => {
    setDraft(true)
    setFilter(values)
    setPage(undefined)
  }
  void load()
  return (
    <Modal
      opened
      onClose={props.close}
      centered
      closeOnOverlayClick={false}
      scrollBehavior="inside"
      size="3xl"
      initialFocus=".mcp-audit-close"
      motionPreset="none"
    >
      <ModalOverlay />
      <ModalContent class="mcp-access mcp-form mcp-audit">
        <ModalHeader>
          {text("audit")} ·{" "}
          {props.ownerKey
            ? text("key", { id: String(props.ownerKey.id) })
            : text(period())}
        </ModalHeader>
        <ModalBody>
          <Show when={props.ownerKey}>
            {(key) => (
              <strong class="mcp-audit-owner">
                <bdi>{key.label || t("users.mcp_keys.unnamed")}</bdi> ·{" "}
                <bdi>{key.username}</bdi>
              </strong>
            )}
          </Show>
          <p>{text("retention")}</p>
          <form
            class="mcp-site-filters"
            classList={{
              "mcp-audit-expanded": !!props.auditFilters,
              "mcp-audit-single": !!props.ownerKey,
            }}
            onSubmit={(e) => {
              e.preventDefault()
              void load()
            }}
          >
            <Show
              when={!props.ownerKey}
              fallback={
                <label>
                  {text("period")}
                  <select
                    value={period()}
                    disabled={loading()}
                    onChange={(e) => {
                      setPeriod(e.currentTarget.value)
                      void load()
                    }}
                  >
                    <option value="24h">{text("24h")}</option>
                    <option value="7d">{text("7d")}</option>
                  </select>
                </label>
              }
            >
              <label>
                {site("username")}
                <input
                  type="search"
                  placeholder={site("exact")}
                  value={filter().username ?? ""}
                  disabled={loading()}
                  onInput={(e) =>
                    change({ ...filter(), username: e.currentTarget.value })
                  }
                />
              </label>
              <Show when={props.auditFilters}>
                <label>
                  {text("source")}
                  <select
                    disabled={loading()}
                    value={filter().source ?? ""}
                    onChange={(e) => {
                      const source = e.currentTarget.value
                      change({
                        ...filter(),
                        source,
                        key_id: source === "key" ? filter().key_id : undefined,
                      })
                      void load()
                    }}
                  >
                    <option value="">{text("all_sources")}</option>
                    <option value="key">{text("api_key")}</option>
                    <option value="http">{text("http")}</option>
                    <option value="stdio">{text("stdio")}</option>
                  </select>
                </label>
                <label>
                  {text("key_id")}
                  <input
                    ref={idInput}
                    type="search"
                    inputmode="numeric"
                    autocomplete="off"
                    value={filter().key_id ?? ""}
                    disabled={
                      loading() ||
                      filter().source === "http" ||
                      filter().source === "stdio"
                    }
                    aria-invalid={invalidID()}
                    aria-describedby={
                      invalidID() ? "mcp-key-id-error" : undefined
                    }
                    onInput={(e) => {
                      const id = e.currentTarget.value.trim()
                      change({
                        ...filter(),
                        key_id: id || undefined,
                        source: id ? "key" : filter().source,
                      })
                    }}
                  />
                </label>
              </Show>
              <label>
                {text("tool")}
                <select
                  disabled={loading()}
                  value={filter().tool ?? ""}
                  onChange={(e) => {
                    change({ ...filter(), tool: e.currentTarget.value })
                    void load()
                  }}
                >
                  <option value="">{text("all_tools")}</option>
                  <For each={props.tools}>
                    {(tool) => <option value={tool}>{tool}</option>}
                  </For>
                </select>
              </label>
            </Show>
            <label>
              {text("outcome")}
              <select
                disabled={loading()}
                value={filter().outcome ?? ""}
                onChange={(e) => {
                  change({ ...filter(), outcome: e.currentTarget.value })
                  void load()
                }}
              >
                <option value="">{text("all_outcomes")}</option>
                <For each={["succeeded", "failed", "denied", "throttled"]}>
                  {(key) => <option value={key}>{state(key)}</option>}
                </For>
              </select>
            </label>
            <div class="mcp-group">
              <Button class="mcp-primary" type="submit" disabled={loading()}>
                {props.ownerKey ? t("global.refresh") : site("filter")}
              </Button>
              <Button
                class="mcp-action"
                type="button"
                disabled={loading()}
                onClick={() => {
                  setPeriod(props.period)
                  change({})
                  void load()
                }}
              >
                {site("reset")}
              </Button>
            </div>
            <Show when={invalidID()}>
              <p id="mcp-key-id-error" role="alert">
                {text("invalid_id")}
              </p>
            </Show>
          </form>
          <div
            class="mcp-site-list"
            role="region"
            aria-label={text("audit")}
            ref={list}
            tabIndex={-1}
            aria-busy={loading()}
          >
            <Show
              when={!!page()?.entries.length}
              fallback={
                <p class="mcp-site-message" role="status">
                  {text(
                    loading()
                      ? "loading"
                      : page()
                        ? "no_records"
                        : draft()
                          ? "apply"
                          : "failed_load",
                  )}
                </p>
              }
            >
              <ul>
                <For each={page()?.entries}>
                  {(row) => (
                    <li
                      class="mcp-audit-row"
                      classList={{ "mcp-audit-key-row": !!props.ownerKey }}
                    >
                      <Show when={!props.ownerKey}>
                        <div>
                          <strong>
                            <bdi title={row.username}>{row.username}</bdi>
                          </strong>
                          <p>
                            {text(row.source, { id: String(row.key_id ?? "") })}
                          </p>
                        </div>
                      </Show>
                      <div>
                        <bdi>{row.tool}</bdi>
                        <p>
                          <time dateTime={row.created_at}>
                            {localTime(row.created_at)}
                          </time>
                        </p>
                      </div>
                      <div>
                        <strong data-outcome={row.outcome}>
                          {row.limit_kind
                            ? text("limit_" + row.limit_kind)
                            : state(row.outcome)}
                        </strong>
                        <p>
                          {text("duration", { ms: String(row.duration_ms) })}
                        </p>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={!!page()?.next || (!draft() && history().length > 1)}>
              <div class="mcp-group mcp-site-pages">
                <Button
                  class="mcp-action"
                  disabled={loading() || history().length < 2}
                  onClick={() => void load(history().slice(0, -1), true)}
                >
                  {site("previous")}
                </Button>
                <span>{site("page", { page: String(history().length) })}</span>
                <Button
                  class="mcp-action"
                  disabled={loading() || !page()?.next}
                  onClick={() => void load([...history(), page()!.next], true)}
                >
                  {site("next")}
                </Button>
              </div>
            </Show>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            class="mcp-action"
            variant="outline"
            disabled={loading() || draft() || !page()?.entries.length}
            onClick={() => {
              const rows = page()?.entries
              if (!rows?.length) return
              const link = document.createElement("a")
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(rows, null, 2)], {
                  type: "application/json",
                }),
              )
              link.href = url
              link.download = "alist-mcp-audit-" + rows[0].id + ".json"
              link.click()
              window.setTimeout(() => URL.revokeObjectURL(url), 10000)
            }}
          >
            {t("users.mcp_keys.center.export")}
          </Button>
          <Button class="mcp-action mcp-audit-close" onClick={props.close}>
            {t("global.close")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
