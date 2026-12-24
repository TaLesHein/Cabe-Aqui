import { redraw } from '../model/editing'
import { projection, unprojection } from '../model/projection'
import type { Point, Project } from '../model/schema'
import type { PlanImage } from './image'
import type { Reading } from './reading'

type Size = Pick<PlanImage, 'width' | 'height'>
/** Risco sobre uma medida escrita na planta. Pontas em fração da largura e da altura da foto. */
export type Line = [Point, Point]
/**
 * De onde vem a escala da foto. O normal é um risco só; os quatro cantos de um cômodo servem
 * para foto tirada de lado, em que um risco não corrige a perspectiva. Medidas em mm; null antes de digitar.
 */
export type Reference =
  | {
      kind: 'line'
      line: Line | null
      length: number | null
      /** A IA já descobriu a inclinação da foto: o risco só dá o tamanho. */
      fitted?: boolean
    }
  | { kind: 'corners'; width: number | null; depth: number | null }

/** Tamanho provisório da referência, até a pessoa digitar o verdadeiro. */
const REFERENCE_SIZE = 3000
/** Inclinação, em graus, que ainda é tremor da mão num risco deitado ou em pé. */
const STRAIGHT = 8

export const isScaled = (r: Reference) =>
  r.kind === 'line' ? r.line !== null && r.length !== null : r.width !== null && r.depth !== null

/** Cantos de um retângulo na planta, no sentido horário a partir do de cima à esquerda. */
const rectangle = (width: number, depth: number): Point[] => [[0, 0], [width, 0], [width, depth], [0, depth]]
const anchorsOf = (plan: Point[], image: Point[]) => plan.map((p, i) => ({ plan: p, image: image[i] }))

/** Foto de frente: os cantos dela são um retângulo na planta, com o mesmo tamanho de pixel nas duas direções. */
const frontal = ({ width, height }: Size, mmPerPixel: number) =>
  anchorsOf(rectangle(width * mmPerPixel, height * mmPerPixel), rectangle(1, 1))

/** Quadrado no meio da foto, de onde a pessoa leva os quatro pontos até os cantos do cômodo. */
export function middleSquare({ width, height }: Size): Reading['anchors'] {
  const side = Math.min(width, height) * 0.35
  const [u, v] = [side / width / 2, side / height / 2]
  return anchorsOf(rectangle(REFERENCE_SIZE, REFERENCE_SIZE),
    [[0.5 - u, 0.5 - v], [0.5 + u, 0.5 - v], [0.5 + u, 0.5 + v], [0.5 - u, 0.5 + v]])
}

const inPixels = ({ width, height }: Size, [a, b]: Line): Point => [(b[0] - a[0]) * width, (b[1] - a[1]) * height]
export const lineLength = (image: Size, line: Line) => Math.hypot(...inPixels(image, line))

/** Endireita o risco quase deitado ou quase em pé: as cotas de uma planta são sempre assim. */
export function straightLine(image: Size, line: Line): Line {
  const [dx, dy] = inPixels(image, line).map(Math.abs)
  const limit = Math.tan((STRAIGHT * Math.PI) / 180)
  const [a, b] = line
  if (dy <= dx * limit) return [a, [b[0], a[1]]]
  return dx <= dy * limit ? [a, [a[0], b[1]]] : line
}

/** Comprimento do risco na planta. Quase paralelo às paredes, conta só o que andou ao longo delas: a cota é assim. */
function lengthOnPlan(anchors: Reading['anchors'], line: Line): number | null {
  const toPlan = unprojection(anchors.map((a) => a.plan), anchors.map((a) => a.image))
  if (!toPlan) return null
  const [a, b] = line.map(toPlan)
  const [dx, dy] = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
  return Math.min(dx, dy) <= Math.max(dx, dy) * Math.tan((STRAIGHT * Math.PI) / 180) ? Math.max(dx, dy) : Math.hypot(dx, dy)
}

