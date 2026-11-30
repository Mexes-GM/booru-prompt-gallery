/** A UUID v4, or a timestamp-based id where crypto.randomUUID is unavailable. */
export const generateId = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return Date.now().toString() + Math.random().toString(36).substring(2)
}
