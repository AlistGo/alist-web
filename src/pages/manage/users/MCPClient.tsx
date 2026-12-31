import { Button, Text, VStack } from "@hope-ui/solid"
import { For, createSignal } from "solid-js"
import { FiCopy } from "solid-icons/fi"
import { useT, useUtil } from "~/hooks"
import { clients, clientConfig, Client } from "./mcpTemplates"

export const MCPClient = (props: { endpoint: string; secret?: string }) => {
  const t = useT()
  const { copy } = useUtil()
  const [client, setClient] = createSignal<Client>("cherry")
  const withKey = () => !!props.secret && client() !== "codex"
  return (
    <VStack alignItems="stretch" w="$full" spacing="$3">
      <label class="mcp-client">
        {t("users.mcp_keys.client")}
        <select
          value={client()}
          onChange={(e) => setClient(e.currentTarget.value as Client)}
        >
          <For each={clients}>
            {(name) => (
              <option value={name}>
                {t("users.mcp_keys.clients." + name)}
              </option>
            )}
          </For>
        </select>
      </label>
      <Text size="sm">{t("users.mcp_keys.instructions." + client())}</Text>
      <pre class="mcp-preview" tabIndex={0} dir="ltr">
        {clientConfig(client(), props.endpoint)}
      </pre>
      <Text size="sm">
        {t(
          withKey()
            ? "users.mcp_keys.private_config"
            : "users.mcp_keys.placeholder",
        )}
      </Text>
      <Button
        class="mcp-action"
        variant="outline"
        onClick={() =>
          copy(
            clientConfig(
              client(),
              props.endpoint,
              withKey() ? props.secret : undefined,
            ),
          )
        }
      >
        <FiCopy aria-hidden="true" />
        {t(withKey() ? "users.mcp_keys.config" : "users.mcp_keys.template")}
      </Button>
    </VStack>
  )
}
