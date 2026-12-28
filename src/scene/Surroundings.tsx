import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { buildingBounds, hallOf, heightAboveStreet } from '../model/building'
import { projectBounds } from '../model/geometry'
import type { Project } from '../model/schema'
import { useFloor, useViewer } from '../store'
import { facadeTextures, seededRandom, streetTexture } from './textures'
import { centerInMeters, isLightDevice, toMeters } from './units'

/**
 * O que se vê das janelas. O apartamento nunca sai do lugar: é a rua que desce conforme o andar,
 * e assim caminhada, móveis e medidas não sabem que isto existe.
 * O bairro é inventado, sempre o mesmo, e cabe em poucos desenhos para a placa de vídeo.
 */

/** Um quarteirão com metade das ruas em volta, em metros. A textura do chão repete neste passo. */
const BLOCK = 60
const STREET = 9
const SIDEWALK = 2.5
/** Quarteirões para cada lado; mais longe que isto a neblina já cobriu. */
const REACH = isLightDevice ? 4 : 6
/** Ímpar, para o meio do chão ser o meio de um quarteirão. */
const GROUND_BLOCKS = 25
/** Só perto há árvores e carros. */
const DETAIL_REACH = isLightDevice ? 1 : 2
/** Uma janela de prédio e um andar, em metros, e quantos de cada a textura tem. */
const BAY = 3.2
const STOREY = 3
const FACADE_CELLS = 8

/** Base do apartamento: logo abaixo da laje dele. */
const BASE = -0.09
const PAINTS = ['#e9e2d6', '#d8cdbd', '#c9b7a2', '#dfe3e4', '#b9c0c4', '#c98f6f', '#f1eee8', '#a9b3a4']
const CARS = ['#e8e8e6', '#2b2d30', '#8d9296', '#9d2f2b', '#2f4d73', '#c9cbcd']
const LEAVES = ['#5f8450', '#6f9459', '#4f7547', '#7d9c5c']

type Box = { x: [number, number]; y: [number, number]; z: [number, number]; color: string }

/** Junta caixas numa malha só, com a cor em cada vértice. */
class Boxes {
  private positions: number[] = []
  private normals: number[] = []
  private colors: number[] = []
  private uvs: number[] = []

  /** Quatro cantos em sentido anti-horário para quem olha a face. `u` e `v` contam janelas e andares. */
  private face(corners: number[][], normal: number[], color: THREE.Color, u = 0, v = 0) {
    const uv = [[0, 0], [u, 0], [u, v], [0, v]]
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.positions.push(...corners[i])
      this.normals.push(...normal)
      this.colors.push(color.r, color.g, color.b)
      this.uvs.push(uv[i][0] / FACADE_CELLS, uv[i][1] / FACADE_CELLS)
    }
  }

  walls({ x: [x0, x1], y: [y0, y1], z: [z0, z1], color }: Box, storeys = 0) {
    const c = new THREE.Color(color)
    const wide = Math.max(1, Math.round((x1 - x0) / BAY))
    const deep = Math.max(1, Math.round((z1 - z0) / BAY))
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c, wide, storeys)
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], c, wide, storeys)
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], c, deep, storeys)
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], c, deep, storeys)
  }

  roof({ x: [x0, x1], y: [, y1], z: [z0, z1], color }: Box) {
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], new THREE.Color(color))
  }

  solid(box: Box) {
    this.walls(box)
    this.roof(box)
  }

  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    return g
  }
}

/** Uma caixa do centro para fora. */
const around = (x: number, z: number, w: number, d: number, y0: number, y1: number, color: string): Box =>
  ({ x: [x - w / 2, x + w / 2], y: [y0, y1], z: [z - d / 2, z + d / 2], color })

type Tree = { x: number; z: number; size: number; color: string }

