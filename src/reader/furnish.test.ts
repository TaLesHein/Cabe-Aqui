import { describe, expect, it } from 'vitest'
import { furnitureProblems, furnitureFootprint } from '../model/furniture'
import { furnish } from '../model/arrange'
import { projectSchema, type Point, type Project } from '../model/schema'
import { layoutsOf } from '../model/settle'
import { readFurniture, upright } from './furnish'
import { applyReference } from './manual'
import type { Mask } from './mask'
import { placePieces } from './place'
import { readingSchema, type Reading } from './reading'

/** Quarto de 4 x 3 m, com porta embaixo e janela à direita. */
const T = 100
const project: Project = projectSchema.parse({
  version: 1, name: 'Teste', ceilingHeight: 2600,
  walls: [
    { id: 'cima', a: [0, 0], b: [4000, 0], thickness: T }, { id: 'direita', a: [4000, 0], b: [4000, 3000], thickness: T },
    { id: 'baixo', a: [4000, 3000], b: [0, 3000], thickness: T }, { id: 'esquerda', a: [0, 3000], b: [0, 0], thickness: T },
  ],
  dividers: [],
  openings: [
    { id: 'porta', type: 'door', wall: 'baixo', offset: 200, width: 800, height: 2100, sill: 0, hinge: 'start', opensTo: 'right', entrance: true },
    { id: 'janela', type: 'window', wall: 'direita', offset: 900, width: 1200, height: 1100, sill: 1000 },
  ],
  rooms: [{ id: 'comodo-1', type: 'office', name: 'Escritório', point: [2000, 1500] }],
  dimensions: [], furniture: [],
})
const plan: Point[] = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]
const reading: Reading = {
  project, anchors: plan.map((p, i) => ({ plan: p, image: ([[0, 0], [1, 0], [1, 1], [0, 1]] as Point[])[i] })),
}
const photo = { width: 400, height: 300, data: new Uint8ClampedArray(400 * 300 * 4).fill(255) }

type Drawn = [value: number, x0: number, y0: number, x1: number, y1: number]
/** Uma IA de mentira, que pinta os retângulos pedidos, em mm. */
const painter = (drawn: Drawn[]) => async ({ width, height }: { width: number; height: number }): Promise<Mask> => {
  const { scale, origin } = upright(photo, reading)!
  const data = new Uint8Array(width * height)
  for (const [value, x0, y0, x1, y1] of drawn) {
    for (let y = Math.round((y0 - origin[1]) / scale); y < (y1 - origin[1]) / scale; y++) {
      for (let x = Math.round((x0 - origin[0]) / scale); x < (x1 - origin[0]) / scale; x++) data[y * width + x] = value
    }
  }
  return { width, height, data }
}
const read = (...drawn: Drawn[]) => readFurniture(painter(drawn), photo, reading)
const BED: Drawn[] = [[1, 1300, 100, 2700, 2000], [2, 1300, 100, 2700, 550]]
const bounds = (r: Reading, name: string) => {
  const f = placePieces(r).find((x) => x.name === name)!
  const p = furnitureFootprint(f, r.project.walls.find((w) => w.id === f.wall)!)
  return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]
}

