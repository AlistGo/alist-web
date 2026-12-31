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
import { PEmptyResp } from "~/types"
import { notify, r } from "~/utils"
import { useMCPResponse } from "./mcpLocale"
import type { KeyAlertRules, KeyRow } from "./MCPAdminKeys"

export const alertKinds = ["failures", "throttles", "idle", "expiring"] as const
export type AlertKind = (typeof alertKinds)[number]
const fields = [
  "hours",
  "failures",
  "throttles",
  "idle_days",
  "expiry_days",
] as const
type Field = (typeof fields)[number]
const limits: Record<Field, number> = {
  hours: 168,
  failures: 500,
  throttles: 500,
  idle_days: 365,
  expiry_days: 365,
}
const fieldFor: Record<AlertKind, Field> = {
  failures: "failures",
  throttles: "throttles",
  idle: "idle_days",
  expiring: "expiry_days",
}
const toggle = (list: AlertKind[], kind: AlertKind) =>
  list.includes(kind) ? list.filter((k) => k !== kind) : [...list, kind]

export const MCPAlertDialog = (props: {
  rules: KeyAlertRules
  target?: KeyRow
  notice: (key: KeyRow, kind: AlertKind) => string
  close: (refresh: boolean) => void
}) => {
  const t = useT()
  const text = (id: string, params?: Record<string, string>) =>
    t("users.mcp_keys.site." + id, params)
  const handle = useMCPResponse()
  const rules = props.rules,
    key = props.target
  const [disabled, setDisabled] = createSignal<AlertKind[]>(
    rules.disabled ?? [],
  )
  const [handled, setHandled] = createSignal<AlertKind[]>(
    key?.review?.handled ?? [],
  )
  const [values, setValues] = createSignal(
    Object.fromEntries(fields.map((f) => [f, String(rules[f])])) as Record<
      Field,
      string
    >,
  )
  const inputs: Partial<Record<Field, HTMLInputElement>> = {}
  const invalid = (f: Field) =>
    !/^[1-9]\d*$/.test(values()[f]) || Number(values()[f]) > limits[f]
  const dirty = () =>
    key
      ? alertKinds.some(
          (k) => handled().includes(k) !== key.review!.handled.includes(k),
        )
      : fields.some((f) => String(rules[f]) !== values()[f]) ||
        alertKinds.some(
          (k) => disabled().includes(k) !== !!rules.disabled?.includes(k),
        )
  let disposed = false
  onCleanup(() => {
    disposed = true
  })
  const [saving, request] = useFetch(
    (body: object): PEmptyResp =>
      r.put("/admin/mcp-keys/" + (key ? "alert-review" : "alert-rules"), body),
  )
  const save = async () => {
    if (saving() || !dirty()) return
    const bad = fields.find(invalid)
    if (!key && bad) {
      inputs[bad]?.focus()
      return
    }
    const result = await request(
      key
        ? {
            key_id: key.id,
            user_id: key.user_id,
            version: key.review!.version,
            handled: handled(),
          }
        : {
            revision: rules.revision,
            disabled: disabled(),
            ...Object.fromEntries(fields.map((f) => [f, Number(values()[f])])),
          },
    )
    if (disposed) return
    handle(
      result,
      () => {
        notify.success(text(key ? "review_saved" : "rules_saved"))
        props.close(true)
      },
      (_, code) => {
        if (code === 409) props.close(true)
      },
    )
  }
  const numberField = (field: Field, off: () => boolean) => (
    <div class="mcp-rule-number">
      <label for={"mcp-rule-" + field}>{text("field_" + field)}</label>
      <input
        id={"mcp-rule-" + field}
        ref={(el) => {
          inputs[field] = el
        }}
        type="text"
        inputmode="numeric"
        autocomplete="off"
        value={values()[field]}
        disabled={saving() || off()}
        aria-invalid={invalid(field)}
        aria-describedby={invalid(field) ? "mcp-invalid-" + field : undefined}
        onInput={(e) =>
          setValues({ ...values(), [field]: e.currentTarget.value })
        }
      />
      <Show when={invalid(field)}>
        <span role="alert" id={"mcp-invalid-" + field}>
          {text("number_range", { max: String(limits[field]) })}
        </span>
      </Show>
    </div>
  )
  const cancel = () => {
    if (!saving()) props.close(false)
  }
  return (
    <Modal
      opened
      centered
      scrollBehavior="inside"
      initialFocus=".mcp-rules-close"
      onClose={cancel}
      closeOnOverlayClick={false}
      motionPreset="none"
      size="2xl"
    >
      <ModalOverlay />
      <ModalContent class="mcp-access mcp-form mcp-rule-editor">
        <ModalHeader>
          {key ? text("review_title", { id: String(key.id) }) : text("rules")}
        </ModalHeader>
        <ModalBody>
          <Show
            when={key}
            fallback={
              <>
                <p>{text("rule_scope")}</p>
                <form
                  id="mcp-alert-settings"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void save()
                  }}
                >
                  <div class="mcp-rule-line">
                    <strong>{text("window")}</strong>
                    {numberField("hours", () => false)}
                  </div>
                  <For each={alertKinds}>
                    {(kind) => {
                      const off = () => disabled().includes(kind)
                      const field = fieldFor[kind]
                      return (
                        <div class="mcp-rule-line">
                          <label class="mcp-rule-check">
                            <input
                              type="checkbox"
                              checked={!off()}
                              disabled={saving()}
                              onChange={() => {
                                if (invalid(field))
                                  setValues({
                                    ...values(),
                                    [field]: String(rules[field]),
                                  })
                                setDisabled(toggle(disabled(), kind))
                              }}
                            />
                            {text("alert_" + kind)}
                          </label>
                          {numberField(field, off)}
                        </div>
                      )
                    }}
                  </For>
                </form>
                <p>{text("rule_retention")}</p>
                <p class="mcp-rule-note">{text("edit_impact")}</p>
              </>
            }
          >
            {(target) => (
              <>
                <strong>
                  <bdi>{target.label || t("users.mcp_keys.unnamed")}</bdi> ·{" "}
                  <bdi>{target.username}</bdi>
                </strong>
                <p>{text("review_help")}</p>
                <For each={alertKinds.filter((k) => !!target.alerts?.[k])}>
                  {(kind) => (
                    <label class="mcp-rule-check mcp-review-check">
                      <input
                        type="checkbox"
                        checked={handled().includes(kind)}
                        disabled={saving()}
                        onChange={() => setHandled(toggle(handled(), kind))}
                      />
                      <span>{props.notice(target, kind)}</span>
                      <span>
                        {text(handled().includes(kind) ? "handled" : "pending")}
                      </span>
                    </label>
                  )}
                </For>
                <p class="mcp-rule-note">{text("review_impact")}</p>
              </>
            )}
          </Show>
        </ModalBody>
        <ModalFooter>
          <Button
            class="mcp-action mcp-rules-close"
            disabled={saving()}
            onClick={cancel}
          >
            {t("global.cancel")}
          </Button>
          <Button
            class="mcp-primary"
            disabled={!dirty() || saving()}
            loading={saving()}
            type={key ? "button" : "submit"}
            form={key ? undefined : "mcp-alert-settings"}
            onClick={key ? () => void save() : undefined}
          >
            {t("global.save")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
