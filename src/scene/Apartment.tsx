import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clearBounds, projectBounds, wallFootprint, type Bounds } from '../model/geometry'
import type { Project, Room, Wall } from '../model/schema'
import { useViewer } from '../store'
import { centerInMeters, toMeters } from './units'
import { woodFloorTexture } from './woodFloor'

const CEILING_THICKNESS = 0.08

export function Apartment({ project }: { project: Project }) {
  const showCeiling = useViewer((s) => s.ceiling)
  const bounds = useMemo(() => projectBounds(project), [project])
  const [cx, cz] = centerInMeters(bounds)
  const width = toMeters(bounds.maxX - bounds.minX)
  const depth = toMeters(bounds.maxY - bounds.minY)
  const height = toMeters(project.ceilingHeight)

  return (
    <>
      {project.walls.map((wall) => (
        <WallMesh key={wall.id} wall={wall} project={project} />
      ))}
      {project.rooms.map((room) => (
        <Floor key={room.id} bounds={clearBounds(project, room.point)} room={room} />
      ))}

      {showCeiling && (
        <mesh position={[cx, height + CEILING_THICKNESS / 2, cz]} castShadow receiveShadow>
          <boxGeometry args={[width, CEILING_THICKNESS, depth]} />
          <meshStandardMaterial color="#f4f2ee" roughness={0.95} />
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

function WallMesh({ wall, project }: { wall: Wall; project: Project }) {
  const height = toMeters(project.ceilingHeight)
  const geometry = useMemo(() => {
    const points = wallFootprint(wall, project.walls).map(
      ([x, y]) => new THREE.Vector2(toMeters(x), toMeters(y)),
    )
    const extruded = new THREE.ExtrudeGeometry(new THREE.Shape(points), {
      depth: height,
      bevelEnabled: false,
    })
    // O contorno nasce em pé; deitá-lo faz o y da planta virar o z da cena.
    return extruded.rotateX(Math.PI / 2).translate(0, height, 0)
  }, [wall, project, height])
  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial attach="material-0" color="#f1eee8" roughness={0.9} />
      <meshStandardMaterial attach="material-1" color="#f1e7d9" roughness={0.95} />
    </mesh>
  )
}

const TEXTURE_SIZE = 0.84

function Floor({ bounds, room }: { bounds: Bounds; room: Room }) {
  const [cx, cz] = centerInMeters(bounds)
  const width = toMeters(bounds.maxX - bounds.minX)
  const depth = toMeters(bounds.maxY - bounds.minY)
  const texture = useMemo(() => {
    const t = woodFloorTexture('#c9a679')
    t.repeat.set(width / TEXTURE_SIZE, depth / TEXTURE_SIZE)
    return t
  }, [width, depth])
  useEffect(() => () => texture.dispose(), [texture])

  return (
    <mesh name={room.name} position={[cx, 0.004, cz]} rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[width, depth]} />
      <meshStandardMaterial map={texture} roughness={0.55} />
    </mesh>
  )
}
