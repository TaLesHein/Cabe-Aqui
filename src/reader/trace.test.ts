import { describe, expect, it } from 'vitest'
import apartamento32 from '../data/apartamento-32m2.json'
import apartamento38 from '../data/apartamento-38m2.json'
import { looseEnds, planIssues } from '../model/editing'
import { direction, freeArea, polygonArea, projectBounds } from '../model/geometry'
import { projection, unprojection } from '../model/projection'
import { projectSchema, type Point, type Project } from '../model/schema'
import { finishPlan } from '../model/straighten'
import { warp } from './flatten'
import { DOOR, mainBlob, WALL, WINDOW, type Mask } from './mask'
import { readingSchema, type Reading } from './reading'
import { trace } from './trace'

const SIZE = { width: 512, height: 420 }

/** Pinta a planta como a IA pintaria, vista pela câmera descrita pelos quatro cantos. */
function paint(project: Project, corners: Point[]): Mask {
  const { minX, minY, maxX, maxY } = projectBounds(project)
  const plan: Point[] = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
  const back = unprojection(plan, corners)!
  const boxes = project.walls.map((w) => ({
    w, dir: direction(w.a, w.b), length: Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]),
    openings: project.openings.filter((o) => o.wall === w.id),
  }))
  const data = new Uint8Array(SIZE.width * SIZE.height)
  data.forEach((_, i) => {
    const [x, y] = back([((i % SIZE.width) + 0.5) / SIZE.width, (Math.floor(i / SIZE.width) + 0.5) / SIZE.height])
    for (const { w, dir, length, openings } of boxes) {
      const [dx, dy] = [x - w.a[0], y - w.a[1]]
      const along = dx * dir[0] + dy * dir[1]
      const half = w.thickness / 2
      if (Math.abs(dx * dir[1] - dy * dir[0]) > half || along < -half || along > length + half) continue
      const opening = openings.find((o) => along > o.offset && along < o.offset + o.width)
      data[i] = opening ? (opening.type === 'door' ? DOOR : WINDOW) : Math.max(data[i], WALL)
    }
  })
  return { ...SIZE, data }
}

/** Falhas e sujeira como as da pintura de verdade: pontos perdidos e uma mancha fora da planta. */
function dirty(mask: Mask): Mask {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const data = mask.data.map((v) => (v && random() < 0.05 ? 0 : v))
  for (let y = 400; y < 415; y++) data.fill(WALL, y * mask.width + 3, y * mask.width + 25)
  return { ...mask, data }
}

const plans = [['32', projectSchema.parse(apartamento32)], ['38', projectSchema.parse(apartamento38)]] as const
const photos: [string, Point[]][] = [
  ['de frente', [[0.15, 0.15], [0.85, 0.15], [0.85, 0.8], [0.15, 0.8]]],
  ['girada e de lado', [[0.13, 0.2], [0.83, 0.12], [0.9, 0.82], [0.1, 0.76]]],
  ['de cabeça para baixo', [[0.86, 0.83], [0.14, 0.8], [0.17, 0.14], [0.84, 0.17]]],
]

/** Área livre dos cômodos, da maior para a menor, como parte da área toda: não depende da escala. */
const shares = (project: Project) => {
  const areas = new Map<string, number>()
  for (const { point } of project.rooms) {
    const area = freeArea(project, point)!
    areas.set(JSON.stringify(area[0][0].map(Math.round)), area.reduce((sum, p) => sum + polygonArea(p), 0))
  }
  const sizes = [...areas.values()].sort((a, b) => b - a)
  const total = sizes.reduce((a, b) => a + b, 0)
  return sizes.map((s) => s / total)
}

const onPhoto = ({ project, anchors }: Reading, id: string): Point => {
  const o = project.openings.find((x) => x.id === id)!
  const w = project.walls.find((x) => x.id === o.wall)!
  const dir = direction(w.a, w.b)
  const middle = o.offset + o.width / 2
  return projection(anchors.map((a) => a.plan), anchors.map((a) => a.image))!([w.a[0] + dir[0] * middle, w.a[1] + dir[1] * middle])
}

