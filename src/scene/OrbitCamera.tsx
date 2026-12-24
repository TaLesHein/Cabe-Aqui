import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Bounds } from '../model/geometry'
import { useViewer } from '../store'
import { centerInMeters, toMeters } from './units'

const FOV = 45
const TRANSITION_SECONDS = 1.3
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

const fovFor = (portrait: boolean) => FOV * (portrait ? 1.5 : 1)
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

type Transition = {
  time: number
  fromPosition: THREE.Vector3
  fromTarget: THREE.Vector3
}

export function OrbitCamera({ bounds, wallHeight }: { bounds: Bounds; wallHeight: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const canvas = useThree((s) => s.gl.domElement)
  const portrait = useThree((s) => s.size.width < s.size.height)
  const getState = useThree((s) => s.get)
  const overviewRequest = useViewer((s) => s.overviewRequest)
  const controls = useRef<OrbitControls | null>(null)
  const transition = useRef<Transition | null>(null)
  const handledRequest = useRef(overviewRequest)

  const overview = useMemo(() => {
    const [cx, cz] = centerInMeters(bounds)
    const size = toMeters(Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY))
    const scale = size / REFERENCE_SIZE
    const target = new THREE.Vector3(cx, 0, cz)
    const above = ABOVE_WALLS * Math.max(MIN_HEIGHT_SCALE, scale)
    const positionAt = (fit: number) =>
      new THREE.Vector3(cx, wallHeight + above * fit, cz + BEHIND_CENTER * scale * fit)

    // Em tela estreita, afasta a câmera até as paredes da frente caberem na largura.
    // O tamanho é lido sem assinatura: a barra do navegador do celular não pode reenquadrar a cena.
    const { width, height } = getState().size
    const probe = new THREE.PerspectiveCamera(fovFor(portrait), width / height)
    const front = [bounds.minX, bounds.maxX].map(
      (x) => new THREE.Vector3(toMeters(x), wallHeight, toMeters(bounds.maxY)),
    )
    let fit = 1
    for (; fit < MAX_FIT; fit += 0.05) {
      probe.position.copy(positionAt(fit))
      probe.lookAt(target)
      probe.updateMatrixWorld()
      if (front.every((p) => Math.abs(p.clone().project(probe).x) < SCREEN_MARGIN)) break
    }
    return { target, position: positionAt(fit) }
  }, [bounds, wallHeight, portrait, getState])

  useEffect(() => {
    const orbit = new OrbitControls(camera, canvas)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.07
    orbit.minDistance = 1.5
    orbit.maxDistance = 24
    orbit.maxPolarAngle = Math.PI / 2 - 0.03
    orbit.screenSpacePanning = true
    controls.current = orbit
    return () => {
      controls.current = null
      orbit.dispose()
    }
  }, [camera, canvas])

  // Enquadra ao abrir, ao trocar de projeto e ao virar o celular.
  useEffect(() => {
    transition.current = null
    camera.fov = fovFor(portrait)
    camera.updateProjectionMatrix()
    camera.position.copy(overview.position)
    if (controls.current) {
      controls.current.enabled = true
      controls.current.target.copy(overview.target)
      controls.current.update()
    }
  }, [camera, overview, portrait])

  useEffect(() => {
    if (!controls.current || handledRequest.current === overviewRequest) return
    handledRequest.current = overviewRequest
    controls.current.enabled = false
    transition.current = {
      time: 0,
      fromPosition: camera.position.clone(),
      fromTarget: controls.current.target.clone(),
    }
  }, [camera, overviewRequest])

  useFrame((_, delta) => {
    const orbit = controls.current
    if (!orbit) return
    const move = transition.current
    if (move) {
      move.time += Math.min(delta, 0.05) / TRANSITION_SECONDS
      const k = easeInOut(Math.min(move.time, 1))
      camera.position.lerpVectors(move.fromPosition, overview.position, k)
      orbit.target.lerpVectors(move.fromTarget, overview.target, k)
      if (move.time >= 1) {
        transition.current = null
        orbit.enabled = true
      }
    }
    orbit.update()
  })

  return null
}
