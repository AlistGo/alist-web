import { Alert, AlertIcon, Button, Heading, VStack } from "@hope-ui/solid"
import { createMemo, createSignal, For, Show } from "solid-js"
import { MaybeLoading } from "~/components"
import { useFetch, useRouter, useT } from "~/hooks"
import { handleResp, joinBase, notify, r } from "~/utils"
import {
  Addition,
  DriverConfig,
  DriverItem,
  PResp,
  Storage,
  Type,
} from "~/types"
import { createStore, produce } from "solid-js/store"
import { Item } from "./Item"
import { QuarkQrLogin } from "./QuarkQrLogin"
import { MiCloudLogin } from "./MiCloudLogin"
import { WpsQrLogin } from "./WpsQrLogin"
import { ResponsiveGrid } from "../common/ResponsiveGrid"

interface DriverInfo {
  common: DriverItem[]
  additional: DriverItem[]
  config: DriverConfig
}

function GetDefaultValue(type: Type, value?: string) {
  switch (type) {
    case Type.Bool:
      if (value) {
        return value === "true"
      }
      return false
    case Type.Number:
      if (value) {
        return parseInt(value)
      }
      return 0
    default:
      if (value) {
        return value
      }
      return ""
  }
}

type Drivers = Record<string, DriverInfo>

// show_when: "field=a|b" — the item is shown only when the referenced field
// currently equals one of the listed values. Unset fields fall back to the
// referenced item's default.
export function isItemVisible(
  item: DriverItem,
  values: Record<string, any>,
  items: DriverItem[],
): boolean {
  const cond = item.show_when?.trim()
  if (!cond) return true
  const eq = cond.indexOf("=")
  if (eq < 0) return true
  const field = cond.slice(0, eq).trim()
  const allowed = cond
    .slice(eq + 1)
    .split("|")
    .map((v) => v.trim())
  let current = values[field]
  if (current === undefined || current === null || current === "") {
    current = items.find((i) => i.name === field)?.default ?? ""
  }
  return allowed.includes(String(current))
}

