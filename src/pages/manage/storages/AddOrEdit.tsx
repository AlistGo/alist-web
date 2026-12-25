import { Alert, AlertIcon, Button, Heading, VStack } from "@hope-ui/solid"
import { createMemo, createSignal, For, Show } from "solid-js"
import { DriverSelect, MaybeLoading } from "~/components"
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
import { LoginMethod, StorageLogin } from "./StorageLogin"
import { ResponsiveGrid } from "../common/ResponsiveGrid"

interface DriverInfo {
  common: DriverItem[]
  additional: DriverItem[]
  config: DriverConfig
  login?: LoginMethod[]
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
  const { params, back, to, searchParams } = useRouter()
  const { id } = params
  // /@manage/storages/add?clone=<id> opens the create form prefilled from an
  // existing storage, leaving the source storage untouched.
  const cloneId = () => {
    const raw = searchParams.clone
    return String((Array.isArray(raw) ? raw[0] : raw) ?? "")
  }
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
  const [cloneLoading, loadClone] = useFetch(
    (): PResp<Storage> => r.get(`/admin/storage/get?id=${cloneId()}`),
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
  const initClone = async () => {
    const cloneResp = await loadClone()
    handleResp(cloneResp, async (storageData) => {
      const payload: Record<string, any> = { ...storageData }
      delete payload.id
      payload.mount_path = `${storageData.mount_path}-copy`
      payload.order = (storageData.order ?? 0) + 1
      setStorage(payload as Storage)
      setAddition(JSON.parse(storageData.addition))
      const driversResp = await loadDrivers()
      handleResp(driversResp, setDrivers)
    })
  }
  if (id) {
    initEdit()
  } else if (cloneId()) {
    initClone()
  } else {
    initAdd()
  }
  const [storage, setStorage] = createStore<Storage>({} as Storage)
  const [addition, setAddition] = createStore<Addition>({})
  const [loginId, setLoginId] = createSignal("")
  const [loginPending, setLoginPending] = createSignal(false)
  const updateLogin = (sessionId: string, pending: boolean) => {
    setLoginId(sessionId)
    setLoginPending(pending)
  }
  const loginMethods = () => drivers()[storage.driver]?.login ?? []
  const [okLoading, ok] = useFetch((): PResp<{ id: number }> => {
    const additionStr = JSON.stringify(addition)
    setStorage("addition", additionStr)
    const payload: Storage & { login_id?: string } = {
      ...storage,
      addition: additionStr,
    }
    if (loginId()) payload.login_id = loginId()
    return r.post(`/admin/storage/${id ? "update" : "create"}`, payload)
  })
  const save = async () => {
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
        if (code === 409 && loginId()) updateLogin("", false)
        if (resp.data?.id) {
          to(`/@manage/storages/edit/${resp.data.id}`)
        }
      },
    )
  }
  // Save as soon as the sign-in finishes, unless a new storage still needs
  // its mount path.
  const onSignedIn = () => {
    if (!okLoading() && (id || String(storage.mount_path ?? "").trim()))
      void save()
  }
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
      loading={
        id
          ? storageLoading() || driverLoading()
          : cloneId()
            ? cloneLoading() || driversLoading()
            : driversLoading()
      }
    >
      <Heading mb="$2">{t(`global.${id ? "edit" : "add"}`)}</Heading>
      <VStack mb="$2" spacing="$2">
        <DriverSelect
          options={id ? [storage.driver] : Object.keys(drivers())}
          value={storage.driver}
          readonly={id !== undefined}
          required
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
        {/* keyed by driver: switching drivers ends the running sign-in */}
        <Show when={loginMethods().length > 0 ? storage.driver : undefined}>
          {(driver) => (
            <StorageLogin
              driver={driver}
              storageId={Number(id || 0)}
              methods={loginMethods()}
              addition={addition}
              saving={okLoading()}
              sessionId={loginId()}
              onLogin={updateLogin}
              onDone={onSignedIn}
            />
          )}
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
                when={isItemVisible(
                  item,
                  addition,
                  drivers()[storage.driver].additional,
                )}
              >
                <Item
                  {...item}
                  driver={storage.driver}
                  additionValues={addition}
                  value={addition[item.name] as any}
                  onChange={(val: any) => setAddition(item.name, val)}
                />
              </Show>
            )}
          </For>
        </Show>
      </ResponsiveGrid>
      <Button
        mt="$2"
        loading={okLoading()}
        disabled={loginPending()}
        onClick={save}
      >
        {t(`global.${id ? "save" : "add"}`)}
      </Button>
    </MaybeLoading>
  )
}

export default AddOrEdit
