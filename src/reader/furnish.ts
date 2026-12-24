import { setRoom } from '../model/editing'
import { collide, furnitureFootprint, swingArea } from '../model/furniture'
import { covers, freeArea, polygonArea } from '../model/geometry'
import { projection } from '../model/projection'
import type { Door, Furniture, Point, Project, Room } from '../model/schema'
import type { Model } from './model'
import { findPieces, type Kind } from './pieces'
import type { Pixels } from './pixels'
import { piecesOnPlan, placePieces, toPhoto } from './place'
import type { Reading } from './reading'

/** Lado da imagem com que a IA dos móveis foi treinada, e quantos mm cada ponto dela pode ter. */
export const FURNITURE_SIDE = 512
const FINEST = 19
const MARGIN = 300

/**
 * A planta vista de frente, sempre em escala parecida: uma cama ocupa os mesmos pontos em qualquer foto.
 * Só dá para fazer isso porque as paredes já foram lidas.
 */
export function upright(image: Pixels, { anchors }: Reading): { image: Pixels; scale: number; origin: Point } | null {
  const plan = anchors.map((a) => a.plan)
  const project = projection(plan, anchors.map((a) => a.image))
  if (!project) return null
  const [xs, ys] = [plan.map((p) => p[0]), plan.map((p) => p[1])]
  const origin: Point = [Math.min(...xs) - MARGIN, Math.min(...ys) - MARGIN]
  const [w, h] = [Math.max(...xs) + MARGIN - origin[0], Math.max(...ys) + MARGIN - origin[1]]
  const scale = Math.max(FINEST, Math.max(w, h) / FURNITURE_SIDE)
  const [width, height] = [w, h].map((v) => Math.min(FURNITURE_SIDE, Math.ceil(v / scale)))
  const data = new Uint8ClampedArray(width * height * 4)
  // Cada ponto é a média de nove da foto: pegar um só faria as linhas finas sumirem.
  const steps = [1 / 6, 1 / 2, 5 / 6]
  const clamp = (v: number, size: number) => Math.max(0, Math.min(size - 1, Math.floor(v * size)))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0]
      for (const dy of steps) for (const dx of steps) {
        const [u, v] = project([origin[0] + (x + dx) * scale, origin[1] + (y + dy) * scale])
        const i = (clamp(v, image.height) * image.width + clamp(u, image.width)) * 4
        for (let c = 0; c < 3; c++) sum[c] += image.data[i + c]
      }
      data.set([sum[0] / 9, sum[1] / 9, sum[2] / 9, 255], (y * width + x) * 4)
    }
  }
  return { image: { width, height, data }, scale, origin }
}

const wallOf = (project: Project, id: string) => project.walls.find((w) => w.id === id)!

/** Banheiro maior que isto, em mm², é um quarto em que a pintura errou. */
const LARGEST_BATHROOM = 9e6

/** O móvel diz o que o cômodo é, melhor que o tamanho dele. A sala fica: num estúdio, ela tem cama e fogão. */
function nameByPieces(reading: Reading): Project {
  const pieces = piecesOnPlan(reading)
  return reading.project.rooms.reduce((current, room) => {
    if (room.type === 'balcony' || room.type === 'living') return current
    const area = freeArea(current, room.point) ?? []
    const isSmall = area.reduce((sum, p) => sum + polygonArea(p), 0) < LARGEST_BATHROOM
    const inside = pieces.filter(({ box }) => covers(area, [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]))
    const has = (...kinds: Kind[]) => inside.some((p) => kinds.includes(p.kind))
    const type: Room['type'] | null = has('bed') ? 'bedroom'
      : has('stove') ? 'kitchen'
      : has('toilet', 'shower') && isSmall ? 'bathroom'
      : has('washer') ? 'laundry'
      : null
    const edit = type && type !== room.type ? setRoom(current, room.id, { type }) : null
    return edit?.ok ? edit.project : current
  }, reading.project)
}

/** A leitura não vê para onde a porta abre. Se o palpite bate num móvel e o contrário não, vale o contrário. */
function turnDoors(project: Project, furniture: Furniture[]): Project {
  const solid = furniture.filter((f) => f.type !== 'rug' && f.type !== 'chair').map((f) => furnitureFootprint(f, wallOf(project, f.wall)))
  return {
    ...project,
    openings: project.openings.map((o) => {
      if (o.type !== 'door') return o
      const hits = (door: Door) => solid.filter((s) => collide(swingArea(door, wallOf(project, o.wall)), s)).length
      const hinges = [o.hinge, o.hinge === 'start' ? 'end' : 'start'] as const
      const sides = [o.opensTo, o.opensTo === 'left' ? 'right' : 'left'] as const
      const ways = sides.flatMap((opensTo) => hinges.map((hinge): Door => ({ ...o, hinge, opensTo })))
      return ways.reduce((best, way) => (hits(way) < hits(best) ? way : best))
    }),
  }
}

/** Acrescenta à leitura das paredes os móveis desenhados na planta. */
export async function readFurniture(model: Model, photo: Pixels, reading: Reading): Promise<Reading> {
  const view = upright(photo, reading)
  if (!view) return reading
  const { scale, origin } = view
  const mm = (v: number, k: 0 | 1) => origin[k] + v * scale
  const seen = findPieces(await model(view.image), scale).map(({ kind, box: b, front, basin }) => ({
    kind, front,
    box: { x0: mm(b.x0, 0), y0: mm(b.y0, 1), x1: mm(b.x1, 0), y1: mm(b.y1, 1) },
    basin: basin && ([mm(basin[0], 0), mm(basin[1], 1)] as Point),
  }))
  const withPieces = { ...reading, pieces: toPhoto(seen, reading.anchors) }
  const named = { ...withPieces, project: nameByPieces(withPieces) }
  return { ...named, project: turnDoors(named.project, placePieces(named)) }
}
