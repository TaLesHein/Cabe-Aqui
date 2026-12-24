import { expect, it } from 'vitest'
import { projection } from './projection'
import type { Point } from './schema'

const plan: Point[] = [[0, 0], [7000, 0], [7000, 4000], [0, 4000]]

it('passa exatamente pelos quatro pontos de referência, mesmo com a foto torta', () => {
  const photo: Point[] = [[0.19, 0.1], [0.9, 0.12], [0.94, 0.86], [0.05, 0.78]]
  const project = projection(plan, photo)!
  plan.forEach((p, i) => project(p).forEach((v, k) => expect(v).toBeCloseTo(photo[i][k], 9)))
})

it('com a foto reta, o meio da planta cai no meio da foto', () => {
  const [x, y] = projection(plan, [[0, 0], [1, 0], [1, 1], [0, 1]])!([3500, 2000])
  expect(x).toBeCloseTo(0.5, 9)
  expect(y).toBeCloseTo(0.5, 9)
})

it('recusa pontos alinhados', () => {
  expect(projection([[0, 0], [1000, 0], [2000, 0], [3000, 0]], plan)).toBeNull()
})