/** O bairro em volta da origem, com a rua na altura zero. O quarteirão do meio é o do apartamento. */
function neighbourhood() {
  const random = seededRandom(29)
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]
  const facades = new Boxes()
  const plain = new Boxes()
  const trees: Tree[] = []
  const tree = (x: number, z: number) => trees.push({ x, z, size: 1.5 + random() * 1.2, color: pick(LEAVES) })
  const inner = BLOCK / 2 - STREET / 2 - SIDEWALK

  for (let i = -REACH; i <= REACH; i++) {
    for (let j = -REACH; j <= REACH; j++) {
      const [x, z] = [i * BLOCK, j * BLOCK]
      const isNear = Math.max(Math.abs(i), Math.abs(j)) <= DETAIL_REACH
      const isOwn = i === 0 && j === 0
      // Uma praça em frente e outras espalhadas: sem elas, todo lado seria um paredão.
      const isPark = (i === 0 && j === 1) || (!isOwn && random() < 0.1)
      if (!isOwn && !isPark) {
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          if (random() < 0.12) continue
          const kind = random()
          const storeys = kind < 0.35 ? 1 + Math.floor(random() * 2) : kind < 0.8 ? 4 + Math.floor(random() * 6) : 12 + Math.floor(random() * 12)
          const w = (3 + Math.floor(random() * 3)) * BAY
          const d = (3 + Math.floor(random() * 3)) * BAY
          const box = around(x + sx * 12, z + sz * 12, w, d, 0, storeys * STOREY, pick(PAINTS))
          facades.walls(box, storeys)
          plain.roof({ ...box, color: storeys < 3 ? '#a9664a' : '#a7a49d' })
          // Caixa-d'água no alto dos prédios
          if (storeys > 3) plain.solid(around(x + sx * 12, z + sz * 12, w * 0.35, d * 0.35, box.y[1], box.y[1] + 2.6, box.color))
        }
      }
      if (!isNear) continue
      if (isPark) for (let n = 0; n < 26; n++) tree(x + (random() - 0.5) * 2 * inner, z + (random() - 0.5) * 2 * inner)
      const kerb = BLOCK / 2 - STREET / 2
      for (let at = -20; at <= 20; at += 8) {
        for (const side of [-1, 1]) {
          if (random() < 0.5) tree(x + at, z + side * (kerb - 1))
          if (random() < 0.5) tree(x + side * (kerb - 1), z + at)
          if (random() < 0.35) car(plain, x + at, z + side * (kerb + 1.1), true, pick(CARS))
          if (random() < 0.35) car(plain, x + side * (kerb + 1.1), z + at, false, pick(CARS))
        }
      }
    }
  }
  for (const { x, z, size } of trees) plain.walls(around(x, z, 0.3, 0.3, 0, 2 + size * 0.5, '#6b5442'))
  return { facades: facades.build(), plain: plain.build(), trees }
}

/** Carro parado, em tamanho real: é ele que dá a noção de altura de quem olha de cima. */
function car(boxes: Boxes, x: number, z: number, alongX: boolean, color: string) {
  const [length, width] = alongX ? [4.2, 1.75] : [1.75, 4.2]
  boxes.solid(around(x, z, length, width, 0.25, 0.85, color))
  boxes.walls(around(x, z, length * (alongX ? 0.52 : 0.86), width * (alongX ? 0.86 : 0.52), 0.85, 1.4, '#20262b'))
  boxes.roof(around(x, z, length * (alongX ? 0.52 : 0.86), width * (alongX ? 0.86 : 0.52), 0.85, 1.4, color))
}

function treeTops(trees: Tree[]) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial(), trees.length)
  const place = new THREE.Matrix4()
  trees.forEach(({ x, z, size, color }, i) => {
    mesh.setMatrixAt(i, place.makeScale(size, size * 1.1, size).setPosition(x, 2 + size, z))
    mesh.setColorAt(i, new THREE.Color(color))
  })
  // As cópias se espalham além da esfera do desenho original.
  mesh.frustumCulled = false
  return mesh
}

