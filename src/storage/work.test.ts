import { expect, it } from 'vitest'
import { arrange } from '../model/arrange'
import { drawnPlan } from '../model/testPlans'
import type { PlanImage } from '../reader/image'
import { blankDraft, type Draft } from '../ui/CheckScreen'
import { hasWork, pack, unpack, type Work } from './work'

const image: PlanImage = { blob: new Blob(['foto'], { type: 'image/jpeg' }), url: 'blob:antigo', width: 800, height: 600 }
const drawn = (): Draft => {
  const blank = blankDraft(image)
  return {
    ...blank,
    reading: { ...blank.reading, project: drawnPlan() },
    reference: { kind: 'line', line: [[0.1, 0.2], [0.1, 0.8]], length: 3920 },
    typed: { 'Quarto: largura': '2,7' },
    checked: ['Quarto: largura'],
    past: [{ reading: blank.reading, reference: blank.reference }],
  }
}
/** O navegador copia o objeto ao guardar, como o `structuredClone`; a foto continua sendo a mesma. */
const store = (work: Work) => {
  const { image: photo, ...rest } = pack(work)
  return { ...structuredClone(rest), image: photo }
}

it('volta igual, com a foto, as medidas digitadas e a arrumação', () => {
  const project = drawnPlan()
  const room = arrange(project)[0].room
  const work: Work = { savedAt: 5, draft: drawn(), view: { project, choices: { [room]: 2 }, floor: 8 } }
  const back = unpack(store(work))
  expect(back.view).toEqual(work.view)
  expect(back.savedAt).toBe(5)
  const { image: photo, ...draft } = back.draft
  const { image: _, ...before } = work.draft
  expect(draft).toEqual({ ...before, past: [], future: [] })
  expect(photo.blob).toBe(image.blob)
  // O endereço antigo da foto deixa de valer quando a página fecha.
  expect(photo.url).not.toBe(image.url)
  URL.revokeObjectURL(photo.url)
})

it('desenho pela metade também volta', () => {
  const half: Draft = { ...blankDraft(image), reference: { kind: 'corners', width: 3000, depth: null } }
  expect(unpack(store({ savedAt: 1, draft: half, view: null })).draft.reference).toEqual(half.reference)
})

it('recusa projeto de outra versão ou estragado', () => {
  const good = store({ savedAt: 1, draft: drawn(), view: null })
  expect(() => unpack({ ...good, version: 2 })).toThrow()
  expect(() => unpack({ ...good, image: { ...good.image, blob: 'foto' } })).toThrow()
  expect(() => unpack({ ...good, reading: { ...good.reading, anchors: [] } })).toThrow()
  expect(() => unpack('lixo')).toThrow()
})

it('só abrir a foto ainda não é um projeto', () => {
  expect(hasWork(blankDraft(image))).toBe(false)
  expect(hasWork(drawn())).toBe(true)
  expect(hasWork({ ...blankDraft(image), reference: { kind: 'line', line: [[0, 0], [1, 0]], length: null } })).toBe(true)
})

it('projeto guardado antes de o andar existir abre no térreo', () => {
  const old = store({ savedAt: 1, draft: drawn(), view: { project: drawnPlan(), choices: {}, floor: 3 } })
  const { floor: _, ...view } = old.view!
  expect(unpack({ ...old, view }).view!.floor).toBe(0)
})
