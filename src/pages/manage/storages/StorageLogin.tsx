import {
  Alert,
  AlertIcon,
  Anchor,
  Button,
  FormControl,
  FormLabel,
  HStack,
  Image,
  Input,
  Text,
  Textarea,
  useColorModeValue,
  VStack,
} from "@hope-ui/solid"
import {
  batch,
  createEffect,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useT, useUtil } from "~/hooks"
import { PResp } from "~/types"
import { handleRespWithoutNotify, r } from "~/utils"
import { CaptchaSandbox, LoginCaptcha } from "./CaptchaSandbox"

// Interactive sign-in for drivers that list login methods in their driver
// info. Credentials stay on the server: the page only keeps the session ID
// and saves the storage with it (login_id).

export interface LoginMethod {
  name: string
  fields?: string[]
}

interface LoginInput {
  name: string
  length?: number
  secret?: boolean
}

interface LoginStep {
  state: "pending" | "input" | "done"
  prompt?: string
  message?: string
  params?: Record<string, string>
  qr_image?: string
  url?: string
  // text to copy elsewhere, such as a command to run on the page at url
  copy?: string
  inputs?: LoginInput[]
  actions?: string[]
  expires_in?: number
  captcha?: LoginCaptcha
}

interface StepResult {
  session_id: string
  step: LoginStep
  error?: string
}

interface Props {
  driver: string
  storageId: number
  methods: LoginMethod[]
  addition: Record<string, unknown>
  saving: boolean
  // the session the page will save with; cleared when the server rejects it
  sessionId: string
  // pending: a sign-in is running and the storage should not be saved yet
  onLogin: (sessionId: string, pending: boolean) => void
  onDone: () => void
}

const endpoint = "/admin/storage/login"
const pollInterval = 2000