export function Surroundings({ project }: { project: Project }) {
  const visible = useViewer((s) => s.surroundings)
  const floor = useFloor()
  const [cx, cz] = centerInMeters(useMemo(() => projectBounds(project), [project.walls]))
  const street = BASE - toMeters(heightAboveStreet(project, floor))

  if (!visible) {
    return (
      <mesh position={[cx, BASE, cz]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#c9cfc4" roughness={0.95} />
      </mesh>
    )
  }
  return (
    <>
      <Neighbourhood position={[cx, street, cz]} />
      {floor > 0 && <Tower project={project} floor={floor} />}
    </>
  )
}

function useFacade() {
  const night = useViewer((s) => s.night)
  const { map, lit } = useMemo(() => facadeTextures(FACADE_CELLS), [])
  useEffect(() => () => {
    map.dispose()
    lit.dispose()
  }, [map, lit])
  return <meshLambertMaterial map={map} vertexColors emissiveMap={lit} emissive="#ffffff" emissiveIntensity={night ? 0.9 : 0} />
}

function Neighbourhood({ position }: { position: [number, number, number] }) {
  const { facades, plain, tops } = useMemo(() => {
    const { trees, ...rest } = neighbourhood()
    return { ...rest, tops: treeTops(trees) }
  }, [])
  const ground = useMemo(() => {
    const texture = streetTexture(BLOCK, STREET, SIDEWALK)
    texture.repeat.set(GROUND_BLOCKS, GROUND_BLOCKS)
    return texture
  }, [])
  useEffect(() => () => {
    facades.dispose()
    plain.dispose()
    tops.geometry.dispose()
    ;(tops.material as THREE.Material).dispose()
    tops.dispose()
    ground.dispose()
  }, [facades, plain, tops, ground])
  const facade = useFacade()

  return (
    <group position={position}>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[BLOCK * GROUND_BLOCKS, BLOCK * GROUND_BLOCKS]} />
        <meshLambertMaterial map={ground} />
      </mesh>
      <mesh geometry={facades}>{facade}</mesh>
      <mesh geometry={plain}><meshLambertMaterial vertexColors /></mesh>
      <primitive object={tops} />
    </group>
  )
}

/** Os andares de baixo e a laje dos vizinhos, com o hall quando há teto. */
function Tower({ project, floor }: { project: Project; floor: number }) {
  const hasCeiling = useViewer((s) => s.ceiling)
  const { walls, roof } = useMemo(() => {
    const { minX, maxX, minY, maxY } = buildingBounds(project)
    const box: Box = {
      x: [toMeters(minX), toMeters(maxX)], z: [toMeters(minY), toMeters(maxY)],
      y: [BASE - toMeters(heightAboveStreet(project, floor)), BASE], color: '#e6dfd3',
    }
    const [walls, roof] = [new Boxes(), new Boxes()]
    walls.walls(box, floor)
    roof.roof({ ...box, color: '#b3aea5' })
    return { walls: walls.build(), roof: roof.build() }
  }, [project.walls, project.openings, project.rooms, project.ceilingHeight, floor])
  useEffect(() => () => {
    walls.dispose()
    roof.dispose()
  }, [walls, roof])
  const facade = useFacade()

  return (
    <>
      <mesh geometry={walls}>{facade}</mesh>
      <mesh geometry={roof} receiveShadow><meshLambertMaterial vertexColors /></mesh>
      {hasCeiling && <HallWay project={project} />}
    </>
  )
}

const HALL_WALL = 0.05

/** O hall do andar, atrás da porta de entrada. Só existe com teto: de cima, ele taparia a seta da entrada. */
function HallWay({ project }: { project: Project }) {
  const hall = useMemo(() => hallOf(project), [project.walls, project.openings, project.rooms])
  if (!hall) return null
  const [x, z] = hall.center.map(toMeters)
  const [depth, before, after] = [hall.depth, hall.before, hall.after].map(toMeters)
  const height = toMeters(project.ceilingHeight)
  const width = before + after
  // No grupo, z sai do apartamento e x corre ao longo da parede.
  const turn = Math.atan2(hall.outward[0], hall.outward[1])
  const alongX = Math.cos(turn) * hall.along[0] - Math.sin(turn) * hall.along[1]
  const middle = (alongX * (after - before)) / 2
  const wall = <meshStandardMaterial color="#e4ddd1" roughness={0.95} side={THREE.DoubleSide} />
  return (
    <group position={[x, 0, z]} rotation-y={turn}>
      <mesh position={[middle, 0.002, depth / 2]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color="#a8a29a" roughness={0.6} />
      </mesh>
      <mesh position={[middle, height + HALL_WALL / 2, depth / 2]} castShadow>
        <boxGeometry args={[width, HALL_WALL, depth]} />
        {wall}
      </mesh>
      <mesh position={[middle, height / 2, depth - HALL_WALL / 2]} castShadow>
        <boxGeometry args={[width, height, HALL_WALL]} />
        {wall}
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[middle + (side * (width - HALL_WALL)) / 2, height / 2, depth / 2]} castShadow>
          <boxGeometry args={[HALL_WALL, height, depth]} />
          {wall}
        </mesh>
      ))}
    </group>
  )
}
