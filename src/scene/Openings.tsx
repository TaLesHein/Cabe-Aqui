import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { direction } from '../model/geometry'
import { isDoorOpen } from '../model/openings'
import type { Door, Opening, Project, SlidingDoor, Wall } from '../model/schema'
import { useViewer } from '../store'
import { refreshShadows } from './Performance'
import { toMeters } from './units'

const LEAF_THICKNESS = 0.04
const JAMB = 0.03
const PROFILE = 0.045
/** Um pouco menos que 90°, como nos simuladores originais. */
const OPEN_ANGLE = (Math.PI / 2) * 0.94
const DOOR_SPEED = 7
const SLIDE_SPEED = 5
const MAX_CLICK_DRAG = 6

const white = new THREE.MeshStandardMaterial({ color: '#f6f6f4', roughness: 0.5 })
const metal = new THREE.MeshStandardMaterial({ color: '#2a2a2d', roughness: 0.35, metalness: 0.8 })
const aluminium = new THREE.MeshStandardMaterial({ color: '#2b2b2e', roughness: 0.45, metalness: 0.4 })
const glass = new THREE.MeshStandardMaterial({
  color: '#cfe3ea', transparent: true, opacity: 0.18, roughness: 0.05, depthWrite: false,
})

type Size = [number, number, number]

function Box({ size, position, material }: { size: Size; position: Size; material: THREE.Material }) {
  return (
    <mesh position={position} material={material} castShadow={material !== glass} receiveShadow>
      <boxGeometry args={size} />
    </mesh>
  )
}

/**
 * Portas e janelas de todas as paredes. Dentro de cada vão, x anda ao longo da parede
 * (de `a` para `b`), y sobe e z positivo é o lado direito de quem anda nesse sentido.
 */
export function Openings({ project }: { project: Project }) {
  return project.openings.map((opening) => {
    const wall = project.walls.find((w) => w.id === opening.wall)!
    return (
      <OpeningGroup key={opening.id} opening={opening} wall={wall}>
        {opening.type === 'door' && <SwingDoor door={opening} wall={wall} />}
        {opening.type === 'sliding-door' && <GlassSlidingDoor door={opening} />}
        {opening.type === 'window' && <Window width={toMeters(opening.width)} height={toMeters(opening.height)} />}
      </OpeningGroup>
    )
  })
}

function OpeningGroup({ opening, wall, children }: { opening: Opening; wall: Wall; children: ReactNode }) {
  const [dx, dy] = direction(wall.a, wall.b)
  const x = toMeters(wall.a[0] + dx * opening.offset)
  const z = toMeters(wall.a[1] + dy * opening.offset)
  return (
    <group position={[x, toMeters(opening.sill), z]} rotation-y={-Math.atan2(dy, dx)}>
      {children}
    </group>
  )
}

/** Clique que abre e fecha. Arrastar a câmera por cima da porta não conta como clique. */
function useDoorToggle(door: Door | SlidingDoor) {
  const isOpen = useViewer((s) => isDoorOpen(door, s.doors))
  const setDoor = useViewer((s) => s.setDoor)
  return {
    isOpen,
    handlers: {
      onClick: (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        if (e.delta < MAX_CLICK_DRAG) setDoor(door.id, !isOpen)
      },
    },
  }
}

/** Leva `value` até `target` com a mesma desaceleração dos simuladores originais. */
function approach(value: number, target: number, speed: number, delta: number) {
  if (Math.abs(target - value) < 0.001) return target
  refreshShadows()
  return value + (target - value) * (1 - Math.exp(-speed * Math.min(delta, 0.05)))
}

