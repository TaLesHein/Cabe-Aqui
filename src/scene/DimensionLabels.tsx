import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clearBounds } from '../model/geometry'
import type { Project } from '../model/schema'
import { formatNumber } from '../ui/format'
import { toMeters } from './units'

/**
 * Nome do cômodo e, embaixo, largura × profundidade livres do modelo.
 * Flutuam logo acima do teto: no piso, as paredes esconderiam as etiquetas na visão de cima.
 */
export function DimensionLabels({ project }: { project: Project }) {
  const height = toMeters(project.ceilingHeight) + 0.12
  return project.rooms.map((room) => {
    const b = clearBounds(project, room.point)
    const [x, z] = room.point.map(toMeters)
    const size = `${formatNumber(b.maxX - b.minX)} × ${formatNumber(b.maxY - b.minY)}`
    return (
      <group key={room.id} position-y={height}>
        <Label text={room.name} width={0.85} position={[x, z]} />
        <Label text={size} width={0.85} position={[x, z + 0.24]} />
      </group>
    )
  })
}

type LabelProps = {
  text: string
  width: number
  position: [number, number]
  color?: string
  background?: string
}

export function Label({
  text, width, position, color = '#2a1d12', background = 'rgba(255,246,230,.92)',
}: LabelProps) {
  const texture = useMemo(() => labelTexture(text, color, background), [text, color, background])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <mesh position={[position[0], 0, position[1]]} rotation-x={-Math.PI / 2} renderOrder={5}>
      <planeGeometry args={[width, (width * 72) / 256]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} />
    </mesh>
  )
}

function labelTexture(text: string, color: string, background: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 72
  const g = canvas.getContext('2d')!
  g.beginPath()
  g.roundRect(4, 4, 248, 64, 18)
  g.fillStyle = background
  g.fill()
  g.strokeStyle = 'rgba(120,80,40,.5)'
  g.lineWidth = 2
  g.stroke()
  g.fillStyle = color
  g.font = 'bold 34px system-ui,sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 128, 38, 232)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
