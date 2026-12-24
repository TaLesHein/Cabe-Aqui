import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { dimensionLine, wallFootprint } from '../model/geometry'
import { openingFootprint } from '../model/openings'
import { projection } from '../model/projection'
import type { Point } from '../model/schema'
import type { PlanImage } from '../reader/image'
import type { Reading } from '../reader/reading'

type Props = {
  image: PlanImage
  reading: Reading
  /** Cota em destaque, pelo nome. */
  selected: string | null
  label: string
  onMoveAnchor: (index: number, position: Point) => void
}

const KEY_STEP = 0.002
const ARROWS: Record<string, Point> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}
const clamp = (v: number) => Math.max(0, Math.min(1, v))

/** A leitura desenhada sobre a imagem, com quatro cantos que a pessoa arrasta para encaixar. */
export function PlanOverlay({ image, reading, selected, label, onMoveAnchor }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const { project, anchors } = reading
  const { width, height } = image
  // Traços e letras em proporção à imagem: a tela é que muda de tamanho, não o desenho.
  const unit = Math.max(width, height) / 100

  const toImage = useMemo(() => {
    const place = projection(anchors.map((a) => a.plan), anchors.map((a) => a.image))
    return place && ((p: Point): Point => {
      const [u, v] = place(p)
      return [u * width, v * height]
    })
  }, [anchors, width, height])

  const path = (points: Point[]) => (toImage ? points.map((p) => toImage(p).map((v) => v.toFixed(1)).join()).join(' ') : '')
  const dimension = project.dimensions.find((d) => d.name === selected)
  const line = dimension && toImage && dimensionLine(project, dimension)?.map(toImage)

  const drag = (index: number) => (e: PointerEvent<SVGGElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const box = svg.current!.getBoundingClientRect()
    onMoveAnchor(index, [clamp((e.clientX - box.left) / box.width), clamp((e.clientY - box.top) / box.height)])
  }
  const nudge = (index: number) => (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    const [u, v] = anchors[index].image
    onMoveAnchor(index, [clamp(u + arrow[0] * KEY_STEP), clamp(v + arrow[1] * KEY_STEP)])
  }

  return (
    <div className="plan" style={{ aspectRatio: `${width} / ${height}`, '--ratio': width / height } as React.CSSProperties}>
      <img src={image.url} alt="Planta enviada" draggable={false} />
      <svg ref={svg} viewBox={`0 0 ${width} ${height}`}>
        {project.walls.map((w) => (
          <polygon key={w.id} className="wall" points={path(wallFootprint(w, project.walls))} strokeWidth={unit * 0.15} />
        ))}
        {project.openings.map((o) => (
          <polygon
            key={o.id}
            className={o.type === 'window' ? 'opening window' : 'opening door'}
            points={path(openingFootprint(o, project.walls.find((w) => w.id === o.wall)!))}
          />
        ))}
        {!line && toImage && project.rooms.map((r) => {
          const [x, y] = toImage(r.point)
          return <text key={r.id} x={x} y={y} fontSize={unit * 1.7} strokeWidth={unit * 0.4}>{r.name}</text>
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
        {anchors.map((a, i) => (
          <g
            key={i}
            className="anchor"
            role="button"
            tabIndex={0}
            aria-label={`Canto ${i + 1} do encaixe. Use as setas para mover`}
            transform={`translate(${a.image[0] * width} ${a.image[1] * height})`}
            onPointerDown={drag(i)}
            onPointerMove={drag(i)}
            onKeyDown={nudge(i)}
          >
            {/* Área invisível do tamanho de um dedo em volta do ponto */}
            <circle className="touch-area" r={unit * 6} />
            <circle className="dot" r={unit * 1.5} strokeWidth={unit * 0.4} />
          </g>
        ))}
      </svg>
    </div>
  )
}
