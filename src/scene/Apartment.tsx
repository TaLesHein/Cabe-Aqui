import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { builtArea, covers, freeArea, projectBounds, wallFootprint, type Area } from '../model/geometry'
import { openingFootprint, wallPieces, type WallPiece } from '../model/openings'
import type { Point, Project, Room } from '../model/schema'
import { useViewer } from '../store'
import { walkInput } from '../walkInput'
import { tileFloorTexture, woodFloorTexture } from './textures'
import { centerInMeters, toMeters } from './units'

const CEILING_THICKNESS = 0.08

export function Apartment({ project }: { project: Project }) {
  const showCeiling = useViewer((s) => s.ceiling)
  const bounds = useMemo(() => projectBounds(project), [project])
  const floors = useMemo(() => floorsOf(project), [project])
  const pieces = useMemo(() => project.walls.flatMap((w) => wallPieces(w, project)), [project])
  const thresholds = useMemo(() => thresholdsOf(project), [project])
  const [cx, cz] = centerInMeters(bounds)
  const width = toMeters(bounds.maxX - bounds.minX)
  const depth = toMeters(bounds.maxY - bounds.minY)
  const ceiling = useMemo(
    () => extrude(builtArea(project), toMeters(project.ceilingHeight), CEILING_THICKNESS), [project])
  useEffect(() => () => ceiling.dispose(), [ceiling])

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
        <mesh geometry={ceiling} castShadow receiveShadow onClick={blockClick}>
          <meshStandardMaterial color="#f4f2ee" roughness={0.95} shadowSide={THREE.DoubleSide} />
        </mesh>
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
  const floors: { room: Room; area: Area }[] = []
  for (const room of project.rooms) {
    if (floors.some((f) => covers(f.area, room.point))) continue
    const area = freeArea(project, room.point)
    if (area) floors.push({ room, area })
  }
  return floors
}

/** Soleiras de pedra: nas divisas sem parede e embaixo de cada porta. */
function thresholdsOf(project: Project): Area {
  const doors = project.openings
    .filter((o) => o.sill === 0)
    .map((o) => openingFootprint(o, project.walls.find((w) => w.id === o.wall)!))
  return [...project.dividers.map((d) => wallFootprint(d, [])), ...doors]
}

// `shadowSide` duplo nas paredes e no teto evita um fio de sol vazando no encontro entre eles.

/** Parede e teto não fazem nada ao clicar, mas param o clique: não se abre uma porta através deles. */
const blockClick = (e: ThreeEvent<MouseEvent>) => e.stopPropagation()

/** Clicar no chão leva a pessoa até lá. Arrastar para olhar em volta não conta como clique. */
const MAX_CLICK_DRAG = 6
const walkHere = (e: ThreeEvent<MouseEvent>) => {
  if (e.delta > MAX_CLICK_DRAG || useViewer.getState().mode !== 'walk') return
  e.stopPropagation()
  walkInput.goTo = [e.point.x * 1000, e.point.z * 1000]
}

/** Ergue contornos do chão até virarem volumes, a partir da altura `bottom`, em metros. */
function extrude(footprints: Point[][], bottom: number, depth: number) {
  const shapes = footprints.map((f) => new THREE.Shape(f.map(([x, y]) => new THREE.Vector2(toMeters(x), toMeters(y)))))
  // O contorno nasce em pé; deitá-lo faz o y da planta virar o z da cena.
  return new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, bottom + depth, 0)
}

function WallPieceMesh({ piece }: { piece: WallPiece }) {
  const geometry = useMemo(
    () => extrude([piece.footprint], toMeters(piece.bottom), toMeters(piece.top - piece.bottom)), [piece])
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

function Floor({ area, finish }: { area: Area; finish: keyof typeof FINISHES }) {
  const { size } = FINISHES[finish]
  const texture = useMemo(() => FINISHES[finish].texture(), [finish])
  useEffect(() => () => texture?.dispose(), [texture])

  // Um único desenho para todos os pedaços; a textura segue a posição real e não tem emenda.
  const geometry = useMemo(() => {
    const positions: number[] = []
    const uvs: number[] = []
    for (const polygon of area) {
      const corners = polygon.map((p) => p.map(toMeters))
      for (let i = 2; i < corners.length; i++) {
        // De trás para a frente, para a face do piso olhar para cima.
        for (const [x, z] of [corners[0], corners[i], corners[i - 1]]) {
          positions.push(x, 0.004, z)
          uvs.push(x / size, -z / size)
        }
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
    <mesh geometry={geometry} receiveShadow onClick={walkHere}>
      <meshStandardMaterial map={texture} color={finish === 'stone' ? '#8b8781' : '#ffffff'} roughness={0.55} />
    </mesh>
  )
}
