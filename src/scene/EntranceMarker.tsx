import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { entranceOf } from '../model/collision'
import type { Project } from '../model/schema'
import { Label } from './DimensionLabels'
import { toMeters } from './units'

// Seta dos simuladores originais: do lado de fora, balançando devagar acima da porta.
const ARROW_DISTANCE = 0.6
const ARROW_HEIGHT = 2.35
const BOUNCE = 0.08
const BOUNCE_SPEED = 3
/** Mais longe que a seta, para uma não cobrir a outra na visão de cima. */
const LABEL_DISTANCE = 1.9

const red = new THREE.MeshStandardMaterial({
  color: '#d62d2d', roughness: 0.5, emissive: '#aa1111', emissiveIntensity: 0.5,
})

export function EntranceMarker({ project }: { project: Project }) {
  const arrow = useRef<THREE.Group>(null)
  const entrance = useMemo(() => entranceOf(project), [project])

  useFrame(({ clock }) => {
    if (arrow.current) arrow.current.position.y = ARROW_HEIGHT + Math.sin(clock.elapsedTime * BOUNCE_SPEED) * BOUNCE
  })

  if (!entrance) return null
  const [x, z] = entrance.center.map(toMeters)
  const [inX, inZ] = entrance.inward
  return (
    <>
      <group ref={arrow} position={[x - inX * ARROW_DISTANCE, ARROW_HEIGHT, z - inZ * ARROW_DISTANCE]}>
        <mesh position-y={0.2} rotation-x={Math.PI} material={red}>
          <coneGeometry args={[0.16, 0.4, 16]} />
        </mesh>
        <mesh position-y={0.6} material={red}>
          <cylinderGeometry args={[0.05, 0.05, 0.4, 12]} />
        </mesh>
      </group>
      <group position-y={toMeters(project.ceilingHeight) + 0.12}>
        <Label
          text="Entrada"
          width={1.3}
          position={[x - inX * LABEL_DISTANCE, z - inZ * LABEL_DISTANCE]}
          color="#ffffff"
          background="rgba(200,40,40,.92)"
        />
      </group>
    </>
  )
}