const AddOrEdit = () => {
  const t = useT()
  const { params, back, to } = useRouter()
  const { id } = params
  const [driversLoading, loadDrivers] = useFetch(
    (): PResp<Drivers> => r.get("/admin/driver/list"),
    true,
  )
  const [drivers, setDrivers] = createSignal<Drivers>({})
  const initAdd = async () => {
    const resp = await loadDrivers()
    handleResp(resp, setDrivers)
  }

  const [storageLoading, loadStorage] = useFetch(
    (): PResp<Storage> => r.get(`/admin/storage/get?id=${id}`),
    true,
  )
  const [driverLoading, loadDriver] = useFetch(
    (): PResp<DriverInfo> =>
      r.get(`/admin/driver/info?driver=${storage.driver}`),
    true,
  )
  const initEdit = async () => {
    const storageResp = await loadStorage()
    handleResp(storageResp, async (storageData) => {
      setStorage(storageData)
      setAddition(JSON.parse(storageData.addition))
      const driverResp = await loadDriver()
      handleResp(driverResp, (driverData) =>
        setDrivers({ [storage.driver]: driverData }),
      )
    })
  }
  if (id) {
    initEdit()
  } else {
    initAdd()
  }
  const [storage, setStorage] = createStore<Storage>({} as Storage)
  const [addition, setAddition] = createStore<Addition>({})
  const [quarkQrSessionId, setQuarkQrSessionId] = createSignal("")
  const [loginId, setLoginId] = createSignal("")
  const [loginPending, setLoginPending] = createSignal(false)
  const updateLogin = (sessionId: string, pending: boolean) => {
    setLoginId(sessionId)
    setLoginPending(pending)
  }
  const needsLogin = () => {
    if (loginPending()) return true
    if (id || loginId()) return false
    if (storage.driver === "WPS") return !String(addition.cookie ?? "").trim()
    if (storage.driver === "MiCloud")
      return (
        !String(addition.user_id ?? "").trim() ||
        !String(addition.pass_token ?? "").trim()
      )
    return false
  }
  const [okLoading, ok] = useFetch((): PResp<{ id: number }> => {
    const additionStr = JSON.stringify(
      storage.driver === "WPS" && loginId()
        ? { ...addition, cookie: "" }
        : storage.driver === "MiCloud" && loginId()
          ? {
              root_folder_id: addition.root_folder_id,
              upload_concurrency: addition.upload_concurrency,
            }
          : addition,
    )
    setStorage("addition", additionStr)
    const payload: Storage & {
      quark_qr_session_id?: string
      cloud_login_id?: string
      wps_qr_session_id?: string
    } = {
      ...storage,
      addition: additionStr,
    }
    if (storage.driver === "Quark" && quarkQrSessionId()) {
      payload.quark_qr_session_id = quarkQrSessionId()
    }
    if (storage.driver === "MiCloud" && loginId())
      payload.cloud_login_id = loginId()
    if (storage.driver === "WPS" && loginId())
      payload.wps_qr_session_id = loginId()
    return r.post(`/admin/storage/${id ? "update" : "create"}`, payload)
  })
  const alert = createMemo(() => {
    const raw = drivers()[storage.driver]?.config.alert?.trim()
    if (!raw) return

    const [maybeStatus, ...messageParts] = raw.split("|")
    const status = ["info", "success", "warning", "danger"].includes(
      maybeStatus,
    )
      ? maybeStatus
      : "info"
    const fallbackText =
      messageParts.length > 0 ? messageParts.join("|").trim() : raw

    return {
      status,
      fallbackText,
    }
  })
  return (
    <MaybeLoading
      loading={id ? storageLoading() || driverLoading() : driversLoading()}
    >
      <Heading mb="$2">{t(`global.${id ? "edit" : "add"}`)}</Heading>
      <VStack mb="$2" spacing="$2">
        <Item
          name="driver"
          default=""
          readonly={id !== undefined}
          required
          searchable
          type={Type.Select}
          options={id ? storage.driver : Object.keys(drivers()).join(",")}
          value={storage.driver}
          full_name_path="storages.common.driver"
          options_prefix="drivers.drivers"
          driver="drivers"
          onChange={(value) => {
            for (const item of drivers()[value].common) {
              setStorage(
                item.name as keyof Storage,
                GetDefaultValue(item.type, item.default) as any,
              )
            }
            // clear addition first
            setAddition(
              produce((addition) => {
                for (const key in addition) {
                  delete addition[key]
                }
              }),
            )
            for (const item of drivers()[value].additional) {
              setAddition(
                item.name,
                GetDefaultValue(item.type, item.default) as any,
              )
            }
            setQuarkQrSessionId("")
            updateLogin("", false)
            setStorage("driver", value)
          }}
        />
        <Show when={alert()}>
          <Alert status={alert()!.status as any} w="$full">
            <AlertIcon />
            {t(
              `drivers.config.${storage.driver}.alert`,
              undefined,
              alert()!.fallbackText,
            )}
          </Alert>
        </Show>
        <Show when={storage.driver === "Quark"}>
          <QuarkQrLogin
            sessionId={quarkQrSessionId()}
            isEdit={id !== undefined}
            onAuthorized={setQuarkQrSessionId}
            onClear={() => setQuarkQrSessionId("")}
          />
        </Show>
        <Show when={storage.driver === "MiCloud"}>
          <MiCloudLogin
            storageId={Number(id || 0)}
            addition={addition}
            sessionId={loginId()}
            saving={okLoading()}
            onLogin={updateLogin}
            onChange={(key, value) => setAddition(key, value)}
          />
        </Show>
        <Show when={storage.driver === "WPS"}>
          <WpsQrLogin
            sessionId={loginId()}
            cookie={String(addition.cookie ?? "")}
            customUA={String(addition.custom_ua ?? "")}
            isEdit={id !== undefined}
            saving={okLoading()}
            onLogin={updateLogin}
            onCookie={(value) => setAddition("cookie", value)}
          />
        </Show>
      </VStack>
      <ResponsiveGrid>
        <Show when={drivers()[storage.driver]}>
          <For each={drivers()[storage.driver].common}>
            {(item) => (
              <Item
                {...item}
                driver="common"
                additionValues={addition}
                value={(storage as any)[item.name]}
                onChange={(val: any) => {
                  setStorage(item.name as keyof Storage, val)
                }}
              />
            )}
          </For>
          <For each={drivers()[storage.driver].additional}>
            {(item) => (
              <Show
                when={
                  !(
                    storage.driver === "MiCloud" &&
                    ["user_id", "pass_token"].includes(item.name)
                  ) &&
                  !(storage.driver === "WPS" && item.name === "cookie") &&
                  isItemVisible(
                    item,
                    addition,
                    drivers()[storage.driver].additional,
                  )
                }
              >
                <Item
                  {...item}
                  required={
                    storage.driver === "Quark" &&
                    item.name === "cookie" &&
                    quarkQrSessionId() !== ""
                      ? false
                      : item.required
                  }
                  driver={storage.driver}
                  additionValues={addition}
                  value={addition[item.name] as any}
                  onChange={(val: any) => {
                    if (
                      storage.driver === "Quark" &&
                      item.name === "cookie" &&
                      quarkQrSessionId()
                    ) {
                      setQuarkQrSessionId("")
                    }
                    setAddition(item.name, val)
                  }}
                />
              </Show>
            )}
          </For>
        </Show>
      </ResponsiveGrid>
      <Button
        mt="$2"
        loading={okLoading()}
        disabled={needsLogin()}
        onClick={async () => {
          if (drivers()[storage.driver].config.need_ms) {
            notify.info(t("manage.add_storage-tips"))
            window.open(joinBase("/@manage/messenger"), "_blank")
          }
          const resp = await ok()
          // TODO maybe can use handleRrespWithNotifySuccess
          handleResp(
            resp,
            () => {
              notify.success(t("global.save_success"))
              back()
            },
            (msg, code) => {
              if (
                code === 409 &&
                storage.driver === "Quark" &&
                quarkQrSessionId()
              ) {
                setQuarkQrSessionId("")
              }
              if (code === 409 && loginId()) updateLogin("", false)
              if (resp.data?.id) {
                to(`/@manage/storages/edit/${resp.data.id}`)
              }
            },
          )
        }}
      >
        {t(`global.${id ? "save" : "add"}`)}
      </Button>
    </MaybeLoading>
  )
}

export default AddOrEdit
