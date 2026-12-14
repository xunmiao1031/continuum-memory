import { describe, expect, it } from 'vitest'
import { createV4GraphMemory } from '../adapters/v4-graph-memory'
import { graphOwnerEntityId } from '../domain/owner-entity-id'
import { createCrossTopicFixture } from '../fixtures/cross-topic-recall'
import type { DirectPersonTargetMode } from '../recall/direct-person-target'

function fixture(query: string) {
  return createCrossTopicFixture({ id: 'direct-person-target', category: 'target', query, expected: [] })
}

function setup(f: ReturnType<typeof fixture>, mode?: DirectPersonTargetMode) {
  const seen: string[][] = []
  let onSelect: (() => void) | undefined
  let checkpoint: string | undefined
  const revoked = new Set<string>()
  const port = createV4GraphMemory({ ...f.options, directPersonTarget: mode, structuredRecall: false,
    persistence: { load: () => checkpoint, save: payload => { checkpoint = payload } },
    canRead: record => f.options.canRead(record) && !revoked.has(record.id),
    semantic: { model: 'test-flat', dimensions: 2, index: { get: () => [1, 0] },
      embedQuery: async () => ({ model: 'test-flat', vector: [1, 0] }) },
    candidateSelection: { evidenceSelector: { id: 'accept-all-test', select: async ({ candidates }) => {
      const ids = candidates.map(candidate => candidate.id)
      seen.push(ids); onSelect?.()
      return { status: 'accepted', ids }
    } } } })
  return { recall: () => port.recall(f.request), seen,
    revoke: (id: string) => { revoked.add(id) }, onSelect: (callback: () => void) => { onSelect = callback } }
}

function ids(result: Awaited<ReturnType<ReturnType<typeof setup>['recall']>>) {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.value.evidence.claims.flatMap(claim => claim.kind === 'direct' ? [claim.fact.id] : []).sort()
}

describe('L1 exact person and attribute gate', () => {
  it('blocks other people and unrelated attributes before scoring a first-person query', async () => {
    const f = fixture('请告诉我，我喜欢喝什么？')
    const baseline = setup(f), constrained = setup(f, 'identity-and-attribute')
    await baseline.recall()
    expect(baseline.seen[0]).toContain('lin-drink')
    expect(ids(await constrained.recall())).toEqual(['tea', 'water'])
    expect(constrained.seen[0]?.sort()).toEqual(['tea', 'water'])
  })

  it('uses the named alias for identity and the registered predicate for the answer slot', async () => {
    const f = fixture('林同学做什么工作？')
    const identity = setup(f, 'identity'), both = setup(f, 'identity-and-attribute')
    expect(ids(await identity.recall())).toEqual(['lin-drink', 'lin-job'])
    expect(ids(await both.recall())).toEqual(['lin-job'])
  })

  it('does not choose a similar person for an unknown exact name', async () => {
    const recall = setup(fixture('小王的职业是什么？'), 'identity-and-attribute')
    expect(ids(await recall.recall())).toEqual([])
    expect(recall.seen).toEqual([])
  })

  it('withholds candidates when two authorized people share the queried name', async () => {
    const f = fixture('小林做什么工作？')
    const owner = f.bundle.entities.find(e => e.ref.id === graphOwnerEntityId(f.bundle.scope))!
    Reflect.set(owner, 'aliases', [...owner.aliases, '小林'])
    const recall = setup(f, 'identity-and-attribute'), result = await recall.recall()
    expect(ids(result)).toEqual([])
    expect(result.ok && result.value.trace.searchScope).toContain('seed-entity-target:ambiguous-identity')
    expect(recall.seen).toEqual([])
  })

  it('does not treat an untrusted first-person alias as the current user', async () => {
    const f = fixture('我喜欢喝什么？')
    Reflect.set(f.bundle.entities.find(e => e.ref.id === 'lin')!, 'aliases', ['我'])
    const recall = setup(f, 'identity-and-attribute')
    recall.revoke('identity-owner')
    expect(ids(await recall.recall())).toEqual([])
    expect(recall.seen).toEqual([])
  })

  it('rechecks identity source access after asynchronous evidence selection', async () => {
    const recall = setup(fixture('小林做什么工作'), 'identity-and-attribute')
    recall.onSelect(() => recall.revoke('identity-lin'))
    expect(await recall.recall()).toMatchObject({ ok: false, error: { code: 'stale-projection' } })
  })

  it.each(['我喜欢喝牛奶吗', '我不喜欢喝什么', '小林不喜欢喝什么', '我的朋友做什么工作'])('leaves %s on its existing route', async query => {
    const f = fixture(query)
    expect(ids(await setup(f, 'identity-and-attribute').recall())).toEqual(ids(await setup(f).recall()))
  })
})