describe('móveis lidos da planta', () => {
  it('põe a cama no lugar do desenho, com a cabeceira nos travesseiros, e chama o cômodo de quarto', async () => {
    const r = readingSchema.parse(await read(...BED))
    const [bed] = placePieces(r)
    expect(bed).toMatchObject({ type: 'bed', name: 'Cama de casal', wall: 'cima', distance: 0, facing: 'away' })
    const [x0, y0, x1] = bounds(r, 'Cama de casal')
    expect(Math.abs(x0 - 1300)).toBeLessThan(40)
    expect(Math.abs(x1 - 2700)).toBeLessThan(40)
    expect(y0).toBe(T / 2)
    expect(r.project.rooms[0].type).toBe('bedroom')
  })

  it('segue a cabeceira mesmo quando ela não está na parede mais perto', async () => {
    const r = await read([1, 1300, 100, 2700, 2000], [2, 1300, 1550, 2700, 2000])
    expect(placePieces(r)[0].wall).toBe('baixo')
  })

  it('separa o guarda-roupa em L em dois, cada um na sua parede', async () => {
    const r = await read([4, 60, 60, 2000, 660], [4, 60, 660, 660, 2300])
    expect(placePieces(r).map((f) => [f.type, f.wall]).sort()).toEqual([['wardrobe', 'cima'], ['wardrobe', 'esquerda']])
  })

  it('parte a bancada comprida em volta do fogão e da cuba, sem deixar um em cima do outro', async () => {
    const r = await read([10, 60, 60, 3500, 660], [11, 700, 150, 1200, 550], [12, 2000, 100, 2550, 600])
    const items = placePieces(r)
    expect(items.map((f) => f.type).sort()).toEqual(['counter', 'counter', 'counter', 'sink-cabinet', 'stove'])
    const settled = furnish(r.project, layoutsOf({ ...r.project, furniture: items }))
    expect(settled.leftOut).toEqual([])
    expect(furnitureProblems(settled.project).filter((p) => p.message.includes('mesmo lugar'))).toEqual([])
  })

  it('não vira o fogão do canto para a bancada ao lado', async () => {
    const r = await read([12, 60, 60, 640, 650], [10, 660, 60, 2000, 650], [11, 1200, 200, 1500, 450])
    expect(placePieces(r).find((f) => f.type === 'stove')?.wall).toBe('cima')
  })

  it('vira a cadeira para a mesa', async () => {
    const r = await read([5, 1500, 1000, 2500, 1800], [6, 1050, 1200, 1480, 1630], [6, 2520, 1200, 2950, 1630])
    const chairs = placePieces(r).filter((f) => f.type === 'chair')
    // A da esquerda dá as costas para a parede da esquerda.
    expect(chairs.map((f) => f.wall).sort()).toEqual(['direita', 'esquerda'])
  })

  it('mantém o móvel no mesmo lugar da foto quando a escala muda', async () => {
    const r = await read([4, 60, 60, 2060, 600])
    const bigger = applyReference(r, { kind: 'line', line: [[0, 0.5], [1, 0.5]], length: 4400, fitted: true }, { width: 400, height: 300 })
    expect(bigger.pieces).toEqual(r.pieces)
    expect(placePieces(bigger)[0].width / placePieces(r)[0].width).toBeCloseTo(1.1, 2)
  })

  it('vira a porta que bateria num móvel', async () => {
    // A porta abre para dentro, com a dobradiça do lado do armário.
    const r = await read([4, 2100, 2100, 3000, 2940], ...BED.map(([v, a, , c]): Drawn => [v, a - 1240, v === 2 ? 60 : 60, c - 1240, v === 2 ? 500 : 1900]))
    const items = placePieces(r)
    expect(items.length).toBe(2)
    const { leftOut } = furnish(r.project, layoutsOf({ ...r.project, furniture: items }))
    expect(leftOut).toEqual([])
  })

  it('começa pela arrumação da planta e deixa as do site como alternativa', async () => {
    const r = await read(...BED)
    const [room] = layoutsOf({ ...r.project, furniture: placePieces(r) })
    expect(room.layouts[0].furniture.map((f) => f.id)).toEqual(['lido-1'])
    expect(room.layouts.length).toBeGreaterThan(1)
    expect(layoutsOf(r.project)[0].layouts).toEqual(room.layouts.slice(1))
  })

  it('não chama de banheiro um cômodo grande, nem toma a cuba por mesa', async () => {
    const r = await read([15, 60, 1200, 700, 1600], [10, 1000, 60, 2200, 600], [5, 1400, 150, 1800, 500])
    expect(r.project.rooms[0].type).toBe('office')
    expect(r.pieces!.map((p) => p.kind).sort()).toEqual(['counter', 'toilet'])
  })

  it('troca o banco comprido por uma cadeira para cada pessoa', async () => {
    const r = await read([5, 1200, 1000, 3000, 1800], [6, 1300, 1820, 2900, 2220])
    expect(r.pieces!.filter((p) => p.kind === 'chair').length).toBeGreaterThanOrEqual(3)
  })

  it('desfaz as trocas que o cômodo denuncia', () => {
    const inRoom = (type: 'bathroom' | 'living', kind: 'chair' | 'shower', [x0, y0, x1, y1]: number[]) => placePieces({
      project: { ...project, rooms: [{ ...project.rooms[0], type }] },
      anchors: reading.anchors,
      pieces: [{ kind, corners: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x / 4000, y / 3000]) as never }],
    }).map((f) => f.type)
    expect(inRoom('bathroom', 'chair', [1000, 60, 1400, 660])).toEqual(['toilet'])
    expect(inRoom('living', 'shower', [1400, 1000, 2700, 1800])).toEqual(['dining-table'])
  })

  it('não toma por cama uma mancha curta, nem por TV o trilho da janela', async () => {
    const r = await read([1, 1300, 100, 2200, 1300], [2, 1300, 100, 2200, 450], [8, 3860, 1000, 3950, 2000])
    expect(placePieces(r)).toEqual([])
  })

  it('não inventa móvel com mancha pequena', async () => {
    const r = await read([1, 1300, 1000, 1700, 1300], [12, 500, 500, 600, 600])
    expect(r.pieces).toEqual([])
  })
})
