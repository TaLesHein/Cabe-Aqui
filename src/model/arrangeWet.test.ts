import { expect, it } from 'vitest'
import { arrange, furnish } from './arrange'
import { furnitureProblems } from './furniture'
import type { Furniture, Room } from './schema'
import { singleRoom } from './testPlans'

/** Cozinha, banheiro e área de serviço em vários tamanhos, com a porta em três lugares. */
const cases: [Room['type'], Furniture['type'][], [number, number][]][] = [
  ['kitchen', ['sink-cabinet', 'stove', 'fridge'], [[1800, 2600], [2000, 3250], [2400, 2400], [2700, 3000], [3500, 2200], [3600, 3600]]],
  ['bathroom', ['shower', 'toilet', 'vanity'], [[1200, 2400], [1300, 2200], [1500, 2000], [1600, 1600], [2400, 1500], [2000, 2600]]],
  ['laundry', ['washer', 'laundry-sink'], [[1300, 1800], [1500, 1500], [1500, 2500], [2200, 1400]]],
]

const all = cases.flatMap(([type, expected, sizes]) =>
  sizes.flatMap(([w, d]) => [...new Set([100, Math.round(w / 2 - 325), w - 750])].map((at) => [type, w, d, at, expected] as const)))

it.each(all)('%s de %i × %i mm, porta em %i', (type, width, depth, doorAt, expected) => {
  const plan = singleRoom(width, depth, type, doorAt)
  const rooms = arrange(plan)
  const { project, leftOut } = furnish(plan, rooms)
  expect(leftOut).toEqual([])
  expect(project.furniture.map((f) => f.type)).toEqual(expect.arrayContaining([...expected]))
  for (let k = 0; k < rooms[0].layouts.length; k++) {
    const version = furnish(plan, rooms, { comodo: k }).project
    expect(furnitureProblems(version).filter((p) => p.level === 'blocks')).toEqual([])
  }
})
