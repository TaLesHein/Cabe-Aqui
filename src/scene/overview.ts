import * as THREE from 'three'
import type { Bounds } from '../model/geometry'
import { centerInMeters, toMeters } from './units'

const FOV = 45
/**
 * Enquadramento dos simuladores originais, para um apartamento de 6,75 m:
 * câmera 6,9 m acima do topo das paredes e 6,35 m para trás do centro.
 */
const REFERENCE_SIZE = 6.75
const ABOVE_WALLS = 6.9
const BEHIND_CENTER = 6.35
/** Num cômodo só, a câmera não desce além disto, para as paredes caberem na tela. */
const MIN_HEIGHT_SCALE = 0.85
/** Fração da meia largura da tela que o apartamento pode ocupar. */
const SCREEN_MARGIN = 0.94
const MAX_FIT = 2.5

export type Overview = {
  position: THREE.Vector3
  target: THREE.Vector3
  quaternion: THREE.Quaternion
  fov: number
}

export function overviewFor(bounds: Bounds, wallHeight: number, width: number, height: number): Overview {
  const [cx, cz] = centerInMeters(bounds)
  const size = toMeters(Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY))
  const scale = size / REFERENCE_SIZE
  const target = new THREE.Vector3(cx, 0, cz)
  const above = ABOVE_WALLS * Math.max(MIN_HEIGHT_SCALE, scale)
  const front = [bounds.minX, bounds.maxX].map(
    (x) => new THREE.Vector3(toMeters(x), wallHeight, toMeters(bounds.maxY)),
  )

  // Em tela estreita, afasta a câmera até as paredes da frente caberem na largura.
  const camera = new THREE.PerspectiveCamera(FOV * (width < height ? 1.5 : 1), width / height)
  for (let fit = 1; fit < MAX_FIT; fit += 0.05) {
    camera.position.set(cx, wallHeight + above * fit, cz + BEHIND_CENTER * scale * fit)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    if (front.every((p) => Math.abs(p.clone().project(camera).x) < SCREEN_MARGIN)) break
  }
  return { position: camera.position, target, quaternion: camera.quaternion, fov: camera.fov }
}
