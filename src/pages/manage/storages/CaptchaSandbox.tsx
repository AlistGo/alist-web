import { Box, Text } from "@hope-ui/solid"
import { createEffect, createSignal, onCleanup } from "solid-js"
import { useT } from "~/hooks"

// Third-party captcha widgets run in a sandboxed iframe so their scripts
// stay off the AList admin page. The iframe reports the token with
// postMessage; the parent then submits it to the sign-in flow.
// HeyTap identify-engine is loaded as its own page and talks back through
// a MessageChannel after the SMS code.

export interface LoginCaptcha {
  provider: string
  mode: string
  script: string
  params?: Record<string, unknown>
}

const allowedHosts = [
  "cap-sec-gl.heytapmobi.com",
  "captcha-sec.heytapmobi.com",
  "captcha.vivo.com.cn",
  "cdn.dingxiang-inc.com",
]

const allowedScript = (script: string) => {
  try {
    const u = new URL(script)
    return u.protocol === "https:" && allowedHosts.includes(u.hostname)
  } catch {
    return false
  }
}

const allowedIdentify = (script: string) => {
  try {
    const u = new URL(script)
    return (
      u.protocol === "https:" &&
      u.hostname === "id.heytap.com" &&
      u.pathname.startsWith("/identify-engine-web")
    )
  } catch {
    return false
  }
}

const srcDoc = (captcha: LoginCaptcha) => {
  const payload = JSON.stringify({
    mode: captcha.mode,
    script: captcha.script,
    params: captcha.params ?? {},
  })
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    html,body{margin:0;padding:0;background:transparent;font-family:sans-serif}
    #box{min-height:220px}
    #err{color:#b42318;font-size:13px;padding:8px}
  </style>
</head>
<body>
  <div id="box"></div>
  <div id="err"></div>
  <script>
    const cfg = ${payload};
    const fail = (msg) => {
      document.getElementById("err").textContent = msg;
      parent.postMessage({ source: "alist-captcha", error: msg }, "*");
    };
    const load = (src) => new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("could not load the captcha"));
      document.head.appendChild(s);
    });
    const send = (data) => parent.postMessage(Object.assign({ source: "alist-captcha" }, data), "*");
    (async () => {
      try {
        await load(cfg.script);
        if (cfg.mode === "vivo") {
          if (typeof window.VivoCaptcha !== "function") throw new Error("vivo captcha SDK is missing");
          const cap = new window.VivoCaptcha(cfg.params, {
            element: "box",
            style: "embed",
            verifySuccess: (token) => send({
              ticket: String(token || ""),
              const_id: cap && cap.constId ? String(cap.constId() || "") : "",
            }),
          });
          if (cap && cap.show) cap.show();
          return;
        }
        if (!window._dx || typeof window._dx.Captcha !== "function") throw new Error("captcha SDK is missing");
        window._dx.Captcha(document.getElementById("box"), Object.assign({}, cfg.params, {
          success: (token) => send({
            captcha: JSON.stringify({
              success: true,
              provider: "DINGXIANG",
              result: JSON.stringify({ ret: 0, ticket: token }),
            }),
          }),
          fail: () => send({ expired: true }),
        }));
      } catch (e) {
        fail(e && e.message ? e.message : "captcha failed");
      }
    })();
  </script>
