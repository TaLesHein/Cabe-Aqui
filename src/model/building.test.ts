import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { buildingBounds, hallOf, heightAboveStreet, outerDoors } from './building'
import { entranceViewpoint, findPath, obstacles, roomAreas, roomAt } from './collision'
import { add, inside, projectBounds } from './geometry'
import { projectSchema, type Point } from './schema'
import { singleRoom } from './testPlans'

const examples = [apartamento32, apartamento38].map((data) => projectSchema.parse(data))
const room = singleRoom(3000, 3300, 'living')

it('cada andar sobe o pé-direito e a laje; no térreo o piso está na rua', () => {
  expect(heightAboveStreet(room, 0)).toBe(0)
  expect(heightAboveStreet(room, 10)).toBe(10 * (room.ceilingHeight + 200))
})

it('sem janela, o prédio tem vizinhos dos quatro lados; a janela abre o lado dela', () => {
  const own = projectBounds(room)
  expect(own.minX - buildingBounds(room).minX).toBe(7000)
  const wall = room.walls.find((w) => w.id === 'cima')!
  const withWindow = { ...room, openings: [...room.openings, { id: 'j', type: 'window' as const, wall: wall.id, offset: 500, width: 1200, height: 1200, sill: 1000 }] }
  const b = buildingBounds(withWindow)
  expect(own.minY - b.minY).toBe(450)
  expect(b.maxY - own.maxY).toBe(7000)
})

describe.each(examples.map((p) => [p.name, p] as const))('%s', (_, project) => {
  it('o prédio não tapa a frente, onde estão as janelas', () => {
    expect(buildingBounds(project).maxY - projectBounds(project).maxY).toBe(450)
  })

  it('no alto, só a porta de entrada dá para fora, e não se sai por ela', () => {
    const doors = outerDoors(project)
    expect(doors).toHaveLength(1)
    const open = Object.fromEntries(project.openings.map((o) => [o.id, true]))
    const start = entranceViewpoint(project).position
    const hall = hallOf(project)!
    const outside = add(hall.center, hall.outward, 800)
    const reach = (solid: Point[][]) => roomAt(roomAreas(project), findPath(start, outside, solid).at(-1) ?? start)
    expect(reach(obstacles(project, open))).toBeNull()
    expect(reach([...obstacles(project, open), ...doors])).not.toBeNull()
  })

  it('o hall fica fora do apartamento', () => {
    const { center, outward, along, depth, before, after } = hallOf(project)!
    expect(depth).toBeGreaterThan(800)
    const areas = roomAreas(project)
    for (const side of [-before + 1, 0, after - 1]) {
      const point = add(add(center, outward, depth / 2), along, side)
      expect(roomAt(areas, point)).toBeNull()
      const { minX, maxX, minY, maxY } = buildingBounds(project)
      expect(inside([[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]], point)).toBe(true)
    }
  })
})
