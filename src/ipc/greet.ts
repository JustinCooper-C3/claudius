import { typedInvoke } from './invoke'

/**
 * Greet a user by name.
 *
 * Rust command: `greet`
 */
export async function invokeGreet(name: string): Promise<string> {
  return typedInvoke<string>('greet', { name })
}
