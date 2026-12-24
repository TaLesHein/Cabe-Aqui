import { describe, expect, it } from 'vitest'
import dormitorio from '../data/dormitorio01.json'
import { clearBounds, measureDimension, projectBounds, wallFootprint } from './geometry'
import { projectSchema, type Point, type Wall } from './schema'

const project = projectSchema.parse(dormitorio)

const area = (polygon: Point[]) =>
  Math.abs(
    polygon.reduce((sum, p, i) => {
      const q = polygon[(i + 1) % polygon.length]
      return sum + p[0] * q[1] - q[0] * p[1]
    }, 0) / 2,
  )

describe('dormitório 01', () => {
  it('tem 2,40 × 2,95 m livres entre as faces desenhadas', () => {
    const b = clearBounds(project, project.rooms[0].point)
    expect(b.maxX - b.minX).toBeCloseTo(2400)
    expect(b.maxY - b.minY).toBeCloseTo(2950)
  })

  it('bate com todas as cotas da planta', () => {
    for (const d of project.dimensions) expect(measureDimension(project, d)).toBeCloseTo(d.value)
  })

  it('fecha os cantos sem buraco nem sobreposição', () => {
    const outer = projectBounds(project)
    const ring = (outer.maxX - outer.minX) * (outer.maxY - outer.minY) - 2400 * 2950
    const walls = project.walls.reduce((sum, w) => sum + area(wallFootprint(w, project.walls)), 0)
    expect(walls).toBeCloseTo(ring)
  })
})

it('mantém a espessura numa parede diagonal ligada a uma reta', () => {
  const walls: Wall[] = [
    { id: 'reta', a: [0, 0], b: [2000, 0], thickness: 100 },
    { id: 'diagonal', a: [2000, 0], b: [3000, 1000], thickness: 100 },
  ]
  const [aLeft, bRight, bLeft, aRight] = wallFootprint(walls[1], walls)
  const distanceToAxis = (p: Point) => Math.abs(p[0] - 2000 - p[1]) / Math.SQRT2
  for (const p of [aLeft, bRight, bLeft, aRight]) expect(distanceToAxis(p)).toBeCloseTo(50)
  // O canto da emenda é o mesmo ponto nas duas paredes.
  const reta = wallFootprint(walls[0], walls)
  expect(reta.some((p) => Math.hypot(p[0] - aLeft[0], p[1] - aLeft[1]) < 1e-6)).toBe(true)
  expect(reta.some((p) => Math.hypot(p[0] - aRight[0], p[1] - aRight[1]) < 1e-6)).toBe(true)
})

describe('validação do JSON', () => {
  const door = {
    id: 'p1', type: 'door', wall: 'oeste', offset: 0, width: 800, height: 2100, sill: 0, hinge: 'start', opensTo: 'left',
  }

  it('aceita uma porta correta', () => {
    expect(projectSchema.safeParse({ ...dormitorio, openings: [door] }).success).toBe(true)
  })

  it.each([
    ['medida quebrada', { ...dormitorio, ceilingHeight: 2.6 }],
    ['vão em parede inexistente', { ...dormitorio, openings: [{ ...door, wall: 'x' }] }],
    ['vão maior que a parede', { ...dormitorio, openings: [{ ...door, offset: 3000 }] }],
    ['porta sem dobradiça', { ...dormitorio, openings: [{ ...door, hinge: undefined }] }],
    ['vãos sobrepostos', { ...dormitorio, openings: [door, { ...door, id: 'p2', offset: 500 }] }],
    ['parede repetida', { ...dormitorio, walls: [...dormitorio.walls, dormitorio.walls[0]] }],
  ])('recusa %s', (_, data) => {
    expect(projectSchema.safeParse(data).success).toBe(false)
  })
})
