import { typedInvoke } from './invoke'

// ---------------------------------------------------------------------------
// Settings command wrappers — generic key-value persistence
// ---------------------------------------------------------------------------

/**
 * Retrieve a setting by key.
 *
 * Returns `null` if the key does not exist in the settings store.
 * The generic type `T` is the expected shape of the stored JSON value.
 *
 * Rust command: `get_setting`
 */
export async function invokeGetSetting<T>(key: string): Promise<T | null> {
  return typedInvoke<T | null>('get_setting', { key })
}

/**
 * Save a setting by key, overwriting any existing value.
 *
 * The value is serialized to JSON and stored as text in SQLite.
 * Uses upsert semantics — creates if absent, overwrites if present.
 *
 * Rust command: `save_setting`
 */
export async function invokeSaveSetting<T>(key: string, value: T): Promise<void> {
  return typedInvoke<void>('save_setting', { key, value })
}
