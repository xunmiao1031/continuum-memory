import type { GraphScope } from '@continuum-memory/contracts'
import { graphHash } from '../adapters/v4-semantic-adapter'
import { graphOwnerEntityId } from '../domain/owner-entity-id'
import type { GraphClaimRecord, GraphEntityRecord, GraphPredicateSpec } from '../domain/types'

export type DirectPersonTargetMode = 'identity' | 'identity-and-attribute'

const attributes = [
  { slot: 'occupation', predicates: ['occupation', 'profile.job'],
    phrase: '(?:的)?(?:职业|工种)(?:是)?(?:什么|啥)|(?:做|从事)(?:什么|啥|哪种|哪类)工作|干哪一行' },
  { slot: 'employer', predicates: ['worksAt'],
    phrase: '(?:在|为)(?:哪家|哪个)(?:公司|单位|机构|组织)(?:工作|上班|任职)' },
  { slot: 'residence', predicates: ['residesIn', 'profile.city'],
    phrase: '(?:现在|目前|以前|原来)?(?:住|定居|落脚)(?:在)?(?:哪里|哪儿|哪座城市|哪个城市)' },
  { slot: 'drink-preference', predicates: ['preference.drink'],
    phrase: '(?:平时)?(?:喜欢|偏爱|爱)喝(?:什么|啥|哪些(?:饮品|饮料)?)|(?:的)?(?:饮品|饮料)(?:偏好|喜好)(?:是|有)?(?:什么|啥|哪些)' },
].map(attribute => ({ ...attribute,
  question: new RegExp(`^([^\\s,，:：;；。?!？！"“”「」]{1,16}?)(?:${attribute.phrase})(?:呢|啊)?$`, 'u'),
  accepted: new Set(attribute.predicates),
}))

const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()

/** Recognize only single-person attribute questions whose subject and slot are explicit. */
export function planDirectPersonTarget(input: {
  mode?: DirectPersonTargetMode
  query: string
  scope: GraphScope
  ownedSessions: boolean
  knownAt: number
  sharePolicies: readonly string[]
  sensitivities: readonly string[]
  entities: readonly GraphEntityRecord[]
  predicates: readonly GraphPredicateSpec[]
  canReadEntity: (entity: GraphEntityRecord) => boolean
}) {
  if (!input.mode) return undefined
  const query = normalize(input.query).replace(/^(?:请问一下|请问|麻烦问一下|请告诉我|告诉我)[,\s]*/u, '')
    .replace(/[?。!]+$/u, '').trim()
  for (const attribute of attributes) {
    const subject = attribute.question.exec(query)?.[1]
    if (!subject || /[的和与及、]/u.test(subject) || /(?:不|没|未|并非)$/u.test(subject)
      || /^(?:我.+|你们|他们|她们)/u.test(subject)) continue
    const self = subject === '我' || subject === '本人' || subject === '用户'
    const inScope = (scope: GraphScope) => scope.ownerId === input.scope.ownerId && scope.agentId === input.scope.agentId
      && (scope.sessionId === input.scope.sessionId || (input.ownedSessions && input.scope.sessionId === undefined))
    const possible = input.entities.filter(entity => entity.entityType === 'person' && inScope(entity.scope)
      && entity.review.status === 'accepted' && entity.review.reviewedAt <= input.knownAt
      && entity.transactionTime.recordedAt <= input.knownAt && entity.transactionTime.closedAt === null
      && input.sharePolicies.includes(entity.sharePolicy) && input.sensitivities.includes(entity.sensitivity)
      && (self ? entity.ref.id === graphOwnerEntityId(entity.scope)
        : [entity.canonicalName, ...entity.aliases].some(name => normalize(name) === subject)))
    const current = () => {
      const readable: GraphEntityRecord[] = []
      for (const entity of possible) {
        if (input.canReadEntity(entity)) readable.push(entity)
        if (!self && readable.length === 2) break
      }
      return readable
    }
    const bindings = new Map(current().map(entity => [graphHash(entity.ref), entity]))
    const ambiguous = !self && bindings.size > 1
    const predicates = new Map(input.predicates.map(predicate => [predicate.name, predicate]))
    const matchIdentity = (claim: GraphClaimRecord, fact: { subjectId: string }): boolean => {
      if (ambiguous || !inScope(claim.scope)) return false
      const spec = predicates.get(claim.atom.predicate)
      if (spec?.keyRoles.length !== 1) return false
      const role = spec.keyRoles[0]!, term = claim.atom.args[role]
      if (term?.kind === 'entity') {
        const type = spec.roles[role]?.type
        const entity = bindings.get(graphHash(term.ref))
        return typeof type === 'object' && type.entityType === 'person'
          && !!entity && graphHash(entity.scope) === graphHash(claim.scope)
      }
      // Scalar V4 records expose the stored subject id, without inferring a named identity from text.
      return self && role === 'subject' && claim.atom.predicate.startsWith('v4.scalar.')
        && term?.kind === 'string' && term.value === input.scope.ownerId && fact.subjectId === input.scope.ownerId
    }
    return { ambiguous, slot: attribute.slot, self, matchIdentity,
      matchAttribute: (claim: GraphClaimRecord, fact: { predicate: string }) => input.mode === 'identity'
        || attribute.accepted.has(claim.atom.predicate.startsWith('v4.scalar.') ? fact.predicate : claim.atom.predicate),
      isCurrent: () => { const live = current(); return live.length === bindings.size && live.every(entity => bindings.has(graphHash(entity.ref))) },
    }
  }
  return undefined
}
