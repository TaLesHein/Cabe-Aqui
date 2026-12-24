import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  addOpening, addRoom, addWall, dragWall, drawOpening, looseEnds, moveOpening, moveOpeningEnd, moveWallEnd, pick, remove,
  ROOM_LABELS, setRoom, type Edit, type Selection,
} from '../model/editing'
import { add, dimensionLine, direction, freeArea, wallFootprint } from '../model/geometry'
import { doorSwing, openingFootprint } from '../model/openings'
import { isConvex, projection, unprojection } from '../model/projection'
import type { Point, Project, Room } from '../model/schema'
import type { PlanImage } from '../reader/image'
import { lineLength, straightLine, type Line, type Reference } from '../reader/manual'
import type { Reading } from '../reader/reading'

export type Tool = 'select' | 'door' | 'sliding-door' | 'window' | 'wall' | 'room' | 'erase' | 'fit'

type Props = {
  image: PlanImage
  reading: Reading
  /** Com as medidas em foco, a foto só mostra; com o desenho em foco, ela edita. */
  editable: boolean
  tool: Tool
  /** De onde vem a escala; null quando a planta veio de uma leitura e os quatro pontos só a encaixam. */
  reference: Reference | null
  selection: Selection | null
  /** Cota em destaque, pelo nome. */
  measure: string | null
  label: string
  onSelect: (selection: Selection | null) => void
  /** Conserto terminado; `selection` é a peça que passa a ficar escolhida. */
  onEdit: (edit: Edit, selection: Selection | null) => void
  /** `isStart` vem só no primeiro movimento do arraste. */
  onMoveAnchor: (index: number, position: Point, isStart: boolean) => void
  /** Risco da escala terminado. `isNew` quando a pessoa riscou outra medida, em vez de ajustar uma ponta. */
  onLine: (line: Line, isNew: boolean) => void
}

type View = { zoom: number; x: number; y: number }
type Handle = 'body' | 'a' | 'b'
type Gesture =
  | { kind: 'pan'; view: View; start: Point; tap: boolean }
  | { kind: 'anchor'; index: number; start: Point; origin: Point; active: boolean }
  | { kind: 'move'; item: Selection; handle: Handle; start: Point; from: Point; active: boolean }
  | { kind: 'draw'; start: Point; from: Point }
  /** Risco da escala: `fixed` é a ponta parada, em fração da foto. */
  | { kind: 'line'; start: Point; fixed: Point; isNew: boolean }
/** Recado ou escolha ao lado do ponto em que a pessoa tocou, em pixels da moldura. */
type Callout = { at: Point; message: string } | { at: Point; room: Point }

const WHOLE: View = { zoom: 1, x: 0, y: 0 }
const MAX_ZOOM = 6
const ZOOM_STEP = 1.6
/** Movimento, em pixels, que separa um toque de um arraste. */
const DRAG = 5
/** Distância em que a peça gruda no alinhamento das outras, em pixels de tela e no máximo em mm. */
const SNAP = 8
const MAX_SNAP = 150
/** Menor risco de escala, em pixels de tela: menor que isso, o erro da mão pesa demais. */
const MIN_LINE = 30
const KEY_STEP = 0.002
const KEY_MM = 10
const ARROWS: Record<string, Point> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}
/** Menor tamanho, em pixels de tela, da unidade de desenho: mantém os nomes com 11 px no celular. */
const MIN_UNIT = 6.5
const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const same = (a: Selection | null, b: Selection) => a?.kind === b.kind && a.id === b.id

