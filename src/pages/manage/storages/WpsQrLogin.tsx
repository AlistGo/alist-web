import {
  Alert,
  AlertIcon,
  Button,
  FormControl,
  FormHelperText,
  FormLabel,
  HStack,
  Image,
  Input,
  Text,
  useColorModeValue,
  VStack,
} from "@hope-ui/solid"
import {
  batch,
  createEffect,
  createSignal,
  on,
  onCleanup,
  Show,
} from "solid-js"
import { currentLang, languages } from "~/app/i18n"
import { useT } from "~/hooks"
import { PResp } from "~/types"
import { handleRespWithoutNotify, r } from "~/utils"

type Status = "waiting" | "scanned" | "authorized" | "expired" | "canceled"
type Phase = Status | "idle" | "loading" | "error" | "manual"

interface StartResult {
  session_id: string
  qr_code: string
  expires_in: number
}

interface PollResult {
  status: Status
  expires_in: number
  retryable?: boolean
}

interface Props {
  cookie: string
  customUA: string
  sessionId: string
  saving: boolean
  isEdit: boolean
  onLogin: (sessionId: string, pending: boolean) => void
  onCookie: (value: string) => void
}

const endpoint = "/admin/storage/wps_qr"

const zh = {
  title: "WPS 扫码登录",
  generate: "生成二维码",
  refresh: "刷新二维码",
  rescan: "重新扫码",
  manual: "手动填写 Cookie",
  cookie: "金山文档 Cookie",
  cookie_hint:
    "请从已登录的 kdocs.cn 浏览器会话中复制完整 Cookie，需包含 wps_sid。",
  manual_edit: "填写包含 wps_sid 的新 Cookie，留空则保留已保存的登录信息。",
  intro: "生成二维码后，使用手机上的 WPS 扫一扫并确认登录。",
  retained: "当前登录信息已保存。如需更换账号，请重新扫码或填写新的 Cookie。",
  waiting: "请打开手机 WPS，使用扫一扫扫描二维码。",
  scanned: "已扫码，请在手机上确认登录。",
  expires_in: "二维码将在 {{seconds}} 秒后过期",
  authorized_add:
    "登录成功。请设置挂载路径，并在 {{seconds}} 秒内点击下方的添加按钮。",
  authorized_edit: "登录成功。请在 {{seconds}} 秒内点击保存，更新登录信息。",
  expired: "登录已过期，请刷新二维码后重试。",
  canceled: "已取消登录，可重新生成二维码。",
  retrying: "连接中断，正在重试…",
  ua_changed: "User-Agent 已更改，请重新生成二维码。",
  start_failed: "生成 WPS 二维码失败，请重试。",
  poll_failed: "查询 WPS 登录状态失败，请重试。",
  cancel: "取消",
}

