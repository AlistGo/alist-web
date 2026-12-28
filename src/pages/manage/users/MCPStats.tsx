import { Button } from "@hope-ui/solid"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { FiRefreshCw, FiList, FiChevronRight } from "solid-icons/fi"
import { useFetch, useT } from "~/hooks"
import { currentLang } from "~/app/i18n"
import { PResp } from "~/types"
import { r } from "~/utils"
import { localTime, useMCPResponse } from "./mcpLocale"
import { MCPAudit, AuditFilter } from "./MCPAudit"
import "./MCPStats.css"

type Period = "24h" | "7d"
const metrics = ["total", "failed", "denied", "throttled"] as const
type Counts = Record<(typeof metrics)[number], number>
type Bucket = Counts & { start: string }
type Report = Counts & {
  as_of: string
  trend: Bucket[]
  users: { user_id: number; username: string; total: number }[]
  tools: { tool: string; total: number }[]
}

export const MCPStats = (props: { auditFilters: boolean }) => {
  const t = useT(),
    handle = useMCPResponse()
  const text = (id: string, params?: Record<string, string>) =>
    t("users.mcp_keys.stats." + id, params)
  const locale = () => currentLang().replaceAll("_", "-")
  const count = (n: number) => n.toLocaleString(locale())
  const percent = (n: number, total: number) =>
    (n / total).toLocaleString(locale(), {
      style: "percent",
      maximumFractionDigits: 2,
    })
  const [period, setPeriod] = createSignal<Period>("24h")
  const [report, setReport] = createSignal<Report>()
  const [audit, setAudit] = createSignal<AuditFilter>()
  const [index, setIndex] = createSignal(0)
  const interval = (s: Report) => {
    const step = Math.max(
      1,
      Math.ceil(Math.max(...s.trend.map((v) => v.total)) / 3),
    )
    const unit = 10 ** Math.floor(Math.log10(step))
    return Math.ceil(step / unit) * unit
  }
  const tick = (n: number) =>
    n.toLocaleString(locale(), {
      notation: "compact",
      maximumFractionDigits: 1,
    })
  let disposed = false
  onCleanup(() => {
    disposed = true
  })
  const [loading, fetchStats] = useFetch(
    (period: Period): PResp<Report> =>
      r.get("/admin/mcp-stats", { params: { period } }),
  )
  const load = async (next: Period) => {
    if (loading()) return
    setPeriod(next)
    setReport(undefined)
    const res = await fetchStats(next)
    if (disposed) return
    handle(res, (data) => {
      if (
        !data?.trend?.length ||
        !Array.isArray(data.users) ||
        !Array.isArray(data.tools)
      )
        return
      setIndex(data.trend.length - 1)
      setReport(data)
    })
  }
  const stamp = (bucket: Bucket) =>
    new Date(bucket.start).toLocaleString(locale(), {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      ...(period() === "24h"
        ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" as const }
        : {}),
    })
  const readout = (b: Bucket) =>
    text("point", {
      time: stamp(b),
      total: count(b.total),
      failed: count(b.failed),
      denied: count(b.denied),
      throttled: count(b.throttled),
    })
  const ranks = (
    title: string,
    rows: { name: string; total: number }[],
    filter: "username" | "tool",
    total: number,
  ) => (
    <section>
      <h2>{title}</h2>
      <ol>
        <For each={rows}>
          {(row, i) => (
            <li>
              <button
                type="button"
                onClick={() => setAudit({ [filter]: row.name })}
                aria-label={text("inspect", {
                  name: row.name,
                  count: count(row.total),
                })}
              >
                <span class="mcp-rank-number">{i() + 1}</span>
                <span class="mcp-rank-name">
                  <bdi title={row.name}>{row.name}</bdi>
                  <span class="mcp-rank-track">
                    <span
                      style={{ width: (100 * row.total) / rows[0].total + "%" }}
                    />
                  </span>
                </span>
                <span>{count(row.total)}</span>
                <span class="mcp-rank-share">{percent(row.total, total)}</span>
                <FiChevronRight aria-hidden="true" />
              </button>
            </li>
          )}
        </For>
      </ol>
    </section>
  )
  void load(period())
  return (
    <section class="mcp-access mcp-admin mcp-report">
      <header class="mcp-row mcp-title">
        <h1>{text("title")}</h1>
        <div class="mcp-group">
          <Button
            class="mcp-action"
            disabled={loading()}
            onClick={() => void load(period())}
          >
            <FiRefreshCw aria-hidden="true" />
            {t("global.refresh")}
          </Button>
          <Button
            class="mcp-primary"
            disabled={!report()}
            onClick={() => setAudit({})}
          >
            <FiList aria-hidden="true" />
            {text("audit")}
          </Button>
        </div>
      </header>
      <div class="mcp-row mcp-period">
        <div role="group" aria-label={text("period")}>
          <For each={["24h", "7d"] as const}>
            {(p) => (
              <button
                type="button"
                disabled={loading()}
                aria-pressed={period() === p}
                onClick={() => {
                  if (period() !== p) void load(p)
                }}
              >
                {text(p)}
              </button>
            )}
          </For>
        </div>
        <Show when={report()}>
          {(s) => <p>{text("updated", { time: localTime(s.as_of) })}</p>}
        </Show>
      </div>
      <Show
        when={report()}
        fallback={
          <p class="mcp-site-message" role="status">
            {text(loading() ? "loading" : "failed_load")}
          </p>
        }
      >
        {(s) => (
          <Show
            when={s.total > 0}
            fallback={
              <p class="mcp-site-message" role="status">
                {text("empty")}
              </p>
            }
          >
            <section class="mcp-report-plot">
              <div class="mcp-metrics">
                <For each={metrics}>
                  {(key) => (
                    <button
                      type="button"
                      data-metric={key}
                      onClick={() =>
                        setAudit({ outcome: key === "total" ? "" : key })
                      }
                    >
                      <span>
                        {text(key)}
                        <FiChevronRight aria-hidden="true" />
                      </span>
                      <strong>
                        {key === "failed"
                          ? percent(s.failed, s.total)
                          : count(s[key])}
                      </strong>
                      <Show when={key === "failed"}>
                        <small>
                          {text("calls", { count: count(s.failed) })}
                        </small>
                      </Show>
                    </button>
                  )}
                </For>
              </div>
              <p class="mcp-metric-note">{text("definition")}</p>
              <div class="mcp-trend">
                <div class="mcp-row">
                  <h2>{text("trend")}</h2>
                  <span aria-hidden="true">{readout(s.trend[index()])}</span>
                </div>
                <div class="mcp-chart" dir="ltr">
                  <div class="mcp-axis" aria-hidden="true">
                    <For each={[3, 2, 1, 0]}>
                      {(v) => <span>{tick(v * interval(s))}</span>}
                    </For>
                  </div>
                  <div class="mcp-histogram">
                    <div class="mcp-bars" aria-hidden="true">
                      <For each={s.trend}>
                        {(b, i) => (
                          <div
                            classList={{ "mcp-bar-selected": i() === index() }}
                          >
                            <span
                              style={{
                                height:
                                  (100 * b.total) / (3 * interval(s)) + "%",
                              }}
                            />
                            <small>
                              {period() === "7d"
                                ? b.start.slice(8, 10)
                                : i() % 4 === 0
                                  ? b.start.slice(11, 13)
                                  : ""}
                            </small>
                          </div>
                        )}
                      </For>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max={s.trend.length - 1}
                      step="1"
                      value={index()}
                      aria-label={text("trend")}
                      aria-valuetext={readout(s.trend[index()])}
                      onInput={(e) => setIndex(e.currentTarget.valueAsNumber)}
                      onPointerMove={(e) => {
                        if (e.pointerType !== "mouse" || e.buttons) return
                        const rect = e.currentTarget.getBoundingClientRect()
                        setIndex(
                          Math.max(
                            0,
                            Math.min(
                              s.trend.length - 1,
                              Math.floor(
                                ((e.clientX - rect.left) / rect.width) *
                                  s.trend.length,
                              ),
                            ),
                          ),
                        )
                      }}
                    />
                  </div>
                </div>
              </div>
            </section>
            <div class="mcp-ranks">
              {ranks(
                text("users"),
                s.users.map((u) => ({ name: u.username, total: u.total })),
                "username",
                s.total,
              )}
              {ranks(
                text("tools"),
                s.tools.map((v) => ({ name: v.tool, total: v.total })),
                "tool",
                s.total,
              )}
            </div>
          </Show>
        )}
      </Show>
      <Show when={audit()}>
        {(initial) => (
          <MCPAudit
            auditFilters={props.auditFilters}
            initial={initial}
            period={period()}
            tools={report()?.tools.map((v) => v.tool) ?? []}
            close={() => setAudit(undefined)}
          />
        )}
      </Show>
    </section>
  )
}