/** Aplica o arraste de `from` até `to`, sempre a partir do projeto do começo do gesto. */
function dragged(project: Project, { kind, id }: Selection, handle: Handle, from: Point, to: Point, snap: number): Edit {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  if (kind === 'room') {
    const [x, y] = project.rooms.find((r) => r.id === id)!.point
    return setRoom(project, id, { point: [x + dx, y + dy] })
  }
  if (kind === 'opening') {
    if (handle !== 'body') return moveOpeningEnd(project, id, handle, to)
    const opening = project.openings.find((o) => o.id === id)!
    const wall = project.walls.find((w) => w.id === opening.wall)!
    const [x, y] = add(wall.a, direction(wall.a, wall.b), opening.offset + opening.width / 2)
    return moveOpening(project, id, [x + dx, y + dy], 400)
  }
  const wall = project.walls.find((w) => w.id === id)!
  if (handle !== 'body') return moveWallEnd(project, id, handle, [wall[handle][0] + dx, wall[handle][1] + dy], snap)
  return dragWall(project, id, [dx, dy], snap)
}

/** As duas pontas da peça escolhida, por onde ela estica. */
function endsOf(project: Project, selection: Selection | null): [Point, Point] | null {
  if (selection?.kind === 'wall') {
    const wall = project.walls.find((w) => w.id === selection.id)
    return wall ? [wall.a, wall.b] : null
  }
  const opening = selection?.kind === 'opening' && project.openings.find((o) => o.id === selection.id)
  if (!opening) return null
  const wall = project.walls.find((w) => w.id === opening.wall)!
  const dir = direction(wall.a, wall.b)
  return [add(wall.a, dir, opening.offset), add(wall.a, dir, opening.offset + opening.width)]
}

