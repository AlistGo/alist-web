// Preserve only the short-lived consent handle. Never forward arbitrary query parameters.
export const loginRedirect = () => {
  const id = new URLSearchParams(location.search).get("mcp_consent")
  const target =
    location.pathname === "/@manage/mcp" &&
    id &&
    /^[a-zA-Z0-9]{1,128}$/.test(id)
      ? "/@manage/mcp?mcp_consent=" + id
      : location.pathname
  return "/@login?redirect=" + encodeURIComponent(target)
}
