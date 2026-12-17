import {
  Alert,
  AlertIcon,
  Button,
  FormControl,
  FormLabel,
  HStack,
  Image,
  Input,
  Text,
  VStack,
  useColorModeValue,
} from "@hope-ui/solid"
import { batch, createEffect, createSignal, onCleanup, Show } from "solid-js"
import { currentLang, languages } from "~/app/i18n"
import { useT } from "~/hooks"
import { Addition, PResp } from "~/types"
import { handleRespWithoutNotify, r } from "~/utils"

const endpoint = "/admin/storage/cloud_login"
type Method = "qr" | "sms" | "manual"
type Phase = "idle" | "starting" | "waiting" | "verifying" | "authorized"

interface Props {
  storageId: number
  addition: Addition
  saving: boolean
  sessionId: string
  onChange: (key: "user_id" | "pass_token", value: string) => void
  onLogin: (id: string, pending: boolean) => void
}

interface StartResult {
  session_id: string
  expires_in: number
  qr_code?: string
  cooldown?: number
  code_length?: number
}

interface Progress {
  status: string
  expires_in: number
}

const zh = {
  title: "小米云盘登录",
  qr: "扫码登录",
  sms: "短信验证码登录",
  manual: "手动填写凭据",
  cancel: "取消",
  saved: "已保存登录信息。更换账号后请检查根目录 ID。",
  retained: "留空保留已保存的值",
  user_id: "小米账号 ID",
  phone: "中国大陆手机号",
  send: "发送验证码",
  code: "短信验证码",
  verify: "验证并登录",
  image: "小米登录二维码",
  instructions: "使用手机上的小米账号或米家 App 扫码，并在手机上确认登录。",
  generate: "生成二维码",
  refresh: "刷新二维码",
  expires: "剩余有效时间 {{seconds}} 秒",
  authorized: "登录成功。请确认挂载路径和根目录，在 {{seconds}} 秒内保存。",
  expired: "登录已过期，请重新登录。",
  canceled: "已取消登录。",
  start_failed: "发起登录失败，请重试。",
  poll_failed: "查询登录状态失败，请重试。",
  verify_failed: "短信验证失败，请重试。",
}