/** A leitura desenhada sobre a foto. Toques e arrastes viram consertos no modelo, em mm. */
export function PlanOverlay(props: Props) {
  const { image, reading, editable, tool, reference, selection, measure, label, onSelect, onEdit, onMoveAnchor, onLine } = props
  const { anchors } = reading
  const { width, height } = image
  const frame = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | null>(null)
  const [view, setView] = useState(WHOLE)
  const [frameWidth, setFrameWidth] = useState(0)
  /** Resultado do arraste em andamento; vale para desenhar, mas só vira conserto ao soltar. */
  const [preview, setPreview] = useState<Edit | null>(null)
  const [drawnLine, setDrawnLine] = useState<Line | null>(null)
  const [callout, setCallout] = useState<Callout | null>(null)
  useEffect(() => setCallout(null), [tool, editable])
  const isOpeningTool = tool === 'door' || tool === 'sliding-door' || tool === 'window'
  const project = preview?.ok ? preview.project : reading.project

  // Traços e letras em proporção à foto e ao zoom, para terem sempre o mesmo tamanho na tela.
  const unit = Math.max(Math.max(width, height) / 100, (MIN_UNIT * width) / (frameWidth || width)) / view.zoom
  const [toImage, toPlan] = useMemo(() => {
    const [plan, photo] = [anchors.map((a) => a.plan), anchors.map((a) => a.image)]
    const place = projection(plan, photo)
    const onPhoto = place && ((p: Point): Point => {
      const [u, v] = place(p)
      return [u * width, v * height]
    })
    return [onPhoto, unprojection(plan, photo)]
  }, [anchors, width, height])

  const path = (points: Point[]) => (toImage ? points.map((p) => toImage(p).map((v) => v.toFixed(1)).join()).join(' ') : '')

  const toFraction = ([x, y]: Point): Point => {
    const box = svg.current!.getBoundingClientRect()
    return [(x - box.left) / box.width, (y - box.top) / box.height]
  }
  const planAt = (screen: Point) => toPlan?.(toFraction(screen)) ?? null
  /** Quantos mm da planta cabem em `pixels` da tela, perto daquele ponto. */
  const reachAt = ([x, y]: Point, pixels: number) => {
    const [p, q] = [planAt([x, y]), planAt([x + pixels, y])]
    return p && q ? Math.hypot(q[0] - p[0], q[1] - p[1]) : 0
  }
  const snapAt = (screen: Point) => Math.min(MAX_SNAP, reachAt(screen, SNAP))

  const place = ({ zoom, x, y }: View): View => {
    const box = frame.current!
    const z = clamp(zoom, 1, MAX_ZOOM)
    return { zoom: z, x: clamp(x, box.clientWidth * (1 - z), 0), y: clamp(y, box.clientHeight * (1 - z), 0) }
  }
  /** Aproxima mantendo parado o ponto da foto que está sob `screen`. */
  const zoomAt = (from: View, factor: number, screen: Point, to = screen) => {
    const box = frame.current!.getBoundingClientRect()
    const zoom = clamp(from.zoom * factor, 1, MAX_ZOOM)
    const k = zoom / from.zoom
    setView(place({ zoom, x: to[0] - box.left - (screen[0] - box.left - from.x) * k, y: to[1] - box.top - (screen[1] - box.top - from.y) * k }))
  }
  const zoomBy = (factor: number) => {
    const box = frame.current!.getBoundingClientRect()
    zoomAt(view, factor, [box.left + box.width / 2, box.top + box.height / 2])
  }

  // O React escuta a roda do mouse sem deixar impedir a rolagem; por isso o ouvinte é direto.
  const latest = useRef({ view, zoomAt, place })
  latest.current = { view, zoomAt, place }
  useEffect(() => {
    const element = frame.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      latest.current.zoomAt(latest.current.view, Math.exp(-e.deltaY * 0.0015), [e.clientX, e.clientY])
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    // Ao girar o celular, a foto muda de tamanho e não pode sobrar vazio na borda.
    const resize = new ResizeObserver(() => {
      setFrameWidth(element.clientWidth)
      setView((v) => latest.current.place(v))
    })
    resize.observe(element)
    return () => {
      element.removeEventListener('wheel', onWheel)
      resize.disconnect()
    }
  }, [])

  const calloutAt = ([x, y]: Point): Point => {
    const box = frame.current!.getBoundingClientRect()
    return [x - box.left, y - box.top]
  }
  /** Termina um conserto. Se não deu, o motivo aparece onde a pessoa está olhando. */
  const commit = (edit: Edit, next: Selection | null, screen: Point) => {
    if (edit.ok) onEdit(edit, next)
    else setCallout({ at: calloutAt(screen), message: edit.message })
  }

  /** Ponta da peça escolhida que está sob o dedo. */
  const handleAt = (screen: Point, reach: number): Handle => {
    const ends = endsOf(reading.project, selection)
    if (!ends || !toImage) return 'body'
    const box = svg.current!.getBoundingClientRect()
    const [a, b] = ends.map((p): Point => {
      const [x, y] = toImage(p)
      return [box.left + (x / width) * box.width, box.top + (y / height) * box.height]
    })
    const [toA, toB] = [a, b].map((p) => Math.hypot(p[0] - screen[0], p[1] - screen[1]))
    // Numa parede curta na tela, as pontas não podem ocupar o lugar de pegá-la pelo meio.
    const limit = Math.min(reach, Math.hypot(a[0] - b[0], a[1] - b[1]) / 4)
    if (Math.min(toA, toB) > limit) return 'body'
    return toA < toB ? 'a' : 'b'
  }

  const pinch = useRef<{ view: View; distance: number; middle: Point } | null>(null)
  const pinchNow = () => {
    const [[ax, ay], [bx, by]] = [...pointers.current.values()]
    return { distance: Math.hypot(ax - bx, ay - by), middle: [(ax + bx) / 2, (ay + by) / 2] as Point }
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const screen: Point = [e.clientX, e.clientY]
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, screen)
    setCallout(null)
    if (pointers.current.size === 2) {
      // Segundo dedo: era para aproximar, não para mover a peça.
      gesture.current = null
      setPreview(null)
      setDrawnLine(null)
      pinch.current = { view, ...pinchNow() }
      return
    }
    if (pointers.current.size > 2) return

    const pan: Gesture = { kind: 'pan', view, start: screen, tap: true }
    gesture.current = pan
    const from = planAt(screen)
    if (!editable || !from) return
    const touch = e.pointerType !== 'mouse'
    if (tool === 'fit' && reference?.kind === 'line') {
      const { line } = reference
      const box = svg.current!.getBoundingClientRect()
      const far = (line ?? []).map(([u, v]) => Math.hypot(box.left + u * box.width - screen[0], box.top + v * box.height - screen[1]))
      const end = far.indexOf(Math.min(...far))
      const isEnd = line !== null && far[end] <= (touch ? 24 : 14)
      gesture.current = { kind: 'line', start: screen, fixed: isEnd ? line[1 - end] : toFraction(screen), isNew: !isEnd }
    } else if (tool === 'fit') {
      const box = svg.current!.getBoundingClientRect()
      const distances = anchors.map((a) =>
        Math.hypot(box.left + a.image[0] * box.width - screen[0], box.top + a.image[1] * box.height - screen[1]))
      const index = distances.indexOf(Math.min(...distances))
      if (distances[index] <= (touch ? 28 : 16)) {
        gesture.current = { kind: 'anchor', index, start: screen, origin: anchors[index].image, active: false }
      }
    } else if (tool === 'wall') {
      gesture.current = { kind: 'draw', start: screen, from }
    } else if (isOpeningTool) {
      // Em cima de uma porta ou janela que já existe, o arraste mexe nela, em vez de riscar outra.
      const handle = handleAt(screen, touch ? 22 : 12)
      const found = handle !== 'body' ? selection : pick(reading.project, from, reachAt(screen, touch ? 22 : 10))
      gesture.current = found?.kind === 'opening'
        ? { kind: 'move', item: found, handle, start: screen, from, active: false }
        : { kind: 'draw', start: screen, from }
    } else if (tool === 'select') {
      const handle = handleAt(screen, touch ? 22 : 12)
      const item = handle !== 'body' ? selection : pick(reading.project, from, reachAt(screen, touch ? 22 : 10))
      // No toque, só se arrasta o que já está escolhido: evita mexer numa parede ao mover a foto.
      if (item && (!touch || same(selection, item))) {
        gesture.current = { kind: 'move', item, handle, start: screen, from, active: false }
      }
    }
  }

  /** O que o arraste faz se terminar em `screen`. */
  const resultAt = (g: Extract<Gesture, { kind: 'move' | 'draw' }>, screen: Point): Edit | null => {
    const to = planAt(screen)
    if (!to) return null
    return g.kind === 'move'
      ? dragged(reading.project, g.item, g.handle, g.from, to, snapAt(screen))
      : isOpeningTool ? drawOpening(reading.project, tool, g.from, to, reachAt(screen, 24)) : addWall(reading.project, g.from, to, snapAt(screen))
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    const screen: Point = [e.clientX, e.clientY]
    pointers.current.set(e.pointerId, screen)
    if (pinch.current) {
      if (pointers.current.size < 2) return
      const { distance, middle } = pinchNow()
      zoomAt(pinch.current.view, distance / pinch.current.distance, pinch.current.middle, middle)
      return
    }
    const g = gesture.current
    if (!g) return
    if (g.kind === 'anchor') {
      // O ponto anda junto do dedo sem saltar para baixo dele, para a pessoa ver onde está mirando.
      const [from, to] = [toFraction(g.start), toFraction(screen)]
      moveAnchor(g.index, [g.origin[0] + to[0] - from[0], g.origin[1] + to[1] - from[1]], !g.active)
      g.active = true
      return
    }
    if (g.kind === 'line') return setDrawnLine(lineTo(g.fixed, screen))
    const far = Math.hypot(screen[0] - g.start[0], screen[1] - g.start[1]) > DRAG
    if (g.kind === 'pan') {
      if (far) g.tap = false
      if (!g.tap) setView(place({ ...g.view, x: g.view.x + screen[0] - g.start[0], y: g.view.y + screen[1] - g.start[1] }))
      return
    }
    if (g.kind === 'move') {
      if (!g.active && !far) return
      if (!g.active) onSelect(g.item)
      g.active = true
    }
    const next = resultAt(g, screen)
    if (!next) return
    // Onde a peça não cabe, o desenho fica no último lugar em que coube.
    setPreview((last) => (next.ok || !last?.ok ? next : last))
  }

  /** Numa foto que a IA leu, as paredes podem estar tortas na imagem, e o risco segue o dedo. */
  const lineTo = (fixed: Point, screen: Point): Line => {
    const line: Line = [fixed, toFraction(screen).map((v) => clamp(v)) as Point]
    return reference?.kind === 'line' && reference.fitted ? line : straightLine(image, line)
  }

  const finish = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    pointers.current.delete(e.pointerId)
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null
      return
    }
    const g = gesture.current
    gesture.current = null
    setPreview(null)
    setDrawnLine(null)
    if (!g || cancelled || g.kind === 'anchor') return
    const screen: Point = [e.clientX, e.clientY]

    if (g.kind === 'line') {
      const line = lineTo(g.fixed, screen)
      const box = svg.current!.getBoundingClientRect()
      if ((lineLength(image, line) / width) * box.width >= MIN_LINE) onLine(line, g.isNew)
      else setCallout({ at: calloutAt(screen), message: 'Arraste de uma ponta à outra da medida' })
      return
    }
    const isTap = Math.hypot(screen[0] - g.start[0], screen[1] - g.start[1]) <= DRAG
    if ((g.kind === 'draw' && !(isTap && isOpeningTool)) || g.kind === 'move') {
      if (g.kind === 'move' && !g.active) {
        // Tocar sem arrastar é escolher: a bolinha da parede escolhida não pode esconder a vizinha curta.
        const reach = reachAt(screen, e.pointerType === 'mouse' ? 10 : 22)
        return onSelect(pick(reading.project, g.from, reach) ?? g.item)
      }
      // O último movimento pode não ter sido desenhado ainda: vale onde o dedo soltou.
      const last = resultAt(g, screen)
      const edit = last?.ok || !preview?.ok ? last : preview
      if (edit) commit(edit, g.kind === 'move' ? g.item : edit.ok ? { kind: isOpeningTool ? 'opening' : 'wall', id: edit.id } : null, screen)
    } else if ((g.kind === 'draw' || g.tap) && editable) {
      const at = planAt(screen)
      if (!at) return
      const reach = reachAt(screen, e.pointerType === 'mouse' ? 12 : 24)
      const found = pick(reading.project, at, reach)
      if (tool === 'select') onSelect(found)
      else if (tool === 'erase') {
        if (found) commit(remove(reading.project, found), null, screen)
      } else if (found && found.kind === (tool === 'room' ? 'room' : 'opening')) {
        // Já existe um ali: a pessoa quer mudá-lo, não pôr outro em cima.
        onSelect(found)
      } else if (tool === 'room') {
        const edit = addRoom(reading.project, at)
        if (edit.ok) setCallout({ at: calloutAt(screen), room: at })
        else commit(edit, null, screen)
      } else if (tool !== 'fit' && tool !== 'wall') {
        const edit = addOpening(reading.project, tool, at, reach)
        commit(edit, edit.ok ? { kind: 'opening', id: edit.id } : null, screen)
      }
    }
  }

  const moveAnchor = (index: number, [u, v]: Point, isStart: boolean) => {
    const position: Point = [clamp(u), clamp(v)]
    if (isConvex(anchors.map((a, i) => (i === index ? position : a.image)))) onMoveAnchor(index, position, isStart)
  }
  const nudgeAnchor = (index: number) => (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    const [u, v] = anchors[index].image
    moveAnchor(index, [u + arrow[0] * KEY_STEP, v + arrow[1] * KEY_STEP], true)
  }

  /** O que cada peça precisa para ser escolhida, movida e apagada também pelo teclado. */
  const piece = (item: Selection, name: string) =>
    editable && tool === 'select'
      ? {
          role: 'button',
          tabIndex: 0,
          'aria-label': name,
          'aria-pressed': same(selection, item),
          onKeyDown: (e: KeyboardEvent) => {
            const arrow = ARROWS[e.key]
            if (e.key === 'Enter' || e.key === ' ') onSelect(item)
            else if (e.key === 'Delete' || e.key === 'Backspace') onEdit(remove(reading.project, item), null)
            else if (arrow) onEdit(dragged(reading.project, item, 'body', [0, 0], [arrow[0] * KEY_MM, arrow[1] * KEY_MM], 0), item)
            else return
            e.preventDefault()
          },
        }
      : {}

  const dimension = !editable && project.dimensions.find((d) => d.name === measure)
  const line = dimension && toImage && dimensionLine(project, dimension)?.map(toImage)
  const chosen = (item: Selection) => (editable && same(selection, item) ? ' chosen' : '')
  const canStretch = tool === 'select' || (isOpeningTool && selection?.kind === 'opening')
  const chosenEnds = editable && canStretch ? endsOf(project, selection) : null
  const scaleLine = editable && tool === 'fit' && reference?.kind === 'line' ? drawnLine ?? reference.line : null
  const gaps = useMemo(() => {
    const isOpen = tool === 'wall' || isOpeningTool || tool === 'room' || project.rooms.some((r) => freeArea(project, r.point) === null)
    return editable && isOpen ? looseEnds(project) : []
  }, [project, editable, tool])

  return (
    <div className="plan" style={{ aspectRatio: `${width} / ${height}`, '--ratio': width / height } as React.CSSProperties}>
      <div
        ref={frame}
        className={`plan-frame ${!editable ? '' : tool === 'fit' && reference?.kind === 'line' ? 'line' : tool}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
      >
        <div className="plan-content" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          <img src={image.url} alt="Planta enviada" draggable={false} />
          <svg ref={svg} viewBox={`0 0 ${width} ${height}`}>
            {project.walls.map((w, i) => (
              <polygon
                key={w.id}
                className={`wall${chosen({ kind: 'wall', id: w.id })}`}
                points={path(wallFootprint(w, project.walls))}
                strokeWidth={unit * 0.15}
                {...piece({ kind: 'wall', id: w.id }, `Parede ${i + 1}`)}
              />
            ))}
            {project.openings.map((o) => {
              const wall = project.walls.find((w) => w.id === o.wall)!
              const kind = o.type === 'window' ? 'window' : 'door'
              const name = o.type === 'window' ? 'Janela' : o.type === 'door' && o.entrance ? 'Porta de entrada' : 'Porta'
              return (
                <g key={o.id} className={`opening ${kind}${chosen({ kind: 'opening', id: o.id })}`} {...piece({ kind: 'opening', id: o.id }, name)}>
                  {o.type === 'door' && <polygon className="swing" points={path(doorSwing(o, wall))} strokeWidth={unit * 0.2} />}
                  <polygon points={path(openingFootprint(o, wall))} strokeWidth={unit * 0.4} />
                </g>
              )
            })}
            {!line && toImage && project.rooms.map((r) => {
              const [x, y] = toImage(r.point)
              return (
                <text
                  key={r.id}
                  className={`room${chosen({ kind: 'room', id: r.id })}`}
                  x={x}
                  y={y}
                  dominantBaseline="middle"
                  fontSize={unit * 1.7}
                  strokeWidth={unit * 0.4}
                  {...piece({ kind: 'room', id: r.id }, `Cômodo ${r.name}`)}
                >
                  {r.name}
                </text>
              )
            })}
            {toImage && project.openings.map((o) => {
              if (o.type !== 'door' || !o.entrance) return null
              const wall = project.walls.find((w) => w.id === o.wall)!
              const [x, y] = toImage(add(wall.a, direction(wall.a, wall.b), o.offset + o.width / 2))
              return <text key={o.id} className="entrance" x={x} y={y - unit * 1.4} fontSize={unit * 1.5} strokeWidth={unit * 0.4}>Entrada</text>
            })}
            {toImage && gaps.map((p, i) => {
              const [x, y] = toImage(p)
              return <circle key={i} className="gap" cx={x} cy={y} r={unit * 1.3} strokeWidth={unit * 0.4} />
            })}
            {chosenEnds && toImage && chosenEnds.map((p, i) => {
              const [x, y] = toImage(p)
              return <circle key={i} className="end" cx={x} cy={y} r={unit * 1.1} strokeWidth={unit * 0.35} />
            })}
            {line && (
              <g className="measure">
                <line x1={line[0][0]} y1={line[0][1]} x2={line[1][0]} y2={line[1][1]} strokeWidth={unit * 0.6} />
                {line.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={unit * 0.8} />)}
                <text
                  x={(line[0][0] + line[1][0]) / 2}
                  y={(line[0][1] + line[1][1]) / 2 - unit}
                  fontSize={unit * 2.6}
                  strokeWidth={unit * 0.6}
                >
                  {label}
                </text>
              </g>
            )}
            {scaleLine && (
              <g className="scale-line">
                <line x1={scaleLine[0][0] * width} y1={scaleLine[0][1] * height} x2={scaleLine[1][0] * width} y2={scaleLine[1][1] * height} strokeWidth={unit * 0.5} />
                {scaleLine.map(([u, v], i) => <circle key={i} cx={u * width} cy={v * height} r={unit * 1.1} strokeWidth={unit * 0.35} />)}
              </g>
            )}
            {editable && tool === 'fit' && reference?.kind === 'corners' && (
              <g className="reference">
                <polygon points={anchors.map(({ image: [u, v] }) => `${u * width},${v * height}`).join(' ')} strokeWidth={unit * 0.35} />
                {['Largura', 'Profundidade'].map((name, i) => {
                  const [[u0, v0], [u1, v1]] = [anchors[i].image, anchors[i + 1].image]
                  return (
                    <text key={name} x={((u0 + u1) / 2) * width} y={((v0 + v1) / 2) * height - unit} fontSize={unit * 1.7} strokeWidth={unit * 0.4}>
                      {name}
                    </text>
                  )
                })}
              </g>
            )}
            {editable && tool === 'fit' && reference?.kind !== 'line' && anchors.map((a, i) => (
              <circle
                key={i}
                className="dot"
                role="button"
                tabIndex={0}
                aria-label={`Canto ${i + 1} do encaixe. Use as setas para mover`}
                cx={a.image[0] * width}
                cy={a.image[1] * height}
                r={unit * 1.5}
                strokeWidth={unit * 0.4}
                onKeyDown={nudgeAnchor(i)}
              />
            ))}
          </svg>
        </div>
      </div>
      {preview && !preview.ok && gesture.current?.kind === 'move' && gesture.current.active && <p className="plan-message">{preview.message}</p>}
      {callout && (
        <div
          className={`callout${callout.at[1] < 150 ? ' below' : ''}`}
          style={{ '--x': `${callout.at[0]}px`, top: callout.at[1] } as React.CSSProperties}
          role={'message' in callout ? 'alert' : 'group'}
          aria-label={'room' in callout ? 'Que cômodo é este?' : undefined}
        >
          {'message' in callout ? `${callout.message}.` : (
            <>
              <strong>Que cômodo é este?</strong>
              {Object.entries(ROOM_LABELS).map(([type, name]) => (
                <button
                  key={type}
                  onClick={() => {
                    const edit = addRoom(reading.project, callout.room, type as Room['type'])
                    setCallout(null)
                    onEdit(edit, edit.ok ? { kind: 'room', id: edit.id } : null)
                  }}
                >
                  {name}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <div className="zoom">
        <button aria-label="Aproximar" disabled={view.zoom >= MAX_ZOOM} onClick={() => zoomBy(ZOOM_STEP)}>+</button>
        <button aria-label="Afastar" disabled={view.zoom <= 1} onClick={() => zoomBy(1 / ZOOM_STEP)}>−</button>
      </div>
    </div>
  )
}
