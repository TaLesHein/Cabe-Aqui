import type { Bounds } from '../model/geometry'

/** O projeto é em milímetros e a cena em metros. A conversão só acontece nesta pasta. */
export const toMeters = (mm: number) => mm / 1000

/** Aparelho de toque ou tela pequena: recebe sombras e resolução mais leves. */
export const isLightDevice =
  matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 600

export function centerInMeters(b: Bounds): [number, number] {
  return [toMeters((b.minX + b.maxX) / 2), toMeters((b.minY + b.maxY) / 2)]
}
