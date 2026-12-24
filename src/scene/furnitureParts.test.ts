import { expect, it, vi } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { projectSchema } from '../model/schema'

// `units.ts` pergunta ao navegador se a tela é de toque; no teste não há navegador.
vi.hoisted(() => Object.assign(globalThis, { matchMedia: () => ({ matches: false }), innerWidth: 1000, innerHeight: 1000 }))
const { furnitureParts } = await import('./furnitureParts')

const items = [apartamento32, apartamento38].flatMap((data) => {
  const project = projectSchema.parse(data)
  return project.furniture.map((f) => [`${project.name}: ${f.name}`, f] as const)
})

it.each(items)('%s é desenhado no tamanho do JSON', (_, item) => {
  const size = [item.width, item.height, item.depth].map((mm) => mm / 1000)
  const parts = furnitureParts(item).filter((p) => !p.decor)
  size.forEach((length, axis) => {
    const low = Math.min(...parts.map((p) => p.center[axis] - p.size[axis] / 2))
    const high = Math.max(...parts.map((p) => p.center[axis] + p.size[axis] / 2))
    expect(low).toBeGreaterThanOrEqual(-0.001)
    expect(high).toBeCloseTo(length, 2)
    for (const p of parts) expect(p.size[axis]).toBeGreaterThan(0)
  })
})
