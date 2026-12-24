import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { boundsOf, builtArea, contains, freeArea, projectBounds, type Bounds } from '../model/geometry'
import { openingFootprint, wallPieces, type WallPiece } from '../model/openings'
import type { Divider, Project, Room } from '../model/schema'
import { useViewer } from '../store'
import { centerInMeters, toMeters } from './units'
import { tileFloorTexture, woodFloorTexture } from './floorTextures'

const CEILING_THICKNESS = 0.08

export function Apartment({ project }: { project: Project }) {
  const showCeiling = useViewer((s) => s.ceiling)
  const bounds = useMemo(() => projectBounds(project), [project])
  const covered = useMemo(() => builtArea(project), [project])
  const floors = useMemo(() => floorsOf(project), [project])
  const pieces = useMemo(() => project.walls.flatMap((w) => wallPieces(w, project)), [project])
  const thresholds = useMemo(() => thresholdsOf(project), [project])
  const [cx, cz] = centerInMeters(bounds)
  const width = toMeters(bounds.maxX - bounds.minX)
  const depth = toMeters(bounds.maxY - bounds.minY)
  const height = toMeters(project.ceilingHeight)

  return (
    <>
      {pieces.map((piece) => (
        <WallPieceMesh key={piece.id} piece={piece} />
      ))}
      {floors.map(({ room, area }) => (
        <Floor key={room.id} area={area} finish={room.type === 'bedroom' || room.type === 'office' ? 'wood' : 'tile'} />
      ))}
      <Floor area={thresholds} finish="stone" />

      {showCeiling && (
        <group>
          {covered.map((b) => {
            const [x, z] = centerInMeters(b)
            return (
              <mesh key={`${b.minX},${b.minY}`} position={[x, height + CEILING_THICKNESS / 2, z]} castShadow receiveShadow onClick={blockClick}>
                <boxGeometry args={[toMeters(b.maxX - b.minX), CEILING_THICKNESS, toMeters(b.maxY - b.minY)]} />
                <meshStandardMaterial color="#f4f2ee" roughness={0.95} shadowSide={THREE.DoubleSide} />
              </mesh>
            )
          })}
        </group>
      )}

      {/* Laje sob o apartamento e terreno em volta */}
      <mesh position={[cx, -0.06, cz]} receiveShadow>
        <boxGeometry args={[width + 0.9, 0.06, depth + 0.9]} />
        <meshStandardMaterial color="#a9a49c" roughness={0.9} />
      </mesh>
      <mesh position={[cx, -0.09, cz]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#c9cfc4" roughness={0.95} />
      </mesh>
    </>
  )
}

/** Cômodos integrados, como sala e cozinha, dividem o mesmo piso: ele é desenhado uma vez só. */
function floorsOf(project: Project) {
  const floors: { room: Room; area: Bounds[] }[] = []
  for (const room of project.rooms) {
    if (floors.some((f) => f.area.some((b) => contains(b, room.point)))) continue
    const area = freeArea(project, room.point)
    if (area) floors.push({ room, area })
  }
  return floors
}

/** Soleiras de pedra: nas divisas sem parede e embaixo de cada porta. */
function thresholdsOf(project: Project): Bounds[] {
  const doors = project.openings
    .filter((o) => o.sill === 0)
    .map((o) => boundsOf(openingFootprint(o, project.walls.find((w) => w.id === o.wall)!)))
  return [...project.dividers.map(dividerBounds), ...doors]
}

function dividerBounds({ a, b, thickness }: Divider): Bounds {
  const half = thickness / 2
  const vertical = a[0] === b[0]
  return {
    minX: Math.min(a[0], b[0]) - (vertical ? half : 0),
    maxX: Math.max(a[0], b[0]) + (vertical ? half : 0),
    minY: Math.min(a[1], b[1]) - (vertical ? 0 : half),
    maxY: Math.max(a[1], b[1]) + (vertical ? 0 : half),
  }
}

// `shadowSide` duplo nas paredes e no teto evita um fio de sol vazando no encontro entre eles.

/** Parede e teto não fazem nada ao clicar, mas param o clique: não se abre uma porta através deles. */
const blockClick = (e: ThreeEvent<MouseEvent>) => e.stopPropagation()

function WallPieceMesh({ piece }: { piece: WallPiece }) {
  const geometry = useMemo(() => {
    const points = piece.footprint.map(([x, y]) => new THREE.Vector2(toMeters(x), toMeters(y)))
    const extruded = new THREE.ExtrudeGeometry(new THREE.Shape(points), {
      depth: toMeters(piece.top - piece.bottom),
      bevelEnabled: false,
    })
    // O contorno nasce em pé; deitá-lo faz o y da planta virar o z da cena.
    return extruded.rotateX(Math.PI / 2).translate(0, toMeters(piece.top), 0)
  }, [piece])
  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} castShadow receiveShadow onClick={blockClick}>
      <meshStandardMaterial attach="material-0" color="#f1eee8" roughness={0.9} shadowSide={THREE.DoubleSide} />
      <meshStandardMaterial attach="material-1" color="#f1e7d9" roughness={0.95} shadowSide={THREE.DoubleSide} />
    </mesh>
  )
}

/** Tamanho real, em metros, que cada textura cobre antes de repetir. */
const FINISHES = {
  wood: { size: 0.84, texture: () => woodFloorTexture('#c9a679') },
  tile: { size: 0.6, texture: () => tileFloorTexture('#bdb7ae') },
  stone: { size: 1, texture: () => null },
}

function Floor({ area, finish }: { area: Bounds[]; finish: keyof typeof FINISHES }) {
  const { size } = FINISHES[finish]
  const texture = useMemo(() => FINISHES[finish].texture(), [finish])
  useEffect(() => () => texture?.dispose(), [texture])

  // Um único desenho para todos os retângulos; a textura segue a posição real e não tem emenda.
  const geometry = useMemo(() => {
    const positions: number[] = []
    const uvs: number[] = []
    for (const b of area) {
      const [x0, x1, z0, z1] = [b.minX, b.maxX, b.minY, b.maxY].map(toMeters)
      for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) {
        positions.push(x, 0.004, z)
        uvs.push(x / size, -z / size)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    g.computeVertexNormals()
    return g
  }, [area, size])
  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial map={texture} color={finish === 'stone' ? '#8b8781' : '#ffffff'} roughness={0.55} />
    </mesh>
  )
}