function SwingDoor({ door, wall }: { door: Door; wall: Wall }) {
  const { isOpen, handlers } = useDoorToggle(door)
  const pivot = useRef<THREE.Group>(null)
  const width = toMeters(door.width)
  const height = toMeters(door.height)
  const depth = toMeters(wall.thickness)

  const side = door.opensTo === 'right' ? 1 : -1
  const along = door.hinge === 'start' ? 1 : -1
  const angle = isOpen ? -side * along * OPEN_ANGLE : 0
  const initialAngle = useRef(angle).current

  const leafWidth = width - JAMB * 2
  const leafHeight = height - JAMB
  const handleX = along * (leafWidth - 0.07)

  useFrame((_, delta) => {
    if (!pivot.current) return
    pivot.current.rotation.y = approach(pivot.current.rotation.y, angle, DOOR_SPEED, delta)
  })

  return (
    <>
      <Box size={[JAMB, height, depth + 0.02]} position={[JAMB / 2, height / 2, 0]} material={white} />
      <Box size={[JAMB, height, depth + 0.02]} position={[width - JAMB / 2, height / 2, 0]} material={white} />
      <Box size={[width, JAMB, depth + 0.02]} position={[width / 2, height - JAMB / 2, 0]} material={white} />
      {/* A dobradiça fica na face para onde a porta abre, então a folha gira sem cortar a parede. */}
      <group
        ref={pivot}
        position={[along > 0 ? JAMB : width - JAMB, 0, (side * depth) / 2]}
        rotation-y={initialAngle}
        {...handlers}
      >
        <group position-z={(-side * LEAF_THICKNESS) / 2}>
          <Box size={[leafWidth, leafHeight - 0.008, LEAF_THICKNESS]} position={[(along * leafWidth) / 2, leafHeight / 2 + 0.004, 0]} material={white} />
          {[-1, 1].map((face) => (
            <Box key={face} size={[0.12, 0.02, 0.025]} position={[handleX - along * 0.03, 1.02, face * (LEAF_THICKNESS / 2 + 0.025)]} material={metal} />
          ))}
        </group>
      </group>
    </>
  )
}

/** Folha de vidro com caixilho; a origem é o canto inferior esquerdo. */
function GlassLeaf({ width, height, z }: { width: number; height: number; z: number }) {
  return (
    <group position-z={z}>
      <Box size={[width, PROFILE, 0.03]} position={[width / 2, PROFILE / 2, 0]} material={aluminium} />
      <Box size={[width, PROFILE, 0.03]} position={[width / 2, height - PROFILE / 2, 0]} material={aluminium} />
      <Box size={[PROFILE, height, 0.03]} position={[PROFILE / 2, height / 2, 0]} material={aluminium} />
      <Box size={[PROFILE, height, 0.03]} position={[width - PROFILE / 2, height / 2, 0]} material={aluminium} />
      <Box size={[width - PROFILE * 2, height - PROFILE * 2, 0.008]} position={[width / 2, height / 2, 0]} material={glass} />
    </group>
  )
}

function Window({ width, height }: { width: number; height: number }) {
  const leaf = width / 2 + PROFILE / 2
  return (
    <>
      <GlassLeaf width={leaf} height={height} z={-0.018} />
      <group position-x={width - leaf}>
        <GlassLeaf width={leaf} height={height} z={0.018} />
      </group>
    </>
  )
}

function GlassSlidingDoor({ door }: { door: SlidingDoor }) {
  const { isOpen, handlers } = useDoorToggle(door)
  const moving = useRef<THREE.Group>(null)
  const width = toMeters(door.width)
  const height = toMeters(door.height)
  const leaf = width / 2 + PROFILE / 2
  const x = isOpen ? width - leaf : 0
  const initialX = useRef(x).current

  useFrame((_, delta) => {
    if (moving.current) moving.current.position.x = approach(moving.current.position.x, x, SLIDE_SPEED, delta)
  })

  return (
    <group {...handlers}>
      <group position-x={width - leaf}>
        <GlassLeaf width={leaf} height={height} z={0.018} />
      </group>
      <group ref={moving} position-x={initialX}>
        <GlassLeaf width={leaf} height={height} z={-0.018} />
      </group>
    </group>
  )
}
