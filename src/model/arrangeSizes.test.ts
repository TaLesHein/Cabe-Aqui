import { expect, it } from 'vitest'
import { arrange, furnish } from './arrange'
import { furnitureProblems } from './furniture'
import { singleRoom } from './testPlans'

it.each([2400, 2700, 3000, 3300, 3700, 4200].flatMap((w) => [2500, 3100, 3900].map((d) => [w, d])))(
  'quarto e sala de %i × %i mm ficam sem bloqueio, com o principal dentro',
  (width, depth) => {
    for (const type of ['bedroom', 'living'] as const) {
      for (const doorAt of [100, width / 2 - 325, width - 750]) {
        const plan = singleRoom(width, depth, type, Math.round(doorAt))
        const { project } = furnish(plan, arrange(plan))
        expect(furnitureProblems(project).filter((p) => p.level === 'blocks')).toEqual([])
        expect(project.furniture.map((f) => f.type), `${type} porta em ${doorAt}`).toContain(type === 'bedroom' ? 'bed' : 'sofa')
      }
    }
  },
  20_000,
)
