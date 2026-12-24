import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { arrange, furnish } from './arrange'
import { axisOf, correctDimensions } from './correction'
import { addAllDimensions, looseEnds, planIssues } from './editing'
import { furnitureProblems } from './furniture'
import { freeArea, measureDimension, polygonArea } from './geometry'
import { projectSchema, type Point, type Project } from './schema'
import { finishPlan, straighten } from './straighten'
import { blank, drawnPlan, drawnSmallPlan, singleRoom, videoPlan } from './testPlans'

const plans: [string, () => Project][] = [
  ['32,62 m²', () => projectSchema.parse(apartamento32)], ['38,95 m²', () => projectSchema.parse(apartamento38)],
  ['a planta do vídeo', videoPlan], ['38,95 m² desenhada', drawnPlan], ['32,62 m² desenhada', drawnSmallPlan],
]
const area = (p: Project, at: Point) => freeArea(p, at)!.reduce((sum, x) => sum + polygonArea(x), 0)
const tilted = (p: Project) => p.walls.filter((w) => axisOf(w) === null).map((w) => w.id)

/** Sorteio repetível: a planta torta é sempre a mesma. */
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}
/** Mexe cada ponta de parede para qualquer lado, como uma mão descuidada. */
function shaken(project: Project, seed: number, reach: number): Project {
  const next = random(seed)
  const shake = ([x, y]: Point): Point => [Math.round(x + (next() * 2 - 1) * reach), Math.round(y + (next() * 2 - 1) * reach)]
  return { ...project, dimensions: [], furniture: [], walls: project.walls.map((w) => ({ ...w, a: shake(w.a), b: shake(w.b) })) }
}

it.each(plans.slice(0, 2))('não mexe na planta de %s, que já está certa', (_, plan) => {
  const [before, after] = [plan(), straighten(plan())]
  // Só pode mudar a sobra de uma ponta dentro da própria quina, que ninguém vê.
  expect({ ...after, walls: [] }).toEqual({ ...before, walls: [] })
  for (const r of before.rooms) expect(area(after, r.point)).toBeCloseTo(area(before, r.point), 0)
})

describe.each(plans)('planta torta: %s', (_, plan) => {
  it.each([1, 2, 3, 4, 5, 6].flatMap((seed) => [[seed, 45], [seed, 70]]))('sorteio %i, até %i mm', (seed, reach) => {
    // Divisa sem parede não se desenha à mão.
    const original = { ...plan(), dividers: [] }
    const crooked = shaken(original, seed * 7919, reach)
    const fixed = straighten(crooked)
    expect(tilted(fixed)).toEqual(tilted(original))
    expect(looseEnds(fixed).length).toBeLessThanOrEqual(looseEnds(original).length)
    expect(planIssues(fixed)).toEqual([])
    expect(fixed.openings).toHaveLength(original.openings.length)
    // Um acerto leve: o tamanho dos cômodos quase não muda.
    for (const r of original.rooms) expect(Math.abs(area(fixed, r.point) / area(original, r.point) - 1), r.name).toBeLessThan(0.12)
    expect(straighten(fixed)).toEqual(fixed)
  })
})

describe('casos', () => {
  const box = (walls: [Point, Point][]): Project => projectSchema.parse({
    ...blank, walls: walls.map(([a, b], i) => ({ id: `p${i + 1}`, a, b, thickness: 150 })),
    rooms: [{ id: 'q', type: 'bedroom', name: 'Quarto', point: [1500, 1500] }],
  })

  it('fecha as quinas e apara o que passa delas', () => {
    const fixed = straighten(box([[[0, 0], [4000, 60]], [[4020, -120], [3960, 3000]], [[4150, 3010], [-30, 2960]], [[10, 3100], [0, 130]]]))
    expect(tilted(fixed)).toEqual([])
    expect(looseEnds(fixed)).toEqual([])
    const corners = new Set(fixed.walls.flatMap((w) => [w.a.join(), w.b.join()]))
    expect(corners.size).toBe(4)
  })

  it('dois pedaços da mesma parede com 6 cm de degrau viram uma linha só', () => {
    const fixed = straighten(box([
      [[0, 0], [2000, 0]], [[2000, 60], [4000, 60]], [[4000, 60], [4000, 3000]], [[4000, 3000], [0, 3000]], [[0, 3000], [0, 0]]]))
    expect(fixed.walls[0].a[1]).toBe(fixed.walls[1].a[1])
  })

  it('degrau de verdade e chanfro continuam', () => {
    const plan = box([
      [[0, 0], [2000, 0]], [[2000, 0], [2000, 250]], [[2000, 250], [3400, 250]], [[3400, 250], [4000, 850]],
      [[4000, 850], [4000, 3000]], [[4000, 3000], [0, 3000]], [[0, 3000], [0, 0]]])
    expect(straighten(plan)).toEqual(plan)
  })

  it('a medida que a pessoa digitou continua valendo depois do ajuste', () => {
    const measured = addAllDimensions(drawnPlan())
    if (!measured.ok) throw new Error(measured.message)
    const straight = measured.project
    const { dimensions } = straight
    expect(looseEnds(straight)).not.toEqual([])
    expect(dimensions.length).toBeGreaterThan(4)
    const chosen = dimensions.find((d) => d.name.startsWith('Quarto 2'))!
    const values = { [chosen.name]: 2400 }
    const corrected = correctDimensions(straight, values)
    if (!corrected.ok) throw new Error(corrected.message)
    const finished = finishPlan(corrected.project, values)
    expect(measureDimension(finished, finished.dimensions.find((d) => d.name === chosen.name)!)).toBeCloseTo(2400, -1)
    expect(tilted(finished)).toEqual([])
    expect(looseEnds(finished)).toEqual([])
  })

  it('uma quina aberta por 15 cm deixa de impedir o 3D', () => {
    const open = box([[[0, 0], [4000, 0]], [[4000, 0], [4000, 3000]], [[4000, 3000], [0, 3000]], [[0, 3000], [0, 310]]])
    const small = { ...open, walls: open.walls.map((w) => (w.id === 'p4' ? { ...w, b: [0, 225] as Point } : w)) }
    expect(freeArea(small, [1500, 1500])).toBeNull()
    expect(freeArea(straighten(small), [1500, 1500])).not.toBeNull()
    // Um vão maior pode ser uma passagem: esse a pessoa resolve.
    expect(freeArea(straighten(open), [1500, 1500])).toBeNull()
  })

  it('a porta continua inteira na parede ajustada, e os móveis cabem', () => {
    const plan = singleRoom(3000, 3300, 'bedroom')
    const crooked = { ...plan, walls: plan.walls.map((w) => (w.id === 'baixo' ? { ...w, a: [40, 3500] as Point, b: [3200, 3390] as Point } : w)) }
    const fixed = straighten(crooked)
    expect(tilted(fixed)).toEqual([])
    expect(fixed.openings[0].width).toBeGreaterThanOrEqual(700)
    expect(furnitureProblems(furnish(fixed, arrange(fixed)).project).filter((p) => p.level === 'blocks')).toEqual([])
  })
})
