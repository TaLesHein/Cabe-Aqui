import { useState } from 'react'
import {
  addRoomDimensions, attachedTo, remove, ROOM_LABELS, setOpening, setRoom, setWall, type Edit, type Selection,
} from '../model/editing'
import type { Project, Room } from '../model/schema'
import { formatNumber, parseMeters } from './format'
import type { Tool } from './PlanOverlay'

const TOOLS: { tool: Tool; name: string; hint: string }[] = [
  { tool: 'select', name: 'Escolher', hint: 'Toque numa parede, porta, janela ou nome para mudar. Arraste para mover.' },
  { tool: 'door', name: 'Porta', hint: 'Toque na parede onde fica a porta.' },
  { tool: 'sliding-door', name: 'Porta de correr', hint: 'Toque na parede onde fica a porta de correr.' },
  { tool: 'window', name: 'Janela', hint: 'Toque na parede onde fica a janela.' },
  { tool: 'wall', name: 'Parede', hint: 'Arraste de uma ponta à outra da parede que falta. As pontas grudam nas paredes próximas.' },
  { tool: 'room', name: 'Cômodo', hint: 'Toque no meio do cômodo que falta.' },
  { tool: 'fit', name: 'Encaixar', hint: 'O desenho inteiro saiu do lugar? Arraste os quatro pontos até as paredes encaixarem.' },
]

type Props = {
  project: Project
  tool: Tool
  selection: Selection | null
  canUndo: boolean
  canRedo: boolean
  onTool: (tool: Tool) => void
  onEdit: (edit: Edit, selection: Selection | null) => void
  onUndo: () => void
  onRedo: () => void
}

/** Ferramentas de conserto e as opções da peça escolhida. */
export function EditToolbar({ project, tool, selection, canUndo, canRedo, onTool, onEdit, onUndo, onRedo }: Props) {
  return (
    <>
      <div className="tools" role="group" aria-label="Ferramentas">
        {TOOLS.map((t) => (
          <button className="btn" key={t.tool} aria-pressed={tool === t.tool} onClick={() => onTool(t.tool)}>{t.name}</button>
        ))}
        <button className="btn" disabled={!canUndo} onClick={onUndo}>Desfazer</button>
        <button className="btn" disabled={!canRedo} onClick={onRedo}>Refazer</button>
      </div>
      <p className="hint">{TOOLS.find((t) => t.tool === tool)!.hint}</p>
      {selection && <Inspector key={`${selection.kind}-${selection.id}`} project={project} selection={selection} onEdit={onEdit} />}
    </>
  )
}

function Inspector({ project, selection, onEdit }: { project: Project; selection: Selection; onEdit: Props['onEdit'] }) {
  const { kind, id } = selection
  const apply = (edit: Edit) => onEdit(edit, selection)
  const erase = () => onEdit(remove(project, selection), null)

  if (kind === 'wall') {
    const wall = project.walls.find((w) => w.id === id)
    if (!wall) return null
    const { openings, dimensions, furniture } = attachedTo(project, id)
    const lost = [
      count(openings.filter((o) => o.type !== 'window').length, 'porta', 'portas'),
      count(openings.filter((o) => o.type === 'window').length, 'janela', 'janelas'),
      count(dimensions.length, 'medida', 'medidas'),
      count(furniture.length, 'móvel', 'móveis'),
    ].filter((text) => text !== null)
    return (
      <section className="inspector">
        <h2>Parede</h2>
        <Field label="Espessura" value={wall.thickness} min={40} max={500} onChange={(thickness) => apply(setWall(project, id, { thickness }))} />
        <label className="toggle">
          <span>Mureta (1,10 m de altura)</span>
          <input type="checkbox" checked={wall.height !== undefined} onChange={(e) => apply(setWall(project, id, { low: e.target.checked }))} />
        </label>
        {lost.length > 0 && <p className="hint">Se apagar, saem junto: {lost.join(', ')}.</p>}
        <button className="btn danger" onClick={erase}>Apagar parede</button>
      </section>
    )
  }

  if (kind === 'opening') {
    const opening = project.openings.find((o) => o.id === id)
    if (!opening) return null
    const name = opening.type === 'window' ? 'Janela' : opening.type === 'door' ? 'Porta' : 'Porta de correr'
    return (
      <section className="inspector">
        <h2>{name}</h2>
        <Field label="Largura" value={opening.width} min={400} onChange={(width) => apply(setOpening(project, id, { width }))} />
        <Field label="Altura" value={opening.height} min={300} onChange={(height) => apply(setOpening(project, id, { height }))} />
        {opening.type === 'window' && (
          <Field label="Peitoril" value={opening.sill} min={0} onChange={(sill) => apply(setOpening(project, id, { sill }))} />
        )}
        {opening.type === 'door' && (
          <>
            <div className="choices">
              <button className="btn" onClick={() => apply(setOpening(project, id, { hinge: opening.hinge === 'start' ? 'end' : 'start' }))}>
                Trocar dobradiça
              </button>
              <button className="btn" onClick={() => apply(setOpening(project, id, { opensTo: opening.opensTo === 'left' ? 'right' : 'left' }))}>
                Abrir para o outro lado
              </button>
            </div>
            <label className="toggle">
              <span>É a porta de entrada</span>
              <input type="checkbox" checked={!!opening.entrance} onChange={(e) => apply(setOpening(project, id, { entrance: e.target.checked }))} />
            </label>
          </>
        )}
        <button className="btn danger" onClick={erase}>Apagar {name.toLowerCase()}</button>
      </section>
    )
  }

  const room = project.rooms.find((r) => r.id === id)
  if (!room) return null
  const measures = addRoomDimensions(project, id)
  return (
    <section className="inspector">
      <h2>Cômodo</h2>
      <label className="field">
        <span>Tipo</span>
        <select value={room.type} onChange={(e) => apply(setRoom(project, id, { type: e.target.value as Room['type'] }))}>
          {Object.entries(ROOM_LABELS).map(([type, text]) => <option key={type} value={type}>{text}</option>)}
        </select>
      </label>
      <NameField key={room.name} value={room.name} onChange={(name) => apply(setRoom(project, id, { name }))} />
      {measures.ok && <button className="btn" onClick={() => apply(measures)}>Acrescentar largura e profundidade</button>}
      <button className="btn danger" onClick={erase}>Apagar cômodo</button>
    </section>
  )
}

const count = (n: number, one: string, many: string) => (n === 0 ? null : `${n} ${n === 1 ? one : many}`)

/** Medida em metros. Só vale ao sair do campo ou apertar Enter, para não reagir a cada tecla. */
function Field({ label, value, min, max = Infinity, onChange }: {
  label: string
  value: number
  min: number
  max?: number
  onChange: (mm: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const typed = text === null ? value : parseMeters(text, min)
  const wrong = typed === null || typed > max
  const save = () => {
    if (text !== null && !wrong && typed !== value) onChange(typed)
    if (!wrong) setText(null)
  }
  return (
    <label className="field">
      <span>{label}{wrong && <small>em metros, como {formatNumber(value)}</small>}</span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-invalid={wrong}
        value={text ?? formatNumber(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
      <span>m</span>
    </label>
  )
}

function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [text, setText] = useState(value)
  const save = () => {
    const name = text.trim()
    if (!name) setText(value)
    else if (name !== value) onChange(name)
  }
  return (
    <label className="field">
      <span>Nome</span>
      <input
        type="text"
        className="wide"
        maxLength={40}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
    </label>
  )
}