/** Aplica a referência à leitura. O que já foi desenhado continua no mesmo lugar da foto e muda de tamanho real. */
export function applyReference(reading: Reading, reference: Reference, image: Size): Reading {
  let anchors: Reading['anchors']
  if (reference.kind === 'line') {
    if (!reference.line || reference.length === null) return reading
    if (reference.fitted) {
      const drawn = lengthOnPlan(reading.anchors, reference.line)
      if (!drawn) return reading
      const scale = reference.length / drawn
      anchors = reading.anchors.map((a) => ({ ...a, plan: [a.plan[0] * scale, a.plan[1] * scale] as Point }))
    } else anchors = frontal(image, reference.length / lineLength(image, reference.line))
  } else {
    const plan = rectangle(reference.width ?? REFERENCE_SIZE, reference.depth ?? REFERENCE_SIZE)
    anchors = anchorsOf(plan, reading.anchors.map((a) => a.image))
  }
  return moveDrawing(reading, anchors) ?? reading
}

/** Troca a escala sem tirar o desenho de cima da foto: cada ponto vai à foto pela escala antiga e volta pela nova. */
export function moveDrawing(reading: Reading, anchors: Reading['anchors']): Reading | null {
  const { project, anchors: old } = reading
  const toPhoto = projection(old.map((a) => a.plan), old.map((a) => a.image))
  const toPlan = unprojection(anchors.map((a) => a.plan), anchors.map((a) => a.image))
  const moved = toPhoto && toPlan && redraw(project, (p) => toPlan(toPhoto(p)))
  return moved && { ...reading, project: moved, anchors }
}

/** Inclinação, em graus, em relação ao deitado ou ao em pé, o que estiver mais perto. */
const tiltOf = (x: number, y: number) => (Math.atan2(Math.min(Math.abs(x), Math.abs(y)), Math.max(Math.abs(x), Math.abs(y))) * 180) / Math.PI
const LEVEL = 3
const SLANTED = 4
/** Parte das paredes que precisa estar reta na foto para ela ser considerada de frente. */
const MOSTLY = 0.8
const MAX_STRETCH = 1.08

/**
 * Os quatro cantos só servem se forem de um retângulo de verdade. Marcados em volta de um apartamento
 * em L, por exemplo, entortam a casa inteira. Dá para perceber porque a foto está de frente e eles, não.
 */
export function cornersProblem(image: Size, { project, anchors }: Reading): 'slanted' | 'stretched' | null {
  const corners = anchors.map((a): Point => [a.image[0] * image.width, a.image[1] * image.height])
  const sides = corners.map((p, i): Point => [corners[(i + 1) % 4][0] - p[0], corners[(i + 1) % 4][1] - p[1]])
  const level = sides.filter((s) => tiltOf(...s) <= LEVEL).length
  if (level === 4) {
    const [width, depth] = anchors[2].plan
    const ratio = width / Math.hypot(...sides[0]) / (depth / Math.hypot(...sides[1]))
    return Math.max(ratio, 1 / ratio) > MAX_STRETCH ? 'stretched' : null
  }
  // Parede reta na foto prova que ela está de frente. Parede torta não prova o contrário: com os cantos
  // errados, o próprio encaixe do desenho puxa os traços para a inclinação deles.
  const isFrontal = level === 3 || (project.walls.length > 2 && wallsAreLevel(image, project, anchors))
  return isFrontal && sides.some((s) => tiltOf(...s) > SLANTED) ? 'slanted' : null
}

function wallsAreLevel({ width, height }: Size, { walls }: Project, anchors: Reading['anchors']): boolean {
  const toPhoto = projection(anchors.map((a) => a.plan), anchors.map((a) => a.image))
  if (!toPhoto) return false
  let [level, total] = [0, 0]
  for (const { a, b } of walls) {
    const [p, q] = [toPhoto(a), toPhoto(b)]
    const [x, y] = [(q[0] - p[0]) * width, (q[1] - p[1]) * height]
    const length = Math.hypot(x, y)
    total += length
    if (tiltOf(x, y) <= LEVEL) level += length
  }
  return level >= total * MOSTLY
}

/** Planta ainda vazia sobre a foto, para a pessoa desenhar por cima. Tem o mesmo formato de uma leitura. */
export function blankReading(image: Size): Reading {
  return {
    project: {
      version: 1, name: 'Meu apartamento', ceilingHeight: 2600,
      walls: [], dividers: [], openings: [], rooms: [], dimensions: [], furniture: [],
    },
    anchors: frontal(image, 10),
  }
}
