import { createHash } from 'node:crypto'
import type { GraphScope } from '@continuum-memory/contracts'

/** Shared by the explicit first-person writer and reader. Preserve existing stored IDs. */
export function graphOwnerEntityId(scope: GraphScope): string {
  const key = `${scope.ownerId}\0${scope.agentId}\0${scope.sessionId ?? ''}\0self`
  return `owner-entity:${createHash('sha256').update(key).digest('hex').slice(0, 32)}`
}
