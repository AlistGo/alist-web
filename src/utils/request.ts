import axios from "axios"
import { loginRedirect } from "./loginRedirect"
import { api, log } from "."
import { bus, notify } from "."
import { clearUserData } from "~/utils/auth"
import { globalT } from "./i18n"

const instance = axios.create({
  baseURL: api + "/api",
  // timeout: 5000
  headers: {
    "Content-Type": "application/json;charset=utf-8",
    // 'Authorization': localStorage.getItem("admin-token") || "",
  },
  withCredentials: false,
})

import { getClientId } from "./client-id"

instance.interceptors.request.use(
  (config) => {
    // 添加 Client-Id 请求头
    if (config.headers) {
      config.headers["Client-Id"] = getClientId()
      // getClientId()
    } else {
      config.headers = { "Client-Id": getClientId() }
      // { "Client-Id": getClientId() }
    }
    return config
  },
  (error) => {
    // do something with request error
    console.log("Error: " + error.message) // for debug
    return Promise.reject(error)
  },
)

// Login responses contain QR codes or temporary session IDs. Axios errors
// may also carry the phone number, SMS code or manual credentials in config.
// MCP key creation returns a one-time secret.
const hasCredentials = (url = "") =>
  /\/mcp-keys(?:[/?]|$)/.test(url) ||
  /^\/admin\/storage\/(?:login|cloud_login|wps_qr|create|update|get|list)(?:[/?]|$)/.test(
    url,
  )

// response interceptor
instance.interceptors.response.use(
  (response) => {
    const resp = response.data
    if (!hasCredentials(response.config.url)) log(resp)
    // if (resp.code === 401) {
    //   notify.error(resp.message);
    //   bus.emit(
    //     "to",
    //     `/@login?redirect=${encodeURIComponent(window.location.pathname)}`
    //   );
    // }
    return resp
  },
  (error) => {
    // response error
    if (hasCredentials(error.config?.url)) {
      console.error("Request failed", error.response?.status)
    } else {
      console.error(error)
    }

    // 处理403状态码下的特定错误
    if (error.response?.status === 403) {
      const errorMessage = error.response?.data?.message || error.message

      if (errorMessage.includes("too many active devices")) {
        notify.error(globalT("session.too_many_devices"))
        return {
          code: 403,
          message: errorMessage,
        }
      }

      if (errorMessage.includes("session inactive")) {
        notify.error(globalT("session.session_inactive"))
        // 清空本地登录态并跳转登录页
        clearUserData()
        bus.emit("to", loginRedirect())
        return {
          code: 403,
          message: errorMessage,
        }
      }
    }

    return {
      code: axios.isCancel(error) ? -1 : error.response?.status,
      message: error.message,
    }
  },
)

instance.defaults.headers.common["Authorization"] =
  localStorage.getItem("token") || ""

export const changeToken = (token?: string) => {
  instance.defaults.headers.common["Authorization"] = token ?? ""
  localStorage.setItem("token", token ?? "")
}

export { instance as r }
