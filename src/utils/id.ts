/** Random id; crypto.randomUUID is available in every browser this app targets (and in Node for tests). */
export const newId = (): string => crypto.randomUUID()