describe.each(plans)('planta de %s m²', (_, project) => {
  it.each(photos)('pintada numa foto %s vira a mesma planta', (_, corners) => {
    const reading = trace(dirty(paint(project, corners)))!
    readingSchema.parse(reading)
    const read = reading.project
    expect(planIssues(finishPlan(read, {}))).toEqual([])
    // Paredes retas, mesmo com a foto torta.
    expect(read.walls.every((w) => w.a[0] === w.b[0] || w.a[1] === w.b[1])).toBe(true)

    // Portas e janelas: as mesmas, no mesmo lugar da foto.
    const count = (p: Project, type: string) => p.openings.filter((o) => (o.type === 'door') === (type === 'door')).length
    expect(count(read, 'door')).toBe(count(project, 'door'))
    expect(count(read, 'window')).toBe(count(project, 'window'))
    const { minX, minY, maxX, maxY } = projectBounds(project)
    const plan: Point[] = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
    const original: Reading = { project, anchors: plan.map((p, i) => ({ plan: p, image: corners[i] })) }
    const places = read.openings.map((o) => onPhoto(reading, o.id))
    for (const o of project.openings) {
      const [x, y] = onPhoto(original, o.id)
      expect(Math.min(...places.map(([u, v]) => Math.hypot(u - x, v - y)))).toBeLessThan(0.02)
    }
    const entrance = (r: Reading) => onPhoto(r, r.project.openings.find((o) => o.type === 'door' && o.entrance)!.id)
    const [e, f] = [entrance(original), entrance(reading)]
    expect(Math.hypot(e[0] - f[0], e[1] - f[1])).toBeLessThan(0.02)

    // A soleira entre cozinha e serviço não é parede, então a pintura não a mostra.
    // Os cômodos ocupam a mesma parte da área que na planta certa.
    const [want, got] = [shares({ ...project, dividers: [] }), shares(read)]
    expect(got.length).toBe(want.length)
    want.forEach((s, i) => expect(Math.abs(got[i] - s)).toBeLessThan(0.02))
  }, 30_000)
})

it('reconhece a varanda e a porta de vidro que leva a ela', () => {
  const { project } = trace(paint(plans[1][1], photos[0][1]))!
  expect(project.rooms.filter((r) => r.type === 'balcony')).toHaveLength(1)
  expect(project.openings.filter((o) => o.type === 'sliding-door')).toHaveLength(1)
})

it('terraço maior que o quarto, com guarda-corpo em parte de uma parede comprida', () => {
  const data = new Uint8Array(400 * 300)
  const box = (x0: number, y0: number, x1: number, y1: number, kind = WALL) => {
    for (let y = y0; y < y1; y++) data.fill(kind, y * 400 + x0, y * 400 + x1)
  }
  box(20, 20, 380, 28)
  box(20, 20, 28, 280)
  box(372, 20, 380, 280)
  box(20, 272, 380, 280)
  box(20, 166, 380, 174)
  box(246, 20, 254, 174)
  box(20, 60, 28, 105, DOOR)
  box(246, 60, 254, 105, DOOR)
  box(80, 166, 190, 174, DOOR) // larga demais para ser de abrir
  box(275, 166, 355, 174, DOOR)
  box(28, 272, 372, 280, WINDOW)
  box(372, 174, 380, 272, WINDOW) // a mesma parede continua cheia no quarto
  const { project } = trace({ width: 400, height: 300, data })!
  expect(project.rooms.map((r) => r.type).sort()).toEqual(['balcony', 'bedroom', 'living'])
  expect(project.openings.map((o) => o.type).sort()).toEqual(['door', 'door', 'sliding-door', 'sliding-door'])
  const low = project.walls.filter((w) => w.height !== undefined)
  expect(low.map((w) => w.height)).toEqual([1100, 1100])
  // O quarto e o lado esquerdo do terraço continuam com parede até o teto.
  const balcony = project.rooms.find((r) => r.type === 'balcony')!.point
  expect(low.every((w) => w.a[1] > balcony[1] - 2000 && w.b[1] > balcony[1] - 2000)).toBe(true)
  expect(looseEnds(project)).toEqual([])
  expect(planIssues(finishPlan(project, {}))).toEqual([])
})

