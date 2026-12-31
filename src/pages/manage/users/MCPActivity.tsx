import {
  Button,
  Modal,
  ModalBody,
  ModalHeader,
  ModalFooter,
  ModalOverlay,
  ModalContent,
} from "@hope-ui/solid"
import { FiActivity } from "solid-icons/fi"
import { createSignal, For, Show } from "solid-js"
import { useFetch, useT } from "~/hooks"
import { PResp } from "~/types"
import { r } from "~/utils"
import { localTime, useMCPResponse } from "./mcpLocale"

interface Entry {
  id: number
  key_id: number
  created_at: string
  action: string
  outcome: string
  path?: string
}
export const MCPActivity = (props: {
  keys: { id: number; label: string }[]
}) => {
  const t = useT(),
    respond = useMCPResponse()
  const [opened, setOpened] = createSignal(false)
  const [items, setItems] = createSignal<Entry[]>([])
  const [next, setNext] = createSignal(0)
  const [loading, list] = useFetch(
    (before: number): PResp<{ entries: Entry[]; next: number }> =>
      r.get("/me/mcp-keys/activity", { params: { before } }),
  )
  let generation = 0
  const load = async (before = 0) => {
    const id = ++generation
    const res = await list(before)
    if (id !== generation) return
    respond(res, (data) => {
      setItems((rows) => (before ? [...rows, ...data.entries] : data.entries))
      setNext(data.next)
    })
  }
  const close = () => {
    generation++
    setOpened(false)
    setItems([])
    setNext(0)
  }
  const action = (key: string) => {
    const admin = key.startsWith("admin_")
    const value = key.startsWith("fs_")
      ? key
      : t("users.mcp_keys.actions." + key.replace(/^admin_/, ""))
    return admin ? t("users.mcp_keys.admin") + " · " + value : value
  }
  return (
    <>
      <Button
        class="mcp-action"
        variant="outline"
        onClick={() => {
          setOpened(true)
          void load()
        }}
      >
        <FiActivity aria-hidden="true" />
        {t("users.mcp_keys.activity")}
      </Button>
      <Modal
        opened={opened()}
        onClose={close}
        centered
        size="2xl"
        scrollBehavior="inside"
      >
        <ModalOverlay />
        <ModalContent class="mcp-access mcp-form">
          <ModalHeader>{t("users.mcp_keys.activity")}</ModalHeader>
          <ModalBody>
            <p>{t("users.mcp_keys.retention")}</p>
            <Show when={!loading() && !items().length}>
              <p>{t("users.mcp_keys.no_activity")}</p>
            </Show>
            <For each={items()}>
              {(row) => (
                <article class="mcp-event">
                  <div class="mcp-row">
                    <strong>{action(row.action)}</strong>
                    <span
                      classList={{
                        "mcp-warning": [
                          "failed",
                          "denied",
                          "blocked",
                          "throttled",
                        ].includes(row.outcome),
                      }}
                    >
                      {t("users.mcp_keys.states." + row.outcome)}
                    </span>
                  </div>
                  <Show when={row.path}>
                    <bdi>{row.path}</bdi>
                  </Show>
                  <p>
                    {props.keys.find((k) => k.id === row.key_id)?.label} #
                    {row.key_id} · {localTime(row.created_at)}
                  </p>
                </article>
              )}
            </For>
            <Show when={next()}>
              <Button disabled={loading()} onClick={() => void load(next())}>
                {t("users.mcp_keys.more")}
              </Button>
            </Show>
          </ModalBody>
          <ModalFooter gap="$2">
            <Button
              class="mcp-action"
              loading={loading()}
              onClick={() => void load()}
            >
              {t("global.refresh")}
            </Button>
            <Button class="mcp-primary" onClick={close}>
              {t("global.close")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  )
}
