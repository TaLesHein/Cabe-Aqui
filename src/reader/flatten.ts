import type { Point } from '../model/schema'
import { lyingDown, strokes, transpose, wallThickness, type Mask, type Stroke } from './mask'

/**
 * Desfaz a perspectiva da foto só com o que a IA pintou. Num apartamento, quase toda parede é paralela a uma
 * de duas direções. Na foto torta, as paralelas se encontram num ponto distante, o ponto de fuga; achados os
 * dois, sabe-se como a folha estava inclinada.
 */

/** Leva um ponto da planta endireitada, em pontos da imagem a partir do centro, para a foto. */
export type Unflatten = (point: Point) => Point

/** Giros testados, em graus. Além de 45°, o apartamento só trocaria largura por profundidade. */
const TURNS = [0, 5, -5, 10, -10, 15, -15, 20, -20, 25, -25, 30, -30, 35, -35, 40, -40, 45]
/** Foto quase reta fica como está, a não ser que outro giro seja claramente melhor. */
const CLEARLY_BETTER = 1.05
/** Segura a perspectiva quando há poucas paredes para medi-la. */
const CAUTION = 0.02
/** Traço que foge da direção das outras paredes, como o de um chanfro, não conta. Em radianos. */
const STRAY = 0.06
/**
 * Distância focal da câmera principal de um celular comum (26 mm num quadro de 36 mm), em meias larguras da foto.
 * Uma folha inclinada parece mais curta naquele lado, e é a lente que diz quanto. Numa imagem de frente não muda nada.
 */
const FOCAL = 26 / 18

const rotate = ([x, y]: Point, degrees: number): Point => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return [x * c - y * s, x * s + y * c]
}

/** Redesenha a imagem: cada ponto da nova busca o seu na antiga. */
export function warp(mask: Mask, width: number, height: number, source: (x: number, y: number) => Point): Mask {
  const data = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = source(x + 0.5, y + 0.5)
      if (u >= 0 && v >= 0 && u < mask.width && v < mask.height) data[y * width + x] = mask.data[Math.floor(v) * mask.width + Math.floor(u)]
    }
  }
  return { width, height, data }
}

function turned(mask: Mask, degrees: number): Mask {
  if (degrees === 0) return mask
  const size = Math.ceil(Math.hypot(mask.width, mask.height))
  return warp(mask, size, size, (x, y) => {
    const [u, v] = rotate([x - size / 2, y - size / 2], degrees)
    return [u + mask.width / 2, v + mask.height / 2]
  })
}

/** O giro em que mais pontos ficam em paredes deitadas ou em pé. */
function bestTurn(mask: Mask, thickness: number): number {
  let [best, score] = [0, 0]
  for (const degrees of TURNS) {
    const m = turned(mask, degrees)
    const count = [m, transpose(m)].reduce((sum, s) => sum + lyingDown(s, thickness * 1.6).data.reduce((n, v) => n + v, 0), 0)
    if (count > score * CLEARLY_BETTER) [best, score] = [degrees, count]
  }
  return best
}

/**
 * Ponto de fuga dos traços deitados, na forma (1, y, w): se w é zero, eles são paralelos e o ponto está no
 * infinito. Mínimos quadrados com o peso do comprimento, e uma segunda rodada sem os que destoam.
 */
function vanishing(lines: Stroke[]): { y: number; w: number } {
  let kept = lines
  let result = { y: 0, w: 0 }
  for (let round = 0; round < 2; round++) {
    let [yy, yw, ww, y1, w1, total] = [0, 0, 0, 0, 0, 0]
    for (const { from: [x0, y0], to: [x1, y1_] } of kept) {
      const length = Math.hypot(x1 - x0, y1_ - y0)
      // A reta que passa pelas duas pontas: a·x + b·y + c = 0.
      const [a, b, c] = [(y0 - y1_) / length, (x1 - x0) / length, (x0 * y1_ - x1 * y0) / length]
      yy += length * b * b
      yw += length * b * c
      ww += length * c * c
      y1 -= length * a * b
      w1 -= length * a * c
      total += length
    }
    if (total === 0) return result
    ww += total * CAUTION
    const determinant = yy * ww - yw * yw
    if (Math.abs(determinant) < 1e-9) return result
    result = { y: (y1 * ww - w1 * yw) / determinant, w: (yy * w1 - yw * y1) / determinant }
    kept = lines.filter(({ from, to }) => {
      const [mx, my] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
      const expected = Math.atan2(result.y - result.w * my, 1 - result.w * mx)
      return Math.abs(Math.atan2(to[1] - from[1], to[0] - from[0]) - expected) < STRAY
    })
  }
  return result
}

/** Como a folha estava inclinada na foto. Largura e profundidade ficam na mesma proporção. */
export function flatten(mask: Mask): Unflatten {
  const thickness = wallThickness(mask)
  const degrees = bestTurn(mask, thickness)
  const upright = turned(mask, degrees)
  const [cx, cy] = [upright.width / 2, upright.height / 2]
  // Em unidades de meia imagem, os números das contas ficam todos perto de 1.
  const unit = Math.max(cx, cy)
  const lines = (m: Mask, u: number, v: number) => strokes(m, thickness, true)
    .map((s): Stroke => ({ ...s, from: [(s.from[0] - u) / unit, (s.from[1] - v) / unit], to: [(s.to[0] - u) / unit, (s.to[1] - v) / unit] }))
  const across = vanishing(lines(upright, cx, cy))
  const down = vanishing(lines(transpose(upright), cy, cx))
  const [p, q] = [Math.hypot(1, across.y, FOCAL * across.w), Math.hypot(1, down.y, FOCAL * down.w)]
  return ([x, y]) => {
    const [a, b] = [x / unit / p, y / unit / q]
    const w = 1 + a * across.w + b * down.w
    const [u, v] = rotate([((a + b * down.y) / w) * unit, ((a * across.y + b) / w) * unit], degrees)
    return [u + mask.width / 2, v + mask.height / 2]
  }
}
