const { chromium } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path")
// Run against a local production build. All requests are intercepted.
const root = path.resolve(process.argv[2] || "dist"),
  dir = path.resolve(process.argv[3] || "test-results")
if (!fs.existsSync(path.join(root, "index.html")))
  throw new Error("Missing build")
fs.mkdirSync(dir, { recursive: true })
const ops = [
  "browse",
  "read_text",
  "read_document",
  "read_large_text",
  "analyze",
  "hash_local",
  "request_write",
  "request_organize",
  "request_mkdir",
]
const keys = [
  {
    id: 9,
    label: "Cherry Studio",
    policy_version: 1,
    revision: 1,
    operations: ops,
    roots: ["/NAS/资料", "/Baidu/项目记录"],
    created_at: new Date().toISOString(),
    expires_at: null,
    last_used_at: null,
    last_call_at: null,
  },
]
const tasks = [
  {
    key_id: 9,
    task_id: "mock",
    operation: "mkdir",
    state: "pending",
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 600000).toISOString(),
    total_bytes: 0,
    items: ["2026", "2026/01", "2026/02"].map((x, i) => ({
      state: "ready",
      target: "/NAS/资料/归档/" + x,
      target_driver: "Local",
      parent_planned: !!i,
      size: 0,
    })),
  },
]
const more = { ...keys[0], id: 15, label: "Archive Agent" }
const overview = [
  "pending",
  "running",
  "failed",
  "succeeded",
  "unconfirmed",
  "rejected",
  "queued",
  "partial",
  "interrupted",
  "expired",
  "unreadable",
].map((state, i) => ({
  key_id: i % 2 ? 15 : 9,
  task_id: i ? "test" + i : "mock",
  operation: ["mkdir", "organize", "copy", "text", "rename", "move"][i % 6],
  state,
  created_at: tasks[0].created_at,
  expires_at: tasks[0].expires_at,
  total: 3,
  succeeded: i === 3 ? 3 : i === 1 ? 1 : 0,
}))
const labels = ["Alice", "Lin", "Ada", "Sophie", "Leo"],
  toolNames = [
    "fs_list",
    "fs_read_text",
    "fs_get",
    "fs_find_duplicates",
    "fs_plan_mkdir",
  ]
let empty = false,
  requests = []
let mode = "all",
  role = 2,
  posts = [],
  reads = 0
const admin = Array.from({ length: 23 }, (_, i) => ({
  ...keys[0],
  id: 40 - i,
  user_id: i % 2 ? 4 : 5,
  username: i % 2 ? "anna" : "lin",
  label: ["Cherry Studio", "Claude Desktop", "Codex", "Archive"][i % 4],
  policy_version: i % 3 ? 1 : 0,
  state: ["active", "paused", "expired", "disabled"][i % 4],
  last_call_at: i % 2 ? null : tasks[0].created_at,
  expires_at: i % 4 === 2 ? "2024-03-14T08:01:23.000Z" : null,
}))

admin[0].alerts = { failures: 4, throttles: 7 }
admin[1].alerts = { expiring: true, idle: true }
admin[1].state = "active"
admin[1].expires_at = new Date(Date.now() + 86400000).toISOString()
admin[4].alerts = { throttles: 6 }
let rules,
  conflict = false
