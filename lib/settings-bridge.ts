/**
 * Live settings sync between the web app's tabs and the extension iframe. BroadcastChannel
 * rather than the 'storage' event, which extension iframes can suppress.
 */
const CHANNEL_NAME = "booru-settings-sync"

let _channel: BroadcastChannel | null = null
let _listeners: Array<(event: MessageEvent) => void> = []

function getChannel(): BroadcastChannel {
  if (typeof window === "undefined") {
    return new Proxy({} as BroadcastChannel, {
      get: () => () => {},
    })
  }
  if (!_channel) {
    _channel = new BroadcastChannel(CHANNEL_NAME)
    _channel.onmessage = (event: MessageEvent) => {
      for (const fn of _listeners) {
        try {
          fn(event)
        } catch {
          // swallow listener errors
        }
      }
    }
  }
  return _channel
}

export type SyncMessage = {
  type: "SETTING_CHANGED"
  key: string
  valueJson: string
}

export function broadcastSettingChange(key: string, value: unknown): void {
  try {
    const msg: SyncMessage = {
      type: "SETTING_CHANGED",
      key,
      valueJson: JSON.stringify(value),
    }
    getChannel().postMessage(msg)
  } catch {
    // No BroadcastChannel (very old browsers).
  }
}

/** Changes made in other contexts. Returns the unsubscribe function. */
export function onSettingsChange(
  callback: (key: string, value: unknown) => void
): () => void {
  if (typeof window === "undefined") return () => {}

  const listener = (event: MessageEvent) => {
    const data = event.data
    if (data && typeof data === "object" && data.type === "SETTING_CHANGED") {
      try {
        const value = JSON.parse(data.valueJson)
        callback(data.key, value)
      } catch {
        // malformed message, ignore
      }
    }
  }

  _listeners.push(listener)
  getChannel()

  return () => {
    _listeners = _listeners.filter((l) => l !== listener)
  }
}
