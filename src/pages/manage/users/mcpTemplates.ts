export const clients = [
  "cherry",
  "cursor",
  "vscode",
  "codex",
  "claude",
  "generic",
] as const
export type Client = (typeof clients)[number]

// The preview always uses a placeholder. Never persist a client's bearer token.
export function clientConfig(client: Client, url: string, key = "<MCP_KEY>") {
  const headers = { Authorization: "Bearer " + key }
  const http = { type: "http", url, headers }
  const json = (value: unknown) => JSON.stringify(value, null, 2)
  const server = (alist: unknown) => json({ mcpServers: { alist } })
  switch (client) {
    case "cherry":
      return server({
        name: "AList",
        type: "streamableHttp",
        baseUrl: url,
        headers,
      })
    case "cursor":
      return server({ url, headers })
    case "vscode":
      return json({ servers: { alist: http } })
    case "codex":
      return (
        "[mcp_servers.alist]\nurl = " +
        json(url) +
        '\nbearer_token_env_var = "ALIST_MCP_KEY"'
      )
    case "claude":
      // Run an explicitly installed bridge. No shell or automatic npm install.
      return server({
        command: "mcp-remote",
        args: [
          url,
          "--transport",
          "http-only",
          "--header",
          "Authorization:${ALIST_AUTH}",
        ],
        env: { ALIST_AUTH: headers.Authorization },
      })
    case "generic":
      return server(http)
  }
}
