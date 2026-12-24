import type { Point } from '../model/schema'

/** O que a IA diz de cada ponto da imagem. Os números são os mesmos de `ia/gerador.py`. */
export const [NOTHING, WALL, DOOR, WINDOW] = [0, 1, 2, 3]

/** A imagem pintada pela IA: um número por ponto, linha a linha. */
export type Mask = { width: number; height: number; data: Uint8Array }

/** Trecho reto de parede, deitado, em pontos da imagem: vai de `from` a `to` e pode subir ou descer um pouco. */
export type Stroke = { from: Point; to: Point; thickness: number }

/** A mesma imagem com linhas e colunas trocadas: assim, achar parede em pé é achar parede deitada. */
export function transpose({ width, height, data }: Mask): Mask {
  const turned = new Uint8Array(data.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) turned[x * height + y] = data[y * width + x]
  return { width: height, height: width, data: turned }
}

/** Numera as manchas: pontos vizinhos que não são vazios têm o mesmo número, a partir de 1. */
export function blobs({ width, height, data }: Mask): { label: Int32Array; sizes: number[] } {
  const label = new Int32Array(data.length)
  const sizes = [0]
  const stack: number[] = []
  for (let start = 0; start < data.length; start++) {
    if (!data[start] || label[start]) continue
    const id = sizes.length
    let size = 0
    label[start] = id
    stack.push(start)
    while (stack.length > 0) {
      const i = stack.pop()!
      const [x, y] = [i % width, Math.floor(i / width)]
      size++
      for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) {
        for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
          const j = v * width + u
          if (data[j] && !label[j]) {
            label[j] = id
            stack.push(j)
          }
        }
      }
    }
    sizes.push(size)
  }
  return { label, sizes }
}

/** Uma mancha solta só fica se tiver pelo menos esta parte do tamanho da maior. */
const WORTH_KEEPING = 0.12

/** Só o apartamento: tira manchas pequenas e soltas, como o teclado que apareceu no canto da foto. */
export function mainBlob(mask: Mask): Mask {
  const { label, sizes } = blobs(mask)
  const least = Math.max(...sizes) * WORTH_KEEPING
  return { ...mask, data: mask.data.map((v, i) => (sizes[label[i]] >= least ? v : NOTHING)) }
}

/** Comprimento da faixa contínua, na horizontal, em que cada ponto está. */
function runLengths({ width, height, data }: Mask): Int32Array {
  const runs = new Int32Array(data.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width;) {
      const start = x
      while (x < width && data[y * width + x]) x++
      runs.fill(x - start, y * width + start, y * width + x)
      if (x === start) x++
    }
  }
  return runs
}

/** Espessura típica das paredes, em pontos: a menor das duas faixas que passam por cada ponto pintado. */
export function wallThickness(mask: Mask): number {
  const across = runLengths(mask)
  const down = transposeRuns(runLengths(transpose(mask)), mask)
  const values = [...mask.data.keys()].filter((i) => mask.data[i]).map((i) => Math.min(across[i], down[i])).sort((a, b) => a - b)
  return values[values.length >> 1] ?? 0
}

function transposeRuns(runs: Int32Array, { width, height }: Mask): Int32Array {
  const back = new Int32Array(runs.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) back[y * width + x] = runs[x * height + y]
  return back
}

/** Uma parede deitada tem faixas pelo menos este tanto de vezes maiores que a espessura. */
const ELONGATED = 2.5
/** Falha na pintura, em espessuras de parede, que não separa uma parede em duas. */
const HOLE = 0.8

/** Pontos que fazem parte de alguma parede deitada. Uma parede em pé só tem faixas curtas e fica de fora. */
export function lyingDown({ width, height, data }: Mask, thickness: number): Mask {
  const result = new Uint8Array(data.length)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (!data[row + x]) continue
      let end = x
      for (let u = x + 1; u < width && u - end <= thickness * HOLE + 1; u++) if (data[row + u]) end = u
      if (end - x + 1 >= thickness * ELONGATED) result.fill(1, row + x, row + end + 1)
      x = end
    }
  }
  return { width, height, data: result }
}

/** Ponto médio e altura de uma mancha em cada coluna. */
type Slice = { x: number; y: number; size: number }

function lineFit(slices: Slice[], sloped: boolean): (x: number) => number {
  const n = slices.length
  const mx = slices.reduce((s, p) => s + p.x, 0) / n
  const my = slices.reduce((s, p) => s + p.y, 0) / n
  const spread = slices.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  const slope = sloped && spread > 0 ? slices.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / spread : 0
  return (x) => my + slope * (x - mx)
}

/** Corta a sequência onde ela mais foge da reta, até cada pedaço ser reto. */
function split(slices: Slice[], thickness: number, sloped: boolean): Stroke[] {
  if (slices.length < thickness * ELONGATED) return []
  const line = lineFit(slices, sloped)
  let [worst, cut] = [0, 0]
  slices.forEach((s, i) => {
    const off = Math.abs(s.y - line(s.x))
    if (off > worst) [worst, cut] = [off, i]
  })
  if (worst > Math.max(1.5, thickness * 0.6) && slices.length > thickness * ELONGATED * 2) {
    // Um degrau tem o erro maior bem na beira dele; perto da ponta, corta-se no meio.
    const margin = Math.ceil(thickness * ELONGATED)
    const at = Math.max(margin, Math.min(slices.length - margin, biggestStep(slices, thickness) ?? cut))
    return [...split(slices.slice(0, at), thickness, sloped), ...split(slices.slice(at), thickness, sloped)]
  }
  const [first, last] = [slices[0].x, slices[slices.length - 1].x + 1]
  const sizes = slices.map((s) => s.size).sort((a, b) => a - b)
  return [{ from: [first, line(first)], to: [last, line(last)], thickness: sizes[sizes.length >> 1] }]
}

/** Coluna em que a parede pula de altura de uma vez, se houver. */
function biggestStep(slices: Slice[], thickness: number): number | null {
  const reach = Math.max(2, Math.round(thickness / 2))
  let [best, at]: [number, number | null] = [thickness * 0.5, null]
  for (let i = reach; i < slices.length - reach; i++) {
    const jump = Math.abs(slices[i + reach].y - slices[i - reach].y)
    if (jump > best) [best, at] = [jump, i]
  }
  return at
}

/** As paredes deitadas, como traços. Com `sloped`, um traço pode ser um pouco inclinado. */
export function strokes(mask: Mask, thickness: number, sloped: boolean): Stroke[] {
  const long = lyingDown(mask, thickness)
  const { label, sizes } = blobs(long)
  const columns = sizes.map(() => new Map<number, { sum: number; size: number }>())
  for (let i = 0; i < label.length; i++) {
    if (!label[i]) continue
    const [x, y] = [i % mask.width, Math.floor(i / mask.width)]
    const column = columns[label[i]].get(x)
    if (column) {
      column.sum += y
      column.size++
    } else columns[label[i]].set(x, { sum: y, size: 1 })
  }
  return columns.slice(1).flatMap((c) => {
    const slices = [...c].map(([x, { sum, size }]) => ({ x, y: sum / size + 0.5, size })).sort((a, b) => a.x - b.x)
    return split(slices, thickness, sloped)
  })
}
