import { expect, it } from 'vitest'
import { projection } from '../model/projection'
import type { Point, Project } from '../model/schema'
import { drawnSmallPlan } from '../model/testPlans'
import { applyReference, blankReading, cornersProblem, moveDrawing, type Reference } from './manual'
import type { Reading } from './reading'

const image = { width: 1000, height: 1100 }
const corners = (width: number, depth: number, points: Point[]): Reading['anchors'] => {
  const plan: Point[] = [[0, 0], [width, 0], [width, depth], [0, depth]]
  return plan.map((p, i) => ({ plan: p, image: points[i] }))
}
const moved = (project: Project, by: number): Project => ({
  ...project,
  walls: project.walls.map((w) => ({ ...w, a: [w.a[0] + by, w.a[1] + by] as Point, b: [w.b[0] + by, w.b[1] + by] as Point })),
  dividers: project.dividers.map((w) => ({ ...w, a: [w.a[0] + by, w.a[1] + by] as Point, b: [w.b[0] + by, w.b[1] + by] as Point })),
  rooms: project.rooms.map((r) => ({ ...r, point: [r.point[0] + by, r.point[1] + by] as Point })),
})
/** A planta certa desenhada sobre uma foto de frente, em que cada ponto vale 10 mm. */
const right: Reading = { ...blankReading(image), project: moved(drawnSmallPlan(), 1000) }
const xs = right.project.walls.flatMap((w) => [w.a[0], w.b[0]])
const ys = right.project.walls.flatMap((w) => [w.a[1], w.b[1]])
const [left, end, top, bottom] = [Math.min(...xs) / 10000, Math.max(...xs) / 10000, Math.min(...ys) / 11000, Math.max(...ys) / 11000]
/** Os quatro pontos em volta do apartamento em L, como se ele fosse um cômodo de 10 × 10 m. */
const outline = corners(10000, 10000, [[left, top], [end, top], [end, bottom], [left, bottom - 0.14]])

const crooked = (project: Project) => Math.max(...project.walls.map((w) => {
  const [x, y] = [Math.abs(w.b[0] - w.a[0]), Math.abs(w.b[1] - w.a[1])]
  return (Math.atan2(Math.min(x, y), Math.max(x, y)) * 180) / Math.PI
}))

it('cantos em volta de um apartamento em L entortam a casa, e o site percebe', () => {
  const wrong = moveDrawing(right, outline)!
  expect(crooked(wrong.project)).toBeGreaterThan(crooked(right.project) + 5)
  expect(cornersProblem(image, wrong)).toBe('slanted')
  // O encaixe endireita os traços na planta, o que os deixa tortos na foto. O aviso não pode sumir por isso.
  expect(cornersProblem(image, { ...right, anchors: outline })).toBe('slanted')
  // Antes de desenhar, três lados retos e um torto já denunciam.
  expect(cornersProblem(image, { ...blankReading(image), anchors: outline })).toBe('slanted')
})

it('trocar os cantos por uma medida riscada desentorta a casa sem redesenhar', () => {
  const wrong = moveDrawing(right, outline)!
  const reference: Reference = { kind: 'line', line: [[0.2, 0.5], [0.6, 0.5]], length: 4000 }
  const fixed = applyReference(wrong, reference, image).project
  fixed.walls.forEach((w, i) => {
    const before = right.project.walls[i]
    for (const end of ['a', 'b'] as const) {
      expect(Math.hypot(w[end][0] - before[end][0], w[end][1] - before[end][1])).toBeLessThan(5)
    }
  })
  fixed.openings.forEach((o, i) => {
    expect(Math.abs(o.offset - right.project.openings[i].offset)).toBeLessThan(10)
    expect(Math.abs(o.width - right.project.openings[i].width)).toBeLessThan(10)
  })
})

it('mexer nos pontos depois de desenhar mantém o desenho sobre a foto', () => {
  const next = moveDrawing(right, outline)!
  const [before, after] = [right, next].map((r) => projection(r.anchors.map((a) => a.plan), r.anchors.map((a) => a.image))!)
  next.project.walls.forEach((w, i) => {
    const [p, q] = [before(right.project.walls[i].a), after(w.a)]
    expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(0.001)
  })
})

it('foto torta de verdade, com os cantos certos, não recebe aviso', () => {
  const tilted: Reading = { project: right.project, anchors: corners(10000, 11000, [[0.1, 0.12], [0.93, 0.04], [0.86, 0.97], [0.16, 0.86]]) }
  expect(cornersProblem(image, tilted)).toBeNull()
})

it('num cômodo visto de frente, as medidas têm de combinar com a foto', () => {
  const square: Point[] = [[0.1, 0.1], [0.5, 0.1], [0.5, 0.4], [0.1, 0.4]]
  const reading = (width: number, depth: number) => ({ ...blankReading(image), anchors: corners(width, depth, square) })
  expect(cornersProblem(image, reading(4000, 3300))).toBeNull()
  expect(cornersProblem(image, reading(4000, 4000))).toBe('stretched')
})

it('numa foto torta lida pela IA, o risco só muda o tamanho e mantém a perspectiva', () => {
  // A planta certa vista de lado: os cantos dela formam um trapézio na foto.
  const read = { ...right, anchors: corners(10000, 11000, [[0.1, 0.12], [0.88, 0.05], [0.95, 0.9], [0.04, 0.84]]) }
  const toPhoto = projection(read.anchors.map((a) => a.plan), read.anchors.map((a) => a.image))!
  // Risco de 4 m na planta provisória, em que a pessoa leu 3 m, com a mão um pouco torta.
  const line: [Point, Point] = [toPhoto([3000, 4000]), toPhoto([7000, 4250])]
  const next = applyReference(read, { kind: 'line', line, length: 3000, fitted: true }, image)
  const after = projection(next.anchors.map((a) => a.plan), next.anchors.map((a) => a.image))!
  next.project.walls.forEach((w, i) => {
    const before = read.project.walls[i]
    expect(w.a[0] / before.a[0]).toBeCloseTo(0.75, 2)
    const [p, q] = [toPhoto(before.b), after(w.b)]
    expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(0.001)
  })
  expect(crooked(next.project)).toBeCloseTo(crooked(read.project), 1)
})
