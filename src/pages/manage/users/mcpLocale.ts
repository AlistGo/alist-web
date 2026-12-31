import { currentLang } from "~/app/i18n"
import { useT } from "~/hooks"
import { Resp } from "~/types"
import { handleResp } from "~/utils"

const locale = () => currentLang().replaceAll("_", "-")
export const localTime = (value: string) =>
  new Date(value).toLocaleString(locale())
// Rule dates are UTC calendar days. Avoid shifting a boundary to the
// preceding day for reviewers west of UTC.
export const localUtcDay = (value: string) =>
  new Date(value.slice(0, 10)).toLocaleDateString(locale(), {
    timeZone: "UTC",
    dateStyle: "medium",
  })
export const localBytes = (value: number) =>
  new Intl.NumberFormat(locale(), {
    style: "unit",
    unit: "byte",
    unitDisplay: "short",
  }).format(value)
export const useMCPResponse = () => {
  const t = useT()
  return <T>(
    resp: Resp<T>,
    success?: (data: T) => void,
    fail?: (message: string, code: number) => void,
  ) => {
    if (resp.code === 200) return handleResp(resp, success, fail)
    const key =
      resp.code === 409
        ? "stale"
        : resp.code === 403
          ? "forbidden"
          : resp.code === 400
            ? "invalid"
            : resp.code === 401
              ? "login"
              : resp.code === 404
                ? "missing"
                : "failure"
    handleResp(
      { ...resp, message: t("users.mcp_keys.errors." + key) },
      success,
      fail,
    )
  }
}