export const StorageLogin = (props: Props) => {
  const t = useT()
  const { copy } = useUtil()
  const bg = useColorModeValue("$neutral2", "$neutral3")
  const [busy, setBusy] = createSignal(false)
  const [step, setStep] = createSignal<LoginStep>()
  const [error, setError] = createSignal("")
  const [seconds, setSeconds] = createSignal(0)
  const [values, setValues] = createStore<Record<string, string>>({})
  let session = ""
  let generation = 0
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let expiryTimer: ReturnType<typeof setInterval> | undefined

  const target = () => ({
    driver: props.driver,
    storage_id: props.storageId,
  })

  const stop = (keepSession = false) => {
    generation++
    clearTimeout(pollTimer)
    clearInterval(expiryTimer)
    if (session && !keepSession && !props.saving) {
      void r.post(endpoint + "/cancel", { ...target(), session_id: session })
    }
    session = ""
  }
  onCleanup(() => stop())

  // The server may reject a session that expired between sign-in and save.
  // Only a session ID the page had and then dropped counts; a step that is
  // done before the page has the ID is not expired.
  createEffect(
    on(
      () => props.sessionId,
      (id, prev) => {
        if (prev && !id && step()?.state === "done")
          reset(t("storages.login.expired"))
      },
      { defer: true },
    ),
  )

  const reset = (message = "") => {
    stop()
    batch(() => {
      setStep(undefined)
      setBusy(false)
      setError(message)
      props.onLogin("", false)
    })
  }

  const countDown = (ttl?: number) => {
    clearInterval(expiryTimer)
    if (!ttl) return
    const expires = Date.now() + ttl * 1000
    setSeconds(ttl)
    expiryTimer = setInterval(() => {
      const left = Math.ceil((expires - Date.now()) / 1000)
      setSeconds(Math.max(left, 0))
      if (left <= 0 && !props.saving) reset(t("storages.login.expired"))
    }, 1000)
  }

  const show = (current: number, data: StepResult) => {
    if (current !== generation) return
    const next = data.step
    // the page gets the session before the step shows as done
    props.onLogin(session, next.state !== "done")
    batch(() => {
      setError(data.error ?? "")
      setStep(next)
      setBusy(false)
      for (const input of next.inputs ?? []) {
        if (!(input.name in values)) setValues(input.name, "")
      }
    })
    countDown(next.expires_in)
    if (next.state === "done") {
      props.onDone()
      return
    }
    if (next.state === "pending") {
      pollTimer = setTimeout(() => send(current), pollInterval)
    }
  }

  const fail = (current: number, resp: { code: number; message: string }) => {
    if (current !== generation) return
    if (resp.code === 401) {
      reset()
      handleRespWithoutNotify(resp as any)
      return
    }
    // The server ended the session; start again from the first step.
    session = ""
    reset(resp.message || t("storages.login.failed"))
  }

  const send = async (current: number, input?: Record<string, string>) => {
    clearTimeout(pollTimer)
    if (input) setBusy(true)
    const resp = await (r.post(endpoint + "/step", {
      ...target(),
      session_id: session,
      input,
    }) as PResp<StepResult>)
    if (current !== generation) return
    if (resp.code !== 200 || !resp.data?.step) return fail(current, resp)
    show(current, resp.data)
  }

  const missingFields = (method: LoginMethod) =>
    // An edited storage keeps its saved values for blank fields.
    props.storageId
      ? []
      : (method.fields ?? []).filter(
          (f) => !String(props.addition[f] ?? "").trim(),
        )

  const start = async (method: LoginMethod) => {
    const missing = missingFields(method)
    if (missing.length) {
      setError(
        t("storages.login.fill_fields", {
          fields: missing
            .map((f) => t(`drivers.${props.driver}.${f}`))
            .join(", "),
        }),
      )
      return
    }
    stop()
    const current = generation
    batch(() => {
      setBusy(true)
      setError("")
      setStep(undefined)
      setValues({})
      props.onLogin("", true)
    })
    const resp = await (r.post(endpoint + "/start", {
      ...target(),
      method: method.name,
      addition: JSON.stringify(props.addition),
    }) as PResp<StepResult>)
    if (current !== generation) {
      if (resp.code === 200 && resp.data?.session_id)
        void r.post(endpoint + "/cancel", {
          ...target(),
          session_id: resp.data.session_id,
        })
      return
    }
    if (resp.code !== 200 || !resp.data?.step) return fail(current, resp)
    session = resp.data.session_id
    show(current, resp.data)
  }

  const submit = (input: Record<string, string>) => send(generation, input)
  const submitInputs = () => {
    const input: Record<string, string> = {}
    for (const i of step()?.inputs ?? []) input[i.name] = values[i.name] ?? ""
    void submit(input)
  }

  const prompt = () => {
    const s = step()
    if (!s?.prompt) return s?.message ?? ""
    return t(`storages.login.prompts.${s.prompt}`, s.params, s.message)
  }

  const methodLabel = (m: LoginMethod) =>
    props.methods.length === 1
      ? t("storages.login.start")
      : t(`storages.login.methods.${m.name}`)

  return (
    <VStack
      w="$full"
      alignItems="start"
      spacing="$2"
      p="$3"
      rounded="$lg"
      bg={bg()}
    >
      <Text fontWeight="$semibold">{t("storages.login.title")}</Text>
      <Show
        when={step()}
        fallback={
          <>
            <Text size="sm">
              {t(
                props.storageId
                  ? "storages.login.intro_edit"
                  : "storages.login.intro",
              )}
            </Text>
            <HStack spacing="$2" flexWrap="wrap">
              <For each={props.methods}>
                {(m) => (
                  <Button size="sm" loading={busy()} onClick={() => start(m)}>
                    {methodLabel(m)}
                  </Button>
                )}
              </For>
            </HStack>
          </>
        }
      >
        <>
          <Show
            when={step()!.state === "done"}
            fallback={<Text size="sm">{prompt()}</Text>}
          >
            <Alert status="success" w="$full">
              <AlertIcon />
              {t(
                props.storageId
                  ? "storages.login.done_edit"
                  : "storages.login.done_add",
                { seconds: String(seconds()) },
              )}
            </Alert>
          </Show>
          <Show when={step()!.qr_image && step()!.state !== "done"}>
            <Image
              src={"data:image/png;base64," + step()!.qr_image}
              alt={t("storages.login.qr_alt")}
              boxSize="$48"
              bg="white"
              p="$2"
              rounded="$md"
            />
            <Text size="xs" color="$neutral11">
              {t("storages.login.expires_in", { seconds: String(seconds()) })}
            </Text>
          </Show>
          <Show when={step()!.url && step()!.state !== "done"}>
            <Anchor
              href={step()!.url}
              target="_blank"
              rel="noopener noreferrer"
              color="$info9"
            >
              {t("storages.login.open_link")}
            </Anchor>
          </Show>
          <Show when={step()!.copy && step()!.state !== "done"}>
            <Textarea
              readOnly
              size="sm"
              fontFamily="$mono"
              rows={4}
              value={step()!.copy}
              onFocus={(e: FocusEvent) =>
                (e.currentTarget as HTMLTextAreaElement).select()
              }
            />
            <Button
              size="sm"
              variant="subtle"
              onClick={() => copy(step()!.copy!)}
            >
              {t("storages.login.copy")}
            </Button>
          </Show>
          <Show when={step()!.captcha && step()!.state === "input"}>
            <CaptchaSandbox
              captcha={step()!.captcha!}
              onSolved={(input) => submit(input)}
              onError={(message) => setError(message)}
            />
          </Show>
          <Show when={step()!.state === "input" && !step()!.captcha}>
            <For each={step()!.inputs ?? []}>
              {(input) => (
                <FormControl>
                  <FormLabel>
                    {t(`storages.login.inputs.${input.name}`)}
                  </FormLabel>
                  <Input
                    type={input.secret ? "password" : "text"}
                    autocomplete="one-time-code"
                    maxLength={input.length || undefined}
                    value={values[input.name] ?? ""}
                    onInput={(e) =>
                      setValues(input.name, e.currentTarget.value)
                    }
                    onKeyDown={(e: KeyboardEvent) => {
                      if (e.key === "Enter") submitInputs()
                    }}
                  />
                </FormControl>
              )}
            </For>
          </Show>
          <HStack spacing="$2" flexWrap="wrap">
            <Show when={step()!.state === "input" && !step()!.captcha}>
              <Button size="sm" loading={busy()} onClick={submitInputs}>
                {t(
                  step()!.inputs?.length
                    ? "storages.login.submit"
                    : "storages.login.continue",
                )}
              </Button>
            </Show>
            <Show when={step()!.state !== "done"}>
              <For each={step()!.actions ?? []}>
                {(action) => (
                  <Button
                    size="sm"
                    variant="subtle"
                    disabled={busy()}
                    onClick={() => submit({ action })}
                  >
                    {t(`storages.login.actions.${action}`)}
                  </Button>
                )}
              </For>
            </Show>
            <Button
              size="sm"
              variant="outline"
              colorScheme="neutral"
              disabled={props.saving}
              onClick={() => reset()}
            >
              {t(
                step()!.state === "done"
                  ? "storages.login.sign_in_again"
                  : "storages.login.cancel",
              )}
            </Button>
          </HStack>
        </>
      </Show>
      <Show when={error()}>
        <Alert status="danger" w="$full">
          <AlertIcon />
          {error()}
        </Alert>
      </Show>
    </VStack>
  )
}
