import { rescale } from '../model/editing'
import type { Point } from '../model/schema'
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
  | { kind: 'line'; line: Line | null; length: number | null }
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

/** Aplica a referência à leitura. O que já foi desenhado continua no mesmo lugar da foto e muda de tamanho real. */
export function applyReference(reading: Reading, reference: Reference, image: Size): Reading {
  const old = reading.anchors[2].plan
  let anchors: Reading['anchors']
  if (reference.kind === 'line') {
    if (!reference.line || reference.length === null) return reading
    anchors = frontal(image, reference.length / lineLength(image, reference.line))
  } else {
    const plan = rectangle(reference.width ?? REFERENCE_SIZE, reference.depth ?? REFERENCE_SIZE)
    anchors = anchorsOf(plan, reading.anchors.map((a) => a.image))
  }
  const [width, depth] = anchors[2].plan
  return { project: rescale(reading.project, width / old[0], depth / old[1]), anchors }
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
