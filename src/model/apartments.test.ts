import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { builtArea, clearBounds, freeArea, measureDimension, type Bounds } from './geometry'
import { projectSchema } from './schema'

const TOLERANCE = 20
const squareMeters = (area: Bounds[] | null) =>
  (area ?? []).reduce((sum, b) => sum + (b.maxX - b.minX) * (b.maxY - b.minY), 0) / 1e6

describe.each([
  [
    '32,62 m²',
    apartamento32,
    { sala: [2400, 4150], cozinha: [3560, 4150], as: [1250, 1450], banho: [1540, 1540], dorm01: [2400, 2950], dorm02: [2000, 2550] },
  ],
  [
    '38,95 m²',
    apartamento38,
    { sala: [2400, 4650], cozinha: [3540, 4650], as: [900, 1490], banho: [2390, 1140], dorm01: [2400, 2900], dorm02: [2000, 2700], terraco: [4460, 810] },
  ],
])('apartamento %s', (_, data, sizes) => {
  const project = projectSchema.parse(data)

  it.each(project.dimensions.map((d) => [d.name, d] as const))('%s bate com a cota', (_, d) => {
    expect(Math.abs(measureDimension(project, d)! - d.value)).toBeLessThanOrEqual(TOLERANCE)
  })

  it.each(Object.entries(sizes))('%s tem o espaço livre da planta', (id, [width, depth]) => {
    const b = clearBounds(project, project.rooms.find((r) => r.id === id)!.point)
    expect(Math.abs(b.maxX - b.minX - width)).toBeLessThanOrEqual(TOLERANCE)
    expect(Math.abs(b.maxY - b.minY - depth)).toBeLessThanOrEqual(TOLERANCE)
  })

  it('tem todos os cômodos fechados e pisos que cabem na área construída', () => {
    for (const room of project.rooms) expect(freeArea(project, room.point), room.name).not.toBeNull()
    const point = (id: string) => project.rooms.find((r) => r.id === id)!.point
    // Sala e cozinha são integradas: o mesmo piso.
    expect(freeArea(project, point('sala'))).toEqual(freeArea(project, point('cozinha')))
    const floors = project.rooms.filter((r) => r.id !== 'cozinha').map((r) => squareMeters(freeArea(project, r.point)))
    const total = floors.reduce((a, b) => a + b, 0)
    expect(total).toBeLessThan(squareMeters(builtArea(project)))
  })

  it('percebe quando falta uma parede', () => {
    const open = { ...project, walls: project.walls.filter((w) => w.id !== 'leste') }
    expect(freeArea(open, project.rooms.find((r) => r.id === 'dorm01')!.point)).toBeNull()
  })
})
