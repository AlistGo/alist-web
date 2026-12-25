import {
  Box,
  Button,
  FormControl,
  FormLabel,
  HStack,
  Icon,
  Input,
  Text,
  useColorModeValue,
} from "@hope-ui/solid"
import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js"
import { BsCheck2, BsChevronDown, BsSearch } from "solid-icons/bs"
import { useT } from "~/hooks"
import { hoverColor } from "~/utils"

// Quick-pick chips rendered above the input. Order matters: local storage is
// the most used driver, so it always comes first.
const HOT_DRIVERS = [
  "Local",
  "WebDav",
  "S3",
  "FTP",
  "SFTP",
  "AliyundriveOpen",
  "BaiduNetdisk",
  "115",
  "Quark",
  "OneDrive",
  "GoogleDrive",
  "PikPak",
  "123Pan",
  "UC",
]

const HOT_LIMIT = 10

export interface DriverSelectProps {
  options: string[]
  value: string
  readonly?: boolean
  required?: boolean
  onChange: (value: string) => void
}

export const DriverSelect = (props: DriverSelectProps) => {
  const t = useT()
  const cardBg = useColorModeValue("white", "$neutral2")
  const [opened, setOpened] = createSignal(false)
  const [query, setQuery] = createSignal("")
  const [activeIndex, setActiveIndex] = createSignal(-1)
  let rootRef: HTMLDivElement | undefined

  const label = (key: string) => t(`drivers.drivers.${key}`)

  const hotDrivers = createMemo(() => {
    const existing = new Set(props.options)
    return HOT_DRIVERS.filter((driver) => existing.has(driver)).slice(
      0,
      HOT_LIMIT,
    )
  })

  const filtered = createMemo(() => {
    const keyword = query().trim().toLowerCase()
    if (!keyword) return props.options
    return props.options.filter(
      (key) =>
        key.toLowerCase().includes(keyword) ||
        label(key).toLowerCase().includes(keyword),
    )
  })

  const close = () => {
    setOpened(false)
    setQuery("")
    setActiveIndex(-1)
  }

  const choose = (key: string) => {
    if (props.readonly) return
    props.onChange(key)
    close()
  }

  const open = () => {
    if (props.readonly) return
    setOpened(true)
  }

  onMount(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (!opened()) return
      if (rootRef && !rootRef.contains(e.target as Node)) close()
    }
    document.addEventListener("mousedown", onMouseDown)
    onCleanup(() => document.removeEventListener("mousedown", onMouseDown))
  })

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      close()
      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      const options = filtered()
      if (!opened() || options.length === 0) {
        open()
        return
      }
      const index = activeIndex() < 0 ? 0 : activeIndex()
      choose(options[index] ?? options[0])
      return
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      open()
      const total = filtered().length
      if (total === 0) return
      const next =
        e.key === "ArrowDown" ? activeIndex() + 1 : activeIndex() - 1
      setActiveIndex(((next % total) + total) % total)
    }
  }

  return (
    <FormControl
      w="$full"
      display="flex"
      flexDirection="column"
      required={props.required}
    >
      <FormLabel for="driver">{t("storages.common.driver")}</FormLabel>
      <Box ref={(el: HTMLDivElement) => (rootRef = el)} pos="relative" w="$full">
        <Show when={!props.readonly && hotDrivers().length > 0}>
          <HStack
            w="$full"
            spacing="$1"
            gap="$1"
            mb="$2"
            wrap="wrap"
            alignItems="center"
            minH="$6"
          >
            <Text fontSize="xs" color="$neutral11" flexShrink={0}>
              {t("storages.common.popular_drivers")}
            </Text>
            <For each={hotDrivers()}>
              {(driver) => (
                <Button
                  size="xs"
                  variant={driver === props.value ? "solid" : "subtle"}
                  colorScheme={driver === props.value ? "accent" : undefined}
                  rounded="$full"
                  onClick={() => choose(driver)}
                >
                  {label(driver)}
                </Button>
              )}
            </For>
          </HStack>
        </Show>
        <Box
          display="flex"
          alignItems="center"
          w="$full"
          h="$10"
          px="$2"
          gap="$2"
          rounded="$md"
          border="1px solid $neutral7"
          bgColor={cardBg()}
          cursor={props.readonly ? "default" : "pointer"}
          _hover={{ borderColor: props.readonly ? "$neutral7" : "$info9" }}
          onClick={open}
        >
          <Show when={!props.readonly}>
            <Icon as={BsSearch} boxSize="$4" color="$neutral9" flexShrink={0} />
          </Show>
          <Input
            id="driver"
            variant="unstyled"
            border="none"
            w="$full"
            flex={1}
            h="$8"
            readOnly={props.readonly}
            placeholder={t("storages.common.search_driver")}
            value={
              opened() ? query() : props.value ? label(props.value) : ""
            }
            onInput={(e) => {
              setQuery(e.currentTarget.value)
              setActiveIndex(-1)
              open()
            }}
            onFocus={open}
            onKeyDown={onKeyDown}
          />
          <Show when={!props.readonly}>
            <Icon
              as={BsChevronDown}
              boxSize="$4"
              color="$neutral9"
              flexShrink={0}
              css={{
                transform: opened() ? "rotate(180deg)" : undefined,
                transition: "transform .15s ease",
              }}
            />
          </Show>
        </Box>
        <Show when={opened()}>
          <Box
            pos="absolute"
            left={0}
            right={0}
            top="100%"
            mt="$1"
            zIndex={30}
            p="$2"
            rounded="$md"
            border="1px solid $neutral7"
            shadow="$lg"
            bgColor={cardBg()}
            h={{ "@initial": "50vh", "@md": "360px" }}
            overflowY="auto"
          >
            <Show
              when={filtered().length > 0}
              fallback={
                <Text p="$2" fontSize="sm" color="$neutral11">
                  -
                </Text>
              }
            >
              <Box
                css={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                  gap: "4px",
                  alignContent: "start",
                }}
              >
                <For each={filtered()}>
                  {(driver, index) => (
                    <Box
                      px="$2"
                      py="$1_5"
                      rounded="$md"
                      cursor="pointer"
                      display="flex"
                      alignItems="center"
                      justifyContent="space-between"
                      gap="$2"
                      bgColor={
                        driver === props.value
                          ? "$info4"
                          : index() === activeIndex()
                            ? hoverColor()
                            : undefined
                      }
                      _hover={{ bgColor: hoverColor() }}
                      onClick={() => choose(driver)}
                    >
                      <Text fontSize="sm" css={{ wordBreak: "break-all" }}>
                        {label(driver)}
                      </Text>
                      <Show when={driver === props.value}>
                        <Icon
                          as={BsCheck2}
                          boxSize="$4"
                          color="$info9"
                          flexShrink={0}
                        />
                      </Show>
                    </Box>
                  )}
                </For>
              </Box>
            </Show>
          </Box>
        </Show>
      </Box>
    </FormControl>
  )
}
