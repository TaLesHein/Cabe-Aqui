import { add, direction, wallFootprint } from './geometry'
import type { Door, Opening, Point, Project, SlidingDoor, Wall } from './schema'

/** Trecho de parede: contorno no chão e as alturas em que começa e termina. */
export type WallPiece = { id: string; footprint: Point[]; bottom: number; top: number }

/** Retângulo de um trecho do vão, de `from` a `to` ao longo dele, na espessura da parede. */
export function openingFootprint(opening: Opening, wall: Wall, from = 0, to = opening.width): Point[] {
  const dir = direction(wall.a, wall.b)
  const left: Point = [dir[1], -dir[0]]
  const start = add(wall.a, dir, opening.offset + from)
  const end = add(wall.a, dir, opening.offset + to)
  const half = wall.thickness / 2
  return [add(start, left, half), add(end, left, half), add(end, left, -half), add(start, left, -half)]
}

/** Área que a folha varre ao abrir, como o arco desenhado nas plantas. O primeiro ponto é a dobradiça. */
export function doorSwing(door: Door, wall: Wall): Point[] {
  const STEPS = 8
  const dir = direction(wall.a, wall.b)
  const side = door.opensTo === 'left' ? 1 : -1
  const out: Point = [dir[1] * side, -dir[0] * side]
  const [hingeAt, sign] = door.hinge === 'start' ? [door.offset, 1] : [door.offset + door.width, -1]
  const hinge = add(add(wall.a, dir, hingeAt), out, wall.thickness / 2)
  const arc = Array.from({ length: STEPS + 1 }, (_, i) => {
    const angle = (i / STEPS) * (Math.PI / 2)
    return add(add(hinge, dir, sign * Math.cos(angle) * door.width), out, Math.sin(angle) * door.width)
  })
  return [hinge, ...arc]
}

/**
 * Corta a parede nos vãos: trechos inteiros entre eles, peitoril embaixo e verga em cima.
 * As pontas continuam em meia-esquadria, para os cantos do apartamento não mudarem.
 */
export function wallPieces(wall: Wall, project: Project): WallPiece[] {
  const height = wall.height ?? project.ceilingHeight
  const [aLeft, bRight, bLeft, aRight] = wallFootprint(wall, project.walls)
  const openings = project.openings.filter((o) => o.wall === wall.id).sort((p, q) => p.offset - q.offset)

  const pieces: WallPiece[] = []
  let left = aLeft
  let right = aRight
  for (const o of openings) {
    const [startLeft, endLeft, endRight, startRight] = openingFootprint(o, wall)
    if (o.offset > 0) {
      pieces.push({ id: `${o.id}-antes`, footprint: [left, startLeft, startRight, right], bottom: 0, top: height })
    }
    const footprint = [startLeft, endLeft, endRight, startRight]
    if (o.sill > 0) pieces.push({ id: `${o.id}-peitoril`, footprint, bottom: 0, top: o.sill })
    const head = o.sill + o.height
    if (head < height) pieces.push({ id: `${o.id}-verga`, footprint, bottom: head, top: height })
    left = endLeft
    right = endRight
  }
  pieces.push({ id: `${wall.id}-fim`, footprint: [left, bRight, bLeft, right], bottom: 0, top: height })
  return pieces
}

/** Portas que a pessoa já abriu ou fechou; as demais seguem o estado inicial. */
export type DoorStates = Record<string, boolean>

export const isDoor = (o: Opening): o is Door | SlidingDoor => o.type !== 'window'

export const isDoorOpen = (door: Door | SlidingDoor, states: DoorStates) =>
  states[door.id] ?? !(door.type === 'door' && door.entrance)
