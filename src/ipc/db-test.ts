import { typedInvoke } from './invoke'

/**
 * Test SQLite connectivity.
 *
 * Rust command: `test_sqlite`
 */
export async function invokeTestSqlite(): Promise<string> {
  return typedInvoke<string>('test_sqlite')
}