</body>
</html>`
}

const IdentifySandbox = (props: {
  captcha: LoginCaptcha
  onSolved: (input: Record<string, string>) => void
  onError: (message: string) => void
}) => {
  const t = useT()
  let frame: HTMLIFrameElement | undefined
  let port: MessagePort | undefined
  let stopHandshake: (() => void) | undefined

  const origin = () => {
    const value = props.captcha.params?.origin
    return typeof value === "string" && value ? value : "https://id.heytap.com"
  }

  const release = () => {
    stopHandshake?.()
    stopHandshake = undefined
    port?.close()
    port = undefined
  }

  const connect = () => {
    release()
    const iframe = frame
    if (!iframe?.contentWindow) return
    const channel = new MessageChannel()
    port = channel.port1
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return
      if (event.data !== "identify$$channel_loaded$$") return
      iframe.contentWindow?.postMessage(
        "identify$$message_channel_port_passed$$",
        origin(),
        [channel.port2],
      )
      window.removeEventListener("message", onMessage)
      stopHandshake = undefined
    }
    window.addEventListener("message", onMessage)
    stopHandshake = () => window.removeEventListener("message", onMessage)
    channel.port1.onmessage = (event: MessageEvent) => {
      const data = event.data
      if (!data || typeof data !== "object") return
      if (data.type === "close") {
        props.onError("The extra verification was closed. Try again.")
        return
      }
      if (data.type !== "validate_success") return
      const ticket = String(data.ticket || "")
      if (!ticket) {
        props.onError(
          "HeyTap finished the extra verification without a ticket.",
        )
        return
      }
      props.onSolved({
        ticket,
        process_token: String(data.processToken || ""),
      })
    }
  }

  createEffect(() => {
    props.captcha.script
    queueMicrotask(() => connect())
    onCleanup(release)
  })

  return (
    <Box w="$full" minH="520px">
      <iframe
        ref={(el) => {
          frame = el
        }}
        title={t("storages.login.prompts.verify_identify")}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        allow="camera *; microphone *"
        src={props.captcha.script}
        onLoad={() => connect()}
        style={{
          width: "100%",
          height: "560px",
          border: "0",
          background: "#fff",
        }}
      />
    </Box>
  )
}

export const CaptchaSandbox = (props: {
  captcha: LoginCaptcha
  onSolved: (input: Record<string, string>) => void
  onError: (message: string) => void
}) => {
  const t = useT()
  let frame: HTMLIFrameElement | undefined
  const [reload, setReload] = createSignal(0)

  createEffect(() => {
    const captcha = props.captcha
    if (captcha.mode === "identify") return
    const onMessage = (event: MessageEvent) => {
      if (!frame || event.source !== frame.contentWindow) return
      const data = event.data
      if (!data || data.source !== "alist-captcha") return
      if (data.expired) {
        setReload((n) => n + 1)
        return
      }
      if (data.error) {
        props.onError(String(data.error))
        return
      }
      if (captcha.mode === "vivo") {
        if (!data.ticket) return
        props.onSolved({
          ticket: String(data.ticket),
          const_id: String(data.const_id ?? ""),
        })
        return
      }
      if (!data.captcha) return
      props.onSolved({ captcha: String(data.captcha) })
    }
    window.addEventListener("message", onMessage)
    onCleanup(() => window.removeEventListener("message", onMessage))
  })

  if (props.captcha.mode === "identify") {
    if (
      props.captcha.provider !== "heytap" ||
      !allowedIdentify(props.captcha.script)
    ) {
      return (
        <Text size="sm" color="$danger9">
          {t("storages.login.captcha_blocked")}
        </Text>
      )
    }
    return (
      <IdentifySandbox
        captcha={props.captcha}
        onSolved={props.onSolved}
        onError={props.onError}
      />
    )
  }

  if (
    !allowedScript(props.captcha.script) ||
    props.captcha.provider !== "dingxiang"
  ) {
    return (
      <Text size="sm" color="$danger9">
        {t("storages.login.captcha_blocked")}
      </Text>
    )
  }

  return (
    <Box w="$full" minH="240px">
      <iframe
        ref={(el) => {
          frame = el
        }}
        title={t("storages.login.prompts.solve_widget_captcha")}
        sandbox="allow-scripts allow-same-origin allow-forms"
        srcdoc={srcDoc({
          ...props.captcha,
          params: { ...(props.captcha.params ?? {}), reload: reload() },
        })}
        style={{
          width: "100%",
          height: "280px",
          border: "0",
          background: "transparent",
        }}
      />
    </Box>
  )
}
