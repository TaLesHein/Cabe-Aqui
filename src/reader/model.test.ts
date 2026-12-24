import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import { planIssues } from '../model/editing'
import { projectBounds } from '../model/geometry'
import { projectSchema } from '../model/schema'
import { finishPlan } from '../model/straighten'
import { openModel } from './model'
import { fitted } from './pixels'
import { trace } from './trace'

/** Uma planta de imobiliária bem simples: paredes escuras, piso claro, vãos de porta e janelas com vidro. */
function drawPlan() {
  const project = projectSchema.parse(apartamento32)
  const { minX, minY, maxX, maxY } = projectBounds(project)
  const { width, height } = fitted(maxX - minX + 1600, maxY - minY + 1600)
  const scale = (maxX - minX + 1600) / width
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const fill = (x0: number, y0: number, x1: number, y1: number, color: number) => {
    const [l, t, r, b] = [x0 - minX, y0 - minY, x1 - minX, y1 - minY].map((v) => Math.round((v + 800) / scale))
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) data.fill(color, (y * width + x) * 4, (y * width + x) * 4 + 3)
  }
  for (const w of project.walls) {
    const h = w.thickness / 2
    fill(Math.min(w.a[0], w.b[0]) - h, Math.min(w.a[1], w.b[1]) - h, Math.max(w.a[0], w.b[0]) + h, Math.max(w.a[1], w.b[1]) + h, 55)
  }
  for (const o of project.openings) {
    const w = project.walls.find((x) => x.id === o.wall)!
    const isFlat = w.a[1] === w.b[1]
    const sign = Math.sign(isFlat ? w.b[0] - w.a[0] : w.b[1] - w.a[1])
    const start = (isFlat ? w.a[0] : w.a[1]) + sign * o.offset
    const [from, to] = [start, start + sign * o.width].sort((a, b) => a - b)
    const line = isFlat ? w.a[1] : w.a[0]
    const strip = (low: number, high: number, color: number) =>
      isFlat ? fill(from, line + low, to, line + high, color) : fill(line + low, from, line + high, to, color)
    strip(-w.thickness / 2, w.thickness / 2, 235)
    if (o.type !== 'door') {
      strip(-w.thickness / 2, -w.thickness / 2 + 20, 60)
      strip(-10, 10, 60)
      strip(w.thickness / 2 - 20, w.thickness / 2, 60)
    }
  }
  return { project, image: { width, height, data } }
}

it('a IA publicada lê uma planta e a planta lida gera o 3D', async () => {
  const wasm = readFileSync(createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'))
  const model = await openModel(new Uint8Array(readFileSync(new URL('./leitor.onnx', import.meta.url))), new Uint8Array(wasm).buffer)
  const { project, image } = drawPlan()
  const mask = await model(image)
  expect([mask.width, mask.height]).toEqual([image.width, image.height])
  const read = trace(mask)!.project
  const count = (p: typeof read, type: string) => p.openings.filter((o) => (o.type === 'door') === (type === 'door')).length
  expect(count(read, 'door')).toBe(count(project, 'door'))
  expect(count(read, 'window')).toBe(count(project, 'window'))
  expect(planIssues(finishPlan(read, {}))).toEqual([])
}, 60_000)