function reset() {
  rules = {
    revision: 0,
    disabled: [],
    hours: 24,
    failures: 3,
    throttles: 5,
    idle_days: 30,
    expiry_days: 7,
  }
  for (const k of admin) if (k.alerts) k.review = { version: "r0", handled: [] }
  posts = []
}
async function route(r) {
  const u = new URL(r.request().url()),
    url = u.pathname
  if (u.origin !== "https://alist.test") return r.abort()
  if (url === "/mcp")
    return r.fulfill({ status: 401, headers: { "WWW-Authenticate": "Bearer" } })
  if (url.endsWith("/notifications"))
    return r.fulfill({
      json: {
        code: 200,
        data: {
          tasks: [overview[0], overview[3]],
          alerts: [
            {
              id: 9,
              label: "Cherry Studio",
              username: "Lin",
              alerts: { failures: 3, expiring: true },
              handled: ["failures"],
              version: "a1",
            },
          ],
        },
      },
    })
  if (url.endsWith("/consent")) {
    posts.push(r.request().postDataJSON())
    return r.fulfill({
      json: {
        code: 200,
        data: {
          client: "Example Desktop",
          redirect: "https://alist.test/callback",
        },
      },
    })
  }
  if (url.endsWith("/rotate")) {
    posts.push(r.request().postDataJSON())
    return r.fulfill({ json: { code: 200, data: { key: "placeholder" } } })
  }
  if (url.startsWith("/api/")) {
    let data = []
    if (url === "/api/admin/mcp-audit") {
      const get = (k) => u.searchParams.get(k)
      requests.push(Object.fromEntries(u.searchParams))
      if (get("username") === "lin" && get("key_id") === "40") {
        const events = Array.from({ length: 23 }, (_, i) => ({
          username: "lin",
          user_id: 5,
          id: 70 - i,
          tool: "fs_list",
          key_id: mode === "mixed" ? 41 : 40,
          source: "key",
          created_at: new Date().toISOString(),
          duration_ms: 23,
          outcome: i % 2 ? "denied" : "succeeded",
        })).filter(
          (e) =>
            (!get("outcome") || e.outcome === get("outcome")) &&
            (!Number(get("before")) || e.id < Number(get("before"))),
        )
        return r.fulfill({
          json: {
            code: 200,
            data: {
              entries: events.slice(0, 20),
              next: events.length > 20 ? events[19].id : 0,
            },
          },
        })
      }
      const entries = Array.from({ length: 97 }, (_, i) => ({
        id: 124 - i,
        user_id: (i % 5) + 1,
        username: labels[i % 5],
        source: ["key", "http", "stdio"][i % 3],
        key_id: i % 3 === 0 ? 12 : undefined,
        tool: toolNames[i % 5],
        outcome: ["throttled", "failed", "denied", "succeeded"][i % 4],
        limit_kind: i % 4 === 0 ? (i % 8 ? "day" : "minute") : undefined,
        created_at: new Date(Date.now() - i * 60000).toISOString(),
        duration_ms: i * 9 + 14,
      })).filter(
        (r) =>
          ["username", "outcome", "tool", "source", "key_id"].every(
            (k) => !get(k) || String(r[k]) === get(k),
          ) &&
          (!Number(get("before")) || r.id < Number(get("before"))),
      )
      data = {
        entries: entries.slice(0, 20),
        next: entries.length > 20 ? entries[19].id : 0,
      }
    }
    if (url === "/api/admin/mcp-keys") {
      reads++
      const username = u.searchParams.get("username"),
        state = u.searchParams.get("state"),
        before = Number(u.searchParams.get("before"))
      const al = u.searchParams.get("alert")
      requests.push(Object.fromEntries(u.searchParams))
      const a = admin.filter(
        (k) =>
          (!al ||
            (k.alerts &&
              (al === "any" ||
                k.alerts[al] ||
                (al === "pending" &&
                  Object.keys(k.alerts).some(
                    (x) => !k.review.handled.includes(x),
                  )) ||
                (al === "handled" && k.review.handled.length)))) &&
          (!before || k.id < before) &&
          (!username || username === k.username) &&
          (!state || k.state === state),
      )
      data = {
        alert_rules: mode === "all" ? rules : undefined,
        entries: a.slice(0, 20),
        next: a.length > 20 ? a[19].id : 0,
      }
    }
    if (r.request().method() !== "GET") {
      posts.push([url, r.request().postDataJSON()])
      if (
        url.endsWith("/revoke") &&
        r.request().postDataJSON().keys.length === 1
      )
        return r.fulfill({ json: { code: 409, message: "stale" } })
      return r.fulfill({ json: { code: 200, message: "ok", data: null } })
    }
    if (url === "/api/public/settings") data = { site_title: "AList" }
    if (url === "/api/me" && mode === "signedout")
      return r.fulfill({ json: { code: 401, message: "login" } })
    if (url === "/api/me")
      data = {
        username: "Tester",
        id: 42,
        role: [role],
        permission: 32768,
        base_path: "/",
        role_info: [],
        permissions: [{ path: "/", permission: 32768 }],
        sso_id: "",
      }
    if (url.endsWith("/capabilities"))
      data = {
        enabled: true,
        endpoint: "https://alist.test/mcp",
        document_formats: ["DOCX", "XLSX"],
        quota: {
          per_minute: 30,
          per_day: 1000,
          usage: { minute_calls: 30, day_calls: 150 },
          blocked: { retry_at: "2026-12-26T08:52:00Z" },
        },
        site_key_alerts:
          mode === "all"
            ? rules
            : mode === "readonly"
              ? {
                  hours: 24,
                  failures: 3,
                  throttles: 5,
                  idle_days: 30,
                  expiry_days: 7,
                }
              : null,
        site_audit_filters: mode === "all",
        site_stats: mode !== "legacy",
        access_management: true,
        site_keys: true,
        task_center: true,
        key_management: true,
        connection_center: true,
        policy_versions: [0, 1],
        operations: ops,
        can_create: true,
        search_state: "available",
      }
    if (url.endsWith("/directories"))
      data = [
        { path: "/NAS", selectable: true },
        { path: "/Baidu", selectable: true },
      ]
    if (url.endsWith("/tasks")) data = mode === "none" ? [] : overview
    if (url.endsWith("/plans")) {
      const id = u.searchParams.get("task_id")
      if (id) console.log("load task", url, id)
      data =
        id && id !== "mock"
          ? [{ ...tasks[0], ...overview.find((x) => x.task_id === id) }]
          : tasks
    }
    if (url.endsWith("/me/mcp-keys")) data = [...keys, more]
    if (url.endsWith("/sshkey/list")) data = { content: [], total: 0 }
    return r.fulfill({ json: { code: 200, message: "ok", data } })
  }
  const f = path.join(root, url.startsWith("/@manage") ? "index.html" : url)
  if (
    f.startsWith(root + path.sep) &&
    fs.existsSync(f) &&
    fs.statSync(f).isFile()
  )
    return r.fulfill({ path: f })
  return r.abort()
}
;(async () => {
  const b = await chromium.launch({
    channel: process.env.MCP_TEST_BROWSER || "msedge",
    headless: true,
  })
  const assert = require("node:assert/strict")
  try {
    for (const [width, height, locale, dark] of [
      [390, 844, "zh-CN", false],
      [320, 640, "en", true],
      [768, 900, "en", false],
      [321, 570, "zh-CN", false],
      [640, 320, "zh-CN", true],
      [1366, 900, "zh-CN", false],
    ]) {
      reset()
      const p = await b.newPage({
        viewport: { width, height },
        locale,
        colorScheme: dark ? "dark" : "light",
        serviceWorkers: "block",
      })
      p.setDefaultTimeout(5000)
      p.on("pageerror", (e) => console.log("page error", e.stack))
      await p.route("**/*", route)
      const sleep = async () => p.waitForTimeout(360)
      const shot = async (name) => {
        await sleep()
        console.log(
          width,
          name,
          await p.evaluate(() => {
            const el =
              document.querySelector(".mcp-form") ||
              document.querySelector(".mcp-admin") ||
              document.querySelector(".mcp-access")
            return [
              el.scrollWidth - el.clientWidth,
              document.documentElement.scrollWidth - innerWidth,
              document.activeElement?.textContent?.slice(0, 12),
              el.querySelector(".hope-modal__body")?.clientHeight,
            ]
          }),
        )
        await p.screenshot({
          path: path.join(dir, "center325-" + width + "-" + name + ".png"),
        })
      }
      const open = () => p.goto("https://alist.test/@manage/mcp")
      const site = p.locator(".mcp-switcher button").nth(1),
        stats = p.locator(".mcp-switcher button").last()
      const key = p.locator(".mcp-key-audit:not(.mcp-review-open)").first(),
        rows = p.locator(".mcp-audit-row"),
        modal = p.locator(".mcp-audit")
      const close = async () => {
        await p.keyboard.press("Escape")
        await modal.waitFor({ state: "hidden" })
      }
      const check = async () =>
        assert.equal(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth + 1 &&
              [
                ...document.querySelectorAll(
                  ".mcp-site-filters,.mcp-site-row,.hope-modal__body,.mcp-audit-row",
                ),
              ].every((e) => e.scrollWidth <= e.clientWidth + 1),
          ),
          true,
        )
      const button = (name) => p.getByRole("button", { name }).first()
      const center = p.locator(".mcp-center")
      const done = async () => {
        await p.keyboard.press("Escape")
        await center.waitFor({ state: "hidden" })
        await sleep()
      }
      if (width === 1366) {
        mode = "signedout"
        await p.goto(
          "https://alist.test/@manage/mcp?mcp_consent=abc123&other=ignore",
        )
        await p.waitForURL("**/@login?**")
        assert.equal(
          new URL(p.url()).searchParams.get("redirect"),
          "/@manage/mcp?mcp_consent=abc123",
        )
        mode = "all"
      }
      await open()
      const notices = button(/通知|Notifications/)
      await notices.click()
      await center.locator("article").first().waitFor()
      await shot("notices")
      await check()
      await button(/连接诊断|Connection check/).click()
      await center.getByRole("status").waitFor()
      await shot("health")
      await check()
      await done()
      assert.equal(
        await notices.evaluate((el) => el === document.activeElement),
        true,
      )
      await button(/轮换密钥|Rotate key/).click()
      await center.locator("input").check()
      await shot("rotate")
      await check()
      await center.locator(".mcp-primary").click()
      await center.locator("input[readonly]").waitFor()
      assert.equal(posts.at(-1).grace, true)
      await done()
      await p.goto("https://alist.test/@manage/mcp?mcp_consent=mock")
      await center.locator("select").selectOption("9")
      await shot("consent")
      await check()
      assert.equal(await center.locator(".mcp-primary").isDisabled(), false)
      await center.locator(".mcp-primary").click()
      await sleep()
      assert.equal(posts.at(-1).decision, "allow")
      await done()
      if (width === 1366) {
        await site.click()
        await key.click()
        await modal.waitFor()
        const download = p.waitForEvent("download")
        await button(/导出本页|Export page/).click()
        const file = await download
        assert.equal(await file.failure(), null)
        assert.match(file.suggestedFilename(), /audit-.*json/)
      }
      console.log("passed", width)
      await p.close()
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