export const MiCloudLogin = (props: Props) => {
  const t = useT()
  const bg = useColorModeValue("$neutral2", "$neutral3")
  const [method, setMethod] = createSignal<Method>("qr")
  const [phase, setPhase] = createSignal<Phase>("idle")
  const [error, setError] = createSignal("")
  const [image, setImage] = createSignal("")
  const [phone, setPhone] = createSignal("")
  const [code, setCode] = createSignal("")
  const [codeLength, setCodeLength] = createSignal(6)
  const [cooldown, setCooldown] = createSignal(0)
  const [seconds, setSeconds] = createSignal(0)
  const label = (key: keyof typeof zh) => {
    const language = languages.length === 1 ? navigator.language : currentLang()
    if (language.toLowerCase().startsWith("zh"))
      return zh[key].replace("{{seconds}}", String(seconds()))
    return t("storages.micloud_login." + key, { seconds: String(seconds()) })
  }
  const busy = () =>
    phase() === "starting" || phase() === "verifying" || props.saving
  const waiting = () => phase() === "waiting" || phase() === "verifying"
  const editing = () => props.storageId > 0
  const canSend = () =>
    !busy() && cooldown() === 0 && /^1[3-9]\d{9}$/.test(phone())
  let session = ""
  let generation = 0
  let deadline = 0
  let resendAt = 0
  let savedUser = ""
  let pollTimer: ReturnType<typeof setTimeout> | undefined

  const release = (id: string) => {
    if (id) void r.post(endpoint + "/cancel", { session_id: id })
  }
  const stop = () => {
    generation++
    clearTimeout(pollTimer)
    if (!props.saving) release(session)
    session = ""
    deadline = 0
  }
  const reset = (message = "") => {
    stop()
    batch(() => {
      setPhase("idle")
      setImage("")
      setCode("")
      setError(message)
      props.onLogin("", false)
    })
  }
  const countdown = (ttl: number) => {
    deadline = Date.now() + ttl * 1000
    setSeconds(ttl)
  }
  const timer = setInterval(() => {
    const now = Date.now()
    setCooldown(Math.max(0, Math.ceil((resendAt - now) / 1000)))
    if (!deadline || props.saving) return
    setSeconds(Math.max(0, Math.ceil((deadline - now) / 1000)))
    if (!seconds()) reset(label("expired"))
  }, 1000)
  onCleanup(() => {
    clearInterval(timer)
    stop()
  })
  createEffect(() => {
    if (phase() === "authorized" && !props.sessionId) reset(label("expired"))
  })

  const switchTo = (next: Method) => {
    reset()
    if (next === "manual") savedUser = String(props.addition.user_id ?? "")
    if (method() === "manual") {
      props.onChange("user_id", savedUser)
      props.onChange("pass_token", "")
    }
    setPhone("")
    setMethod(next)
  }

  const poll = async (current: number, failures = 0) => {
    const resp = await (r.post(endpoint + "/poll", {
      session_id: session,
    }) as PResp<Progress>)
    if (current !== generation) return
    if (resp.code !== 200) {
      if (!resp.code && failures < 3) {
        pollTimer = setTimeout(() => poll(current, failures + 1), 2000)
        return
      }
      reset(resp.message || label("poll_failed"))
      if (resp.code === 401) handleRespWithoutNotify(resp)
      return
    }
    const status = resp.data?.status
    if (status === "authorized") {
      if (!(resp.data.expires_in > 0)) return reset(label("expired"))
      countdown(resp.data.expires_in)
      batch(() => {
        props.onLogin(session, false)
        setPhase("authorized")
        setImage("")
        setPhone("")
        setCode("")
      })
      return
    }
    if (status === "expired" || status === "canceled")
      return reset(label(status))
    if (!status || status === "failed") return reset(label("poll_failed"))
    pollTimer = setTimeout(() => poll(current), 1800)
  }

  const start = async () => {
    const kind = method()
    if (busy() || kind === "manual" || (kind === "sms" && !canSend())) return
    reset()
    setPhase("starting")
    props.onLogin("", true)
    const current = generation
    const resp = await (r.post(endpoint + "/start", {
      driver: "MiCloud",
      storage_id: props.storageId,
      method: kind,
      ...(kind === "sms" ? { phone: phone() } : {}),
    }) as PResp<StartResult>)
    const data = resp.data
    // A canceled request may still create a short-lived server session.
    if (
      current !== generation ||
      resp.code !== 200 ||
      !data?.session_id ||
      !(data.expires_in > 0)
    ) {
      if (data?.session_id) release(data.session_id)
      if (current !== generation) return
      reset((resp.code !== 200 && resp.message) || label("start_failed"))
      if (resp.code === 401) handleRespWithoutNotify(resp)
      return
    }
    session = data.session_id
    countdown(data.expires_in)
    setPhase("waiting")
    if (kind === "sms") {
      setCodeLength(data.code_length || 6)
      setCooldown(data.cooldown || 60)
      resendAt = Date.now() + cooldown() * 1000
      return
    }
    if (!data.qr_code) return reset(label("start_failed"))
    setImage("data:image/png;base64," + data.qr_code)
    pollTimer = setTimeout(() => poll(current), 1400)
  }

  const verify = async () => {
    if (busy() || !session || code().length !== codeLength()) return
    const current = generation
    setPhase("verifying")
    const resp = await (r.post(endpoint + "/verify", {
      session_id: session,
      code: code(),
    }) as PResp<void>)
    if (current !== generation) return
    if (resp.code !== 200) {
      reset(resp.message || label("verify_failed"))
      if (resp.code === 401) handleRespWithoutNotify(resp)
      return
    }
    await poll(current)
  }

  return (
    <VStack
      w="$full"
      bg={bg()}
      rounded="$lg"
      p="$4"
      spacing="$3"
      alignItems="stretch"
    >
      <HStack justifyContent="space-between" flexWrap="wrap" gap="$2">
        <Text fontWeight="$semibold">{label("title")}</Text>
        <HStack flexWrap="wrap" gap="$2">
          <Show
            when={phase() === "idle"}
            fallback={
              <Button
                size="sm"
                colorScheme="neutral"
                variant="subtle"
                disabled={props.saving}
                onClick={() => reset()}
              >
                {label("cancel")}
              </Button>
            }
          >
            <Show when={method() !== "qr"}>
              <Button
                size="sm"
                variant="subtle"
                disabled={props.saving}
                onClick={() => switchTo("qr")}
              >
                {label("qr")}
              </Button>
            </Show>
            <Show when={method() !== "sms"}>
              <Button
                size="sm"
                variant="subtle"
                disabled={props.saving}
                onClick={() => switchTo("sms")}
              >
                {label("sms")}
              </Button>
            </Show>
            <Show when={method() !== "manual"}>
              <Button
                size="sm"
                colorScheme="neutral"
                variant="subtle"
                disabled={props.saving}
                onClick={() => switchTo("manual")}
              >
                {label("manual")}
              </Button>
            </Show>
          </Show>
        </HStack>
      </HStack>
      <Show when={editing() && phase() === "idle"}>
        <Text size="sm" color="$neutral11">
          {label("saved")}
        </Text>
      </Show>
      <Show when={error()}>
        <Alert status="danger">
          <AlertIcon />
          {error()}
        </Alert>
      </Show>
      <Show when={phase() === "authorized"}>
        <Alert status="success">
          <AlertIcon />
          {label("authorized")}
        </Alert>
      </Show>
      <Show when={method() === "manual"}>
        <FormControl>
          <FormLabel for="cloud-user">{label("user_id")}</FormLabel>
          <Input
            id="cloud-user"
            autocomplete="off"
            disabled={props.saving}
            value={String(props.addition.user_id ?? "")}
            onInput={(e) => props.onChange("user_id", e.currentTarget.value)}
          />
        </FormControl>
        <FormControl>
          <FormLabel for="cloud-token">Pass Token</FormLabel>
          <Input
            id="cloud-token"
            type="password"
            autocomplete="new-password"
            disabled={props.saving}
            placeholder={editing() ? label("retained") : ""}
            value={String(props.addition.pass_token ?? "")}
            onInput={(e) => props.onChange("pass_token", e.currentTarget.value)}
          />
        </FormControl>
      </Show>
      <Show when={method() === "sms" && phase() !== "authorized"}>
        <FormControl>
          <FormLabel for="cloud-phone">{label("phone")}</FormLabel>
          <HStack gap="$2" flexWrap="wrap">
            <Input
              id="cloud-phone"
              type="tel"
              inputMode="numeric"
              maxLength={11}
              maxW="260px"
              disabled={busy() || waiting()}
              value={phone()}
              onInput={(e) =>
                setPhone(e.currentTarget.value.replace(/\D/g, ""))
              }
            />
            <Button
              disabled={!canSend()}
              loading={phase() === "starting"}
              onClick={start}
            >
              {cooldown() > 0 ? cooldown() + " s" : label("send")}
            </Button>
          </HStack>
        </FormControl>
        <Show when={waiting()}>
          <FormControl>
            <FormLabel for="cloud-code">{label("code")}</FormLabel>
            <HStack gap="$2" flexWrap="wrap">
              <Input
                id="cloud-code"
                inputMode="numeric"
                autocomplete="one-time-code"
                maxLength={codeLength()}
                maxW="180px"
                disabled={busy()}
                value={code()}
                onInput={(e) =>
                  setCode(e.currentTarget.value.replace(/\D/g, ""))
                }
              />
              <Button
                disabled={busy() || code().length !== codeLength()}
                loading={phase() === "verifying"}
                onClick={verify}
              >
                {label("verify")}
              </Button>
            </HStack>
          </FormControl>
        </Show>
      </Show>
      <Show when={method() === "qr" && phase() !== "authorized"}>
        <HStack gap="$4" flexWrap="wrap">
          <Show when={image()}>
            <Image
              src={image()}
              alt={label("image")}
              boxSize="220px"
              background="white"
              rounded="$md"
            />
          </Show>
          <VStack flex="1" minW="180px" spacing="$2" alignItems="start">
            <Text size="sm">{label("instructions")}</Text>
            <Button
              size="sm"
              disabled={busy()}
              loading={phase() === "starting"}
              onClick={start}
            >
              {label(image() ? "refresh" : "generate")}
            </Button>
          </VStack>
        </HStack>
      </Show>
      <Show when={waiting()}>
        <Text size="sm" color="$neutral11">
          {label("expires")}
        </Text>
      </Show>
    </VStack>
  )
}
