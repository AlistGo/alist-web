import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  HStack,
  Image,
  Spinner,
  Text,
  useColorModeValue,
  VStack,
} from "@hope-ui/solid"
import { batch, createEffect, createSignal, onCleanup, Show } from "solid-js"
import { useT } from "~/hooks"
import { PResp } from "~/types"
import { handleRespWithoutNotify, notify, r } from "~/utils"

interface QuarkQRStartData {
  session_id: string
  qr_url: string
  qr_code: string
  expires_in: number
}

interface QuarkQRPollData {
  status?: "waiting" | "authorized" | "expired"
  retryable?: boolean
}

type QrPhase =
  | "idle"
  | "loading"
  | "waiting"
  | "authorized"
  | "expired"
  | "error"

export interface QuarkQrLoginProps {
  sessionId: string
  isEdit: boolean
  onAuthorized: (sessionId: string) => void
  onClear: () => void
}

const POLL_INTERVAL_MS = 2200
const RETRY_INTERVAL_MS = 3000
const MAX_RETRYABLE_ERRORS = 5

const toQrDataUrl = (qrCode: string) => {
  const trimmed = qrCode.trim()
  if (!trimmed) return ""
  return trimmed.startsWith("data:")
    ? trimmed
    : `data:image/png;base64,${trimmed}`
}

