/**
 * AES-GCM encryption for secrets kept in browser storage (API keys, tokens). It guards
 * against casual plaintext exposure (DevTools, storage backups, logs), not against XSS:
 * script in the page can decrypt anything this module can. It meets CodeQL's
 * clear-text-storage rule with real encryption rather than base64.
 */

const ENCRYPTION_KEY_STORAGE = "_cst_k"
const IV_LENGTH_BYTES = 12

let cachedKeyPromise: Promise<CryptoKey> | null = null

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** The key lives in localStorage, so it outlives sessionStorage-scoped values. */
async function getOrCreateKey(): Promise<CryptoKey> {
  if (cachedKeyPromise) return cachedKeyPromise

  cachedKeyPromise = (async () => {
    let raw: Uint8Array<ArrayBuffer>
    try {
      const existing = localStorage.getItem(ENCRYPTION_KEY_STORAGE)
      if (existing) {
        raw = base64ToBytes(existing)
      } else {
        raw = crypto.getRandomValues(new Uint8Array(32))
        localStorage.setItem(ENCRYPTION_KEY_STORAGE, bytesToBase64(raw))
      }
    } catch {
      // No storage: an in-memory key. After a reload decryption fails, which callers
      // read as "nothing stored".
      raw = crypto.getRandomValues(new Uint8Array(32))
    }
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"])
  })()

  return cachedKeyPromise
}

/** Encrypts a plaintext string, returning an opaque string safe to persist. */
export async function encryptForStorage(plaintext: string): Promise<string> {
  const key = await getOrCreateKey()
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES))
  const encoded = new TextEncoder().encode(plaintext)
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded)
  const combined = new Uint8Array(iv.length + ciphertext.byteLength)
  combined.set(iv, 0)
  combined.set(new Uint8Array(ciphertext), iv.length)
  return bytesToBase64(combined)
}

/** Decrypts a string previously produced by {@link encryptForStorage}. */
export async function decryptFromStorage(stored: string): Promise<string> {
  const key = await getOrCreateKey()
  const combined = base64ToBytes(stored)
  const iv = combined.slice(0, IV_LENGTH_BYTES)
  const ciphertext = combined.slice(IV_LENGTH_BYTES)
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext)
  return new TextDecoder().decode(plaintext)
}
