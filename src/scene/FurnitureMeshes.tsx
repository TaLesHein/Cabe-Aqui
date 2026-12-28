import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { centerOf, frontOf, furnitureFootprint } from '../model/furniture'
import type { Furniture, Project } from '../model/schema'
import { useViewer } from '../store'
import { furnitureParts, type Finish, type Part } from './furnitureParts'
import { woodGrainTexture } from './textures'
import { toMeters } from './units'

const MATERIALS: Record<Finish, THREE.MeshStandardMaterial> = {
  wood: new THREE.MeshStandardMaterial({ map: woodGrainTexture('#b98f62'), roughness: 0.6 }),
  lacquer: new THREE.MeshStandardMaterial({ color: '#f0ece4', roughness: 0.45 }),
  metal: new THREE.MeshStandardMaterial({ color: '#2f2f33', roughness: 0.45, metalness: 0.5 }),
  screen: new THREE.MeshStandardMaterial({ color: '#0b0c10', roughness: 0.15 }),
  sofa: new THREE.MeshStandardMaterial({ color: '#a89a8a', roughness: 0.95 }),
  sheet: new THREE.MeshStandardMaterial({ color: '#f3efe8', roughness: 0.95 }),
  blanket: new THREE.MeshStandardMaterial({ color: '#8c98a8', roughness: 1 }),
  pillow: new THREE.MeshStandardMaterial({ color: '#e4dcd0', roughness: 0.95 }),
  rug: new THREE.MeshStandardMaterial({ color: '#cbbfae', roughness: 1 }),
  seat: new THREE.MeshStandardMaterial({ color: '#7d6a58', roughness: 0.9 }),
  stone: new THREE.MeshStandardMaterial({ color: '#3a3a3d', roughness: 0.35 }),
  steel: new THREE.MeshStandardMaterial({ color: '#c4c7ca', roughness: 0.35, metalness: 0.15 }),
  ceramic: new THREE.MeshStandardMaterial({ color: '#fbfaf7', roughness: 0.2 }),
  // Sem escrever profundidade, um vidro não esconde o outro atrás dele.
  glass: new THREE.MeshStandardMaterial({
    color: '#bfe0e4', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false,
  }),
  // Reflexo de verdade redesenharia a cena toda por espelho, o que pesa no celular.
  mirror: new THREE.MeshStandardMaterial({ color: '#cfdde2', roughness: 0.05 }),
}

const NO_SHADOW: Finish[] = ['rug', 'glass']

/**
 * Todos os móveis do apartamento. As peças de mesmo acabamento viram uma malha só:
 * são mais de 300 peças, mas a placa de vídeo recebe uma por acabamento.
 */
export function FurnitureMeshes({ project }: { project: Project }) {
  const meshes = useMemo(() => {
    const byFinish = new Map<Finish, THREE.BufferGeometry[]>()
    for (const item of project.furniture) {
      const place = placementOf(item, project)
      for (const p of furnitureParts(item)) {
        byFinish.set(p.finish, [...(byFinish.get(p.finish) ?? []), partGeometry(p).applyMatrix4(place)])
      }
    }
    return [...byFinish].map(([finish, geometries]) => {
      const geometry = mergeGeometries(geometries)
      geometries.forEach((g) => g.dispose())
      return { finish, geometry }
    })
  }, [project])
  useEffect(() => () => meshes.forEach((m) => m.geometry.dispose()), [meshes])

  return (
    // Para o clique, como as paredes: não se abre uma porta através de um armário.
    // Quem atravessa os móveis clica no chão através deles.
    <group onClick={(e: ThreeEvent<MouseEvent>) => !useViewer.getState().passThrough && e.stopPropagation()}>
      {meshes.map(({ finish, geometry }) => (
        <mesh key={finish} geometry={geometry} material={MATERIALS[finish]} castShadow={!NO_SHADOW.includes(finish)} receiveShadow />
      ))}
    </group>
  )
}

function partGeometry({ size, center, round }: Part): THREE.BufferGeometry {
  const [w, h, d] = size
  const geometry = round
    ? new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2, h / 2, d / 2))
    : new THREE.BoxGeometry(w, h, d).toNonIndexed()
  geometry.clearGroups()
  return geometry.translate(...center)
}

/** Leva o móvel do seu próprio canto para o lugar dele na parede. */
function placementOf(item: Furniture, project: Project): THREE.Matrix4 {
  const wall = project.walls.find((w) => w.id === item.wall)!
  const [x, y] = centerOf(furnitureFootprint(item, wall))
  const [frontX, frontY] = frontOf(item, wall)
  return new THREE.Matrix4()
    .makeTranslation(toMeters(x), toMeters(item.elevation), toMeters(y))
    .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(frontX, frontY)))
    .multiply(new THREE.Matrix4().makeTranslation(-toMeters(item.width) / 2, 0, -toMeters(item.depth) / 2))
}
