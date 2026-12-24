import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clearBounds } from '../model/geometry'
import type { Project } from '../model/schema'
import { formatMeters } from '../ui/format'
import { toMeters } from './units'

/** Etiquetas no piso com o nome do cômodo e o espaço livre medido no modelo. */
export function DimensionLabels({ project }: { project: Project }) {
  return project.rooms.map((room) => {
    const b = clearBounds(project, room.point)
    const x = toMeters((b.minX + b.maxX) / 2)
    const z = toMeters((b.minY + b.maxY) / 2)
    return (
      <group key={room.id}>
        <Label text={room.name} width={0.75} position={[x, z]} />
        <Label text={formatMeters(b.maxX - b.minX)} width={0.55} position={[x, toMeters(b.minY) + 0.25]} />
        <Label text={formatMeters(b.maxY - b.minY)} width={0.55} position={[toMeters(b.minX) + 0.4, z]} />
      </group>
    )
  })
}

function Label({ text, width, position }: { text: string; width: number; position: [number, number] }) {
  const texture = useMemo(() => labelTexture(text), [text])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <mesh position={[position[0], 0.04, position[1]]} rotation-x={-Math.PI / 2} renderOrder={5}>
      <planeGeometry args={[width, (width * 72) / 256]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} />
    </mesh>
  )
}

function labelTexture(text: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 72
  const g = canvas.getContext('2d')!
  g.beginPath()
  g.roundRect(4, 4, 248, 64, 18)
  g.fillStyle = 'rgba(255,246,230,.92)'
  g.fill()
  g.strokeStyle = 'rgba(120,80,40,.5)'
  g.lineWidth = 2
  g.stroke()
  g.fillStyle = '#2a1d12'
  g.font = 'bold 34px system-ui,sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 128, 38, 232)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