export const WpsQrLogin = (props: Props) => {
  const translate = useT()
  const bg = useColorModeValue("$neutral2", "$neutral3")
  const [phase, setPhase] = createSignal<Phase>("idle")
  const [image, setImage] = createSignal("")
  const [seconds, setSeconds] = createSignal(0)
  const [error, setError] = createSignal("")
  const [retrying, setRetrying] = createSignal(false)
  // Local development builds only include the English Crowdin source.
  const label = (key: keyof typeof zh) => {
    const language = languages.length === 1 ? navigator.language : currentLang()
    if (language.toLowerCase().startsWith("zh")) {
      return zh[key].replace("{{seconds}}", String(seconds()))
    }
    return translate("storages.wps_qr." + key, { seconds: String(seconds()) })
  }
  const waiting = () => phase() === "waiting" || phase() === "scanned"
  let session = ""
  let generation = 0
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let expiryTimer: ReturnType<typeof setInterval> | undefined

  const release = (id: string) => {
    if (id) void r.post(endpoint + "/cancel", { session_id: id })
  }

  const stop = () => {
    generation++
    clearTimeout(pollTimer)
    clearInterval(expiryTimer)
    if (!props.saving) release(session)
    session = ""
  }
  onCleanup(stop)

  const reset = (next: Phase, message = "") => {
    stop()
    batch(() => {
      if (phase() === "manual") props.onCookie("")
      setPhase(next)
      setImage("")
      setError(message)
      setRetrying(false)
      props.onLogin("", next === "loading")
    })
  }

  // The server may reject a session that expired between authorization and save.
  createEffect(() => {
    if (phase() === "authorized" && !props.sessionId) reset("expired")
  })
  createEffect(
    on(
      () => props.customUA,
      () => {
        if (session || phase() === "loading")
          reset("error", label("ua_changed"))
      },
      { defer: true },
    ),
  )

  const countDown = (ttl: number) => {
    clearInterval(expiryTimer)
    const expires = Date.now() + ttl * 1000
    setSeconds(ttl)
    expiryTimer = setInterval(() => {
      const left = Math.ceil((expires - Date.now()) / 1000)
      setSeconds(Math.max(left, 0))
      if (left <= 0 && !props.saving) reset("expired")
    }, 1000)
  }

  const start = async () => {
    reset("loading")
    const current = generation
    const resp = await (r.post(endpoint + "/start", {
      custom_ua: props.customUA.trim(),
    }) as PResp<StartResult>)
    if (current !== generation) {
      // The user may have switched drivers while the QR request was in flight.
      if (resp.code === 200) release(resp.data?.session_id)
      return
    }
    if (resp.code === 401) {
      reset("idle")
      return handleRespWithoutNotify(resp)
    }
    const data = resp.data
    if (
      resp.code !== 200 ||
      !data?.session_id ||
      !data.qr_code ||
      !data.expires_in
    ) {
      if (data?.session_id) release(data.session_id)
      reset(
        "error",
        (resp.code !== 200 && resp.message) || label("start_failed"),
      )
      return
    }

    session = data.session_id
    setImage("data:image/png;base64," + data.qr_code)
    setPhase("waiting")
    countDown(data.expires_in)
    let failures = 0
    const poll = async () => {
      const response = await (r.post(endpoint + "/poll", {
        session_id: data.session_id,
      }) as PResp<PollResult>)
      if (current !== generation) return
      if (response.code === 401) {
        reset("idle")
        return handleRespWithoutNotify(response)
      }
      const status = response.data?.status
      if (status === "expired" || status === "canceled") {
        reset(status)
        return
      }
      if (response.code !== 200) {
        if ((!response.code || response.data?.retryable) && ++failures <= 4) {
          setRetrying(true)
          pollTimer = setTimeout(poll, 3000)
          return
        }
        reset("error", response.message || label("poll_failed"))
        return
      }
      failures = 0
      setRetrying(false)
      if (status === "authorized") {
        if (!(response.data.expires_in > 0)) return reset("expired")
        countDown(response.data.expires_in)
        batch(() => {
          props.onLogin(session, false)
          setPhase("authorized")
          setImage("")
        })
        return
      }
      if (status !== "waiting" && status !== "scanned") {
        reset("error", label("poll_failed"))
        return
      }
      setPhase(status)
      pollTimer = setTimeout(poll, 2000)
    }
    pollTimer = setTimeout(poll, 2000)
  }

  return (
    <VStack
      w="$full"
      alignItems="stretch"
      spacing="$3"
      p="$3"
      rounded="$lg"
      border="1px solid $neutral7"
      background={bg()}
    >
      <HStack
        w="$full"
        justifyContent="space-between"
        alignItems="center"
        gap="$2"
        flexWrap="wrap"
      >
        <Text fontWeight="$semibold">{label("title")}</Text>
        <HStack gap="$2" flexWrap="wrap">
          <Button
            size="sm"
            colorScheme="accent"
            disabled={props.saving}
            loading={phase() === "loading"}
            onClick={start}
          >
            {label(
              phase() === "authorized"
                ? "rescan"
                : waiting() || phase() === "expired"
                  ? "refresh"
                  : "generate",
            )}
          </Button>
          <Show
            when={
              phase() === "idle" ||
              phase() === "error" ||
              phase() === "expired" ||
              phase() === "canceled"
            }
            fallback={
              <Button
                size="sm"
                colorScheme="neutral"
                variant="subtle"
                disabled={props.saving}
                onClick={() => reset("idle")}
              >
                {label("cancel")}
              </Button>
            }
          >
            <Button
              size="sm"
              variant="subtle"
              colorScheme="neutral"
              disabled={props.saving}
              onClick={() => reset("manual")}
            >
              {label("manual")}
            </Button>
          </Show>
        </HStack>
      </HStack>
      <Show when={phase() === "idle"}>
        <Text size="sm" color="$neutral11">
          {label(props.isEdit ? "retained" : "intro")}
        </Text>
      </Show>
      <Show when={phase() === "manual"}>
        <FormControl>
          <FormLabel for="cookie">{label("cookie")}</FormLabel>
          <Input
            id="cookie"
            type="password"
            autocomplete="off"
            value={props.cookie}
            disabled={props.saving}
            onInput={(e) => props.onCookie(e.currentTarget.value)}
          />
          <FormHelperText>
            {label(props.isEdit ? "manual_edit" : "cookie_hint")}
          </FormHelperText>
        </FormControl>
      </Show>
      <Show when={waiting()}>
        <HStack gap="$4" flexWrap="wrap">
          <Image
            src={image()}
            alt={label("title")}
            boxSize="192px"
            background="white"
            rounded="$md"
            p="$2"
          />
          <VStack
            alignItems="start"
            spacing="$1"
            flex="1"
            minW="184px"
            aria-live="polite"
          >
            <Text fontWeight="$medium">
              {label(phase() === "scanned" ? "scanned" : "waiting")}
            </Text>
            <Text color="$neutral11" size="sm" aria-live="off">
              {label("expires_in")}
            </Text>
            <Show when={retrying()}>
              <Text color="$warning11" size="sm">
                {label("retrying")}
              </Text>
            </Show>
          </VStack>
        </HStack>
      </Show>
      <Show when={phase() === "authorized"}>
        <Alert status="success">
          <AlertIcon />
          {label(props.isEdit ? "authorized_edit" : "authorized_add")}
        </Alert>
      </Show>
      <Show
        when={
          phase() === "expired" || phase() === "canceled" || phase() === "error"
        }
      >
        <Alert status={phase() === "error" ? "danger" : "warning"}>
          <AlertIcon />
          {error() || label(phase() === "expired" ? "expired" : "canceled")}
        </Alert>
      </Show>
    </VStack>
  )
}