it('conserta sobra na quina, divisória que não alcança a parede e buraco na parede de fora', () => {
  const data = new Uint8Array(300 * 260)
  const box = (x0: number, y0: number, x1: number, y1: number, kind = WALL) => {
    for (let y = y0; y < y1; y++) data.fill(kind, y * 300 + x0, y * 300 + x1)
  }
  box(20, 20, 280, 28)
  box(20, 20, 28, 243) // passa 15 pontos da quina de baixo
  box(272, 20, 280, 228)
  box(20, 220, 120, 228)
  box(170, 220, 280, 228) // faltam 50 pontos na parede de fora
  box(140, 20, 148, 202) // para 18 pontos antes da parede de baixo
  box(140, 80, 148, 125, DOOR)
  box(272, 60, 280, 110, DOOR)
  box(20, 100, 28, 160, WINDOW)
  const { project } = trace({ width: 300, height: 260, data })!
  expect(project.walls).toHaveLength(5)
  expect(looseEnds(project)).toEqual([])
  expect(project.rooms).toHaveLength(2)
  expect(planIssues(project)).toEqual([])
})

it('descarta o que está solto da planta', () => {
  const clean = paint(plans[0][1], photos[0][1])
  expect(mainBlob(dirty(clean)).data[405 * SIZE.width + 10]).toBe(0)
})

it('imagem sem planta não vira planta nenhuma', () => {
  const empty: Mask = { width: 60, height: 60, data: new Uint8Array(3600) }
  expect(trace(empty)).toBeNull()
  expect(trace(warp({ ...empty, data: empty.data.map((_, i) => (i % 60 < 30 && i < 1200 ? WALL : 0)) }, 60, 60, (x, y) => [x, y]))).toBeNull()
})

describe('o que a pintura deixa pela metade', () => {
  const drawn = (boxes: [x0: number, y0: number, x1: number, y1: number, kind?: number][]) => {
    const data = new Uint8Array(400 * 340)
    for (const [x0, y0, x1, y1, kind = WALL] of boxes) for (let y = y0; y < y1; y++) data.fill(kind, y * 400 + x0, y * 400 + x1)
    return trace({ width: 400, height: 340, data })!.project
  }
  /** Sala grande em cima e um terraço de 60 pontos embaixo, com guarda-corpo de vidro até `glassEnd`. */
  const withTerrace = (glassEnd: number, sideEnd: number) => drawn([
    [20, 20, 380, 28], [20, 20, 28, 308], [372, 20, 380, sideEnd], [20, 240, 380, 248], [100, 240, 220, 248, WINDOW],
    [250, 20, 258, 248], [250, 100, 258, 145, DOOR], [20, 300, glassEnd, 308, WINDOW],
    [60, 20, 110, 28, WINDOW],
  ])

  it('fecha a quina do terraço que não foi pintada', () => {
    const project = withTerrace(330, 248)
    expect(looseEnds(project)).toEqual([])
    expect(project.rooms.map((r) => r.type)).toContain('balcony')
    expect(project.rooms).toHaveLength(3)
  })

  it('usa como entrada o vão com largura de porta que liga a sala a fora', () => {
    const entrance = withTerrace(380, 308).openings.filter((o) => o.type === 'door' && o.entrance)
    expect(entrance).toHaveLength(1)
    expect(entrance[0].width).toBeGreaterThan(700)
  })

  it('não repete a parede pintada em dobro', () => {
    const boxes: Parameters<typeof drawn>[0] = [
      [20, 20, 380, 28], [20, 20, 28, 308], [372, 20, 380, 308], [20, 300, 380, 308], [200, 20, 208, 308], [200, 100, 208, 145, DOOR],
      [60, 20, 105, 28, DOOR],
    ]
    expect(drawn([...boxes, [20, 288, 90, 293]]).walls).toHaveLength(drawn(boxes).walls.length)
  })
})