export const QuarkQrLogin = (props: QuarkQrLoginProps) => {
  const t = useT()
  const cardBg = useColorModeValue("$neutral2", "$neutral3")
  const [phase, setPhase] = createSignal<QrPhase>("idle")
  const [qrImage, setQrImage] = createSignal("")
  const [remainingSec, setRemainingSec] = createSignal(0)
  const [errorMsg, setErrorMsg] = createSignal("")
  const [retryingHint, setRetryingHint] = createSignal("")

  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let countdownTimer: ReturnType<typeof setInterval> | undefined
  let generation = 0
  let consecutiveErrors = 0

  const stopTimers = () => {
    if (pollTimer) {
      clearTimeout(pollTimer)
      pollTimer = undefined
    }
    if (countdownTimer) {
      clearInterval(countdownTimer)
      countdownTimer = undefined
    }
  }

  onCleanup(() => {
    generation++
    stopTimers()
  })

  // Keep local state in sync when parent clears the authorized session
  // (e.g. user manually edits the Cookie field or backend rejects with 409).
  createEffect(() => {
    if (phase() === "authorized" && !props.sessionId) {
      generation++
      stopTimers()
      setPhase("idle")
      setQrImage("")
      setRemainingSec(0)
      setErrorMsg("")
      setRetryingHint("")
    }
  })

  const markExpired = () => {
    generation++
    stopTimers()
    setQrImage("")
    setRemainingSec(0)
    setRetryingHint("")
    setPhase("expired")
    props.onClear()
  }

  const markError = (msg: string) => {
    generation++
    stopTimers()
    setQrImage("")
    setRemainingSec(0)
    setRetryingHint("")
    setErrorMsg(msg)
    setPhase("error")
    props.onClear()
  }

  const schedulePoll = (gen: number, sid: string, delayMs: number) => {
    if (gen !== generation) return
    pollTimer = setTimeout(() => {
      void pollOnce(gen, sid)
    }, delayMs)
  }

  const pollOnce = async (gen: number, sid: string) => {
    if (gen !== generation) return
    const resp = await (r.post("/admin/storage/quark_qr/poll", {
      session_id: sid,
    }) as PResp<QuarkQRPollData>)
    if (gen !== generation) return

    if (resp.code === 401) {
      handleRespWithoutNotify(resp)
      stopTimers()
      return
    }

    if (resp.code === 200) {
      consecutiveErrors = 0
      setRetryingHint("")
      const status = resp.data?.status
      if (status === "authorized") {
        stopTimers()
        batch(() => {
          props.onAuthorized(sid)
          setQrImage("")
          setRemainingSec(0)
          setErrorMsg("")
          setPhase("authorized")
        })
        notify.success(t("storages.quark_qr.authorized_toast"))
        return
      }
      if (status === "expired") {
        markExpired()
        return
      }
      schedulePoll(gen, sid, POLL_INTERVAL_MS)
      return
    }

    if (resp.data?.status === "expired") {
      markExpired()
      return
    }

    const isRetryable =
      resp.data?.retryable === true ||
      resp.code === undefined ||
      resp.code === 0
    if (isRetryable) {
      consecutiveErrors++
      if (consecutiveErrors <= MAX_RETRYABLE_ERRORS) {
        setRetryingHint(resp.message || t("storages.quark_qr.retrying"))
        schedulePoll(gen, sid, RETRY_INTERVAL_MS)
        return
      }
    }

    markError(resp.message || t("storages.quark_qr.poll_failed"))
  }

  const start = async () => {
    stopTimers()
    const gen = ++generation
    consecutiveErrors = 0
    batch(() => {
      setPhase("loading")
      props.onClear()
      setQrImage("")
      setRemainingSec(0)
      setErrorMsg("")
      setRetryingHint("")
    })

    const resp = await (r.post(
      "/admin/storage/quark_qr/start",
    ) as PResp<QuarkQRStartData>)
    if (gen !== generation) return

    handleRespWithoutNotify(
      resp,
      (data) => {
        if (gen !== generation) return
        const img = toQrDataUrl(data?.qr_code ?? "")
        if (!data?.session_id || !img) {
          markError(t("storages.quark_qr.start_failed"))
          return
        }
        const expiresIn =
          typeof data.expires_in === "number" && data.expires_in > 0
            ? Math.floor(data.expires_in)
            : 180
        setQrImage(img)
        setRemainingSec(expiresIn)
        setPhase("waiting")

        countdownTimer = setInterval(() => {
          if (gen !== generation) return
          const next = remainingSec() - 1
          if (next <= 0) {
            markExpired()
          } else {
            setRemainingSec(next)
          }
        }, 1000)

        schedulePoll(gen, data.session_id, POLL_INTERVAL_MS)
      },
      (msg) => {
        if (gen !== generation) return
        markError(msg || t("storages.quark_qr.start_failed"))
      },
    )
  }

  const cancel = () => {
    generation++
    stopTimers()
    consecutiveErrors = 0
    setQrImage("")
    setRemainingSec(0)
    setErrorMsg("")
    setRetryingHint("")
    setPhase("idle")
    props.onClear()
  }

  const statusBadge = () => {
    switch (phase()) {
      case "waiting":
        return {
          colorScheme: "info" as const,
          label: t("storages.quark_qr.status_waiting"),
        }
      case "authorized":
        return {
          colorScheme: "success" as const,
          label: t("storages.quark_qr.status_authorized"),
        }
      case "expired":
        return {
          colorScheme: "warning" as const,
          label: t("storages.quark_qr.status_expired"),
        }
      case "error":
        return {
          colorScheme: "danger" as const,
          label: t("storages.quark_qr.status_error"),
        }
      default:
        return undefined
    }
  }

  return (
    <VStack
      w="$full"
      spacing="$2_5"
      alignItems="stretch"
      rounded="$lg"
      border="1px solid $neutral7"
      background={cardBg()}
      p="$3"
    >
      <HStack
        w="$full"
        justifyContent="space-between"
        alignItems="center"
        spacing="$2"
        gap="$2"
        flexWrap="wrap"
      >
        <HStack spacing="$2" alignItems="center" flexWrap="wrap">
          <Text fontWeight="$semibold">{t("storages.quark_qr.title")}</Text>
          <Show when={statusBadge()}>
            {(badge) => (
              <Badge colorScheme={badge.colorScheme}>{badge.label}</Badge>
            )}
          </Show>
        </HStack>
        <HStack spacing="$2">
          <Show
            when={phase() === "idle" || phase() === "loading"}
            fallback={
              <>
                <Button
                  size="sm"
                  colorScheme="accent"
                  variant={phase() === "authorized" ? "subtle" : "solid"}
                  onClick={start}
                >
                  {phase() === "authorized"
                    ? t("storages.quark_qr.rescan")
                    : t("storages.quark_qr.refresh")}
                </Button>
                <Button
                  size="sm"
                  colorScheme="neutral"
                  variant="subtle"
                  onClick={cancel}
                >
                  {t("global.cancel")}
                </Button>
              </>
            }
          >
            <Button
              size="sm"
              colorScheme="accent"
              loading={phase() === "loading"}
              onClick={start}
            >
              {t("storages.quark_qr.scan_button")}
            </Button>
          </Show>
        </HStack>
      </HStack>

      <Show when={phase() === "idle"}>
        <Text size="sm" color="$neutral11">
          {t(
            props.isEdit
              ? "storages.quark_qr.desc_edit"
              : "storages.quark_qr.desc_add",
          )}
        </Text>
      </Show>

      <Show when={phase() === "loading"}>
        <HStack spacing="$2" py="$2">
          <Spinner size="sm" />
          <Text size="sm" color="$neutral11">
            {t("storages.quark_qr.generating")}
          </Text>
        </HStack>
      </Show>

      <Show when={phase() === "waiting" && qrImage()}>
        <HStack
          spacing="$4"
          gap="$3"
          alignItems="center"
          flexWrap="wrap"
          pt="$1"
        >
          <Box
            background="white"
            p="$2"
            rounded="$md"
            border="1px solid $neutral6"
            w="fit-content"
          >
            <Image
              boxSize="180px"
              src={qrImage()}
              alt={t("storages.quark_qr.title")}
            />
          </Box>
          <VStack alignItems="start" spacing="$1_5" flex="1" minW="200px">
            <Text fontWeight="$medium">
              {t("storages.quark_qr.scan_instruction")}
            </Text>
            <Text size="sm" color="$neutral11">
              {t("storages.quark_qr.expires_in", {
                seconds: String(remainingSec()),
              })}
            </Text>
            <Show when={retryingHint()}>
              <Text size="sm" color="$warning11">
                {retryingHint()}
              </Text>
            </Show>
          </VStack>
        </HStack>
      </Show>

      <Show when={phase() === "authorized"}>
        <Alert status="success" w="$full">
          <AlertIcon />
          {t(
            props.isEdit
              ? "storages.quark_qr.authorized_edit_hint"
              : "storages.quark_qr.authorized_add_hint",
          )}
        </Alert>
      </Show>

      <Show when={phase() === "expired"}>
        <Alert status="warning" w="$full">
          <AlertIcon />
          {t("storages.quark_qr.expired_hint")}
        </Alert>
      </Show>

      <Show when={phase() === "error"}>
        <Alert status="danger" w="$full">
          <AlertIcon />
          {errorMsg()}
        </Alert>
      </Show>
    </VStack>
  )
}
