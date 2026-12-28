import { Navigate } from "@solidjs/router"
import { createSignal, Show, Switch, Match } from "solid-js"
import { useManageTitle, useT } from "~/hooks"
import { me } from "~/store"
import { UserMethods } from "~/types"
import { joinBase } from "~/utils"
import { loginRedirect } from "~/utils/loginRedirect"
import { MCPKeys } from "./users/MCPKeys"
import { MCPAdminKeys, type KeyAlertRules } from "./users/MCPAdminKeys"
import { MCPAccess } from "./users/MCPAccess"
import { MCPStats } from "./users/MCPStats"

const MCP = () => {
  useManageTitle("manage.sidemenu.mcp")
  const t = useT()
  const [access, setAccess] = createSignal<{
    enabled: boolean
    policies: boolean
    stats: boolean
    auditFilters: boolean
    alerts?: KeyAlertRules | null
  }>()
  const [view, setView] = createSignal<"mine" | "site" | "access" | "stats">(
    "mine",
  )
  const admin = () => UserMethods.is_admin(me()) && !!access()
  return (
    <Show
      when={!UserMethods.is_guest(me())}
      fallback={
        <Navigate
          href={
            new URLSearchParams(location.search).has("mcp_consent")
              ? loginRedirect()
              : joinBase("/@manage")
          }
        />
      }
    >
      <Show when={admin()}>
        <nav
          class="mcp-access mcp-switcher"
          classList={{
            "mcp-four-tabs": !!access()?.stats && !!access()?.policies,
          }}
          aria-label={t("users.mcp_keys.heading")}
        >
          <button
            type="button"
            aria-pressed={view() === "mine"}
            onClick={() => setView("mine")}
          >
            {t("users.mcp_keys.site.mine")}
          </button>
          <button
            type="button"
            aria-pressed={view() === "site"}
            onClick={() => setView("site")}
          >
            {t("users.mcp_keys.site.title")}
          </button>
          <Show when={access()?.policies}>
            <button
              type="button"
              aria-pressed={view() === "access"}
              onClick={() => setView("access")}
            >
              {t("users.mcp_keys.access.title")}
            </button>
          </Show>
          <Show when={access()?.stats}>
            <button
              type="button"
              aria-pressed={view() === "stats"}
              onClick={() => setView("stats")}
            >
              {t("users.mcp_keys.stats.title")}
            </button>
          </Show>
        </nav>
      </Show>
      <Switch fallback={<MCPKeys onSiteAccess={setAccess} />}>
        <Match when={admin() && view() === "site"}>
          <MCPAdminKeys
            enabled={!!access()?.enabled}
            auditFilters={!!access()?.auditFilters}
            alerts={access()?.alerts}
          />
        </Match>
        <Match when={admin() && access()?.policies && view() === "access"}>
          <MCPAccess />
        </Match>
        <Match when={admin() && access()?.stats && view() === "stats"}>
          <MCPStats auditFilters={!!access()?.auditFilters} />
        </Match>
      </Switch>
    </Show>
  )
}

export default MCP
