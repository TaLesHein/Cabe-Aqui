import { useState } from 'react'
import {
  addRoomDimensions, attachedTo, clearPlan, remove, ROOM_LABELS, setOpening, setRoom, setWall, setWallLength, straightenWall,
  type Edit, type Selection,
} from '../model/editing'
import { axisOf } from '../model/correction'
import { projectBounds } from '../model/geometry'
import type { Project, Room } from '../model/schema'
import type { Reference } from '../reader/manual'
import type { Reading } from '../reader/reading'
import { formatNumber, parseMeters } from './format'
import { Icon } from './Icon'
import type { Tool } from './PlanOverlay'
import { ScaleExample } from './ScaleExample'
import { STEPS, type Step } from './steps'

const TOOLS: { tool: Tool; name: string; hint: string }[] = [
  { tool: 'select', name: 'Ajustar', hint: 'Toque numa peça para escolher e arraste para mover. Puxe as bolinhas das pontas para esticar; numa parede, também inclinam.' },
  { tool: 'door', name: 'Porta', hint: 'Toque no vão onde fica a porta, ou arraste de uma ponta à outra dele. A que dá para fora do apartamento vira a entrada.' },
  { tool: 'sliding-door', name: 'Porta de correr', hint: 'Toque no vão onde fica a porta de vidro, ou arraste de uma ponta à outra dele.' },
  { tool: 'window', name: 'Janela', hint: 'Arraste de uma ponta à outra da janela na foto. Um toque só cria uma de 1,20 m.' },
  { tool: 'wall', name: 'Parede', hint: 'Arraste de uma ponta à outra de cada parede. Onde há porta, tanto faz parar no vão ou passar direto. Em vermelho, as pontas soltas.' },
  { tool: 'room', name: 'Cômodo', hint: 'Toque no meio de cada cômodo e diga qual é.' },
  { tool: 'erase', name: 'Apagar', hint: 'Toque no que quer apagar. Portas, janelas, medidas e móveis de uma parede saem junto com ela.' },
  { tool: 'fit', name: 'Encaixar', hint: 'O desenho inteiro saiu do lugar? Arraste os quatro pontos até as paredes encaixarem.' },
]

const CORNERS_HINT =
  'Só para foto tirada de lado. Escolha um cômodo retangular, e não o apartamento inteiro. Leve os quatro pontos até os cantos de dentro dele e digite as medidas escritas na planta.'

type Props = {
  step: Step
  reading: Reading
  tool: Tool
  /** De onde vem a escala; null quando a planta veio de uma leitura. */
  reference: Reference | null
  selection: Selection | null
  canUndo: boolean
  canRedo: boolean
  onTool: (tool: Tool) => void
  onReference: (reference: Reference) => void
  onEdit: (edit: Edit, selection: Selection | null) => void
  onUndo: () => void
  onRedo: () => void
}

/** Ferramentas de conserto e as opções da peça escolhida. */
export function EditToolbar(props: Props) {
  const { step, reading, tool, reference, selection, canUndo, canRedo, onTool, onReference, onEdit, onUndo, onRedo } = props
  const { project } = reading
  const { tools } = STEPS.find((s) => s.step === step)!
  const isLine = tool === 'fit' && reference?.kind === 'line'
  const hint = tool === 'fit' && reference ? CORNERS_HINT : TOOLS.find((t) => t.tool === tool)!.hint
  const wasRead = reference?.kind === 'line' && !!reference.fitted
  return (
    <>
      {wasRead && isLine && !reference.line && <p className="hint">A planta foi lida. Falta dizer o tamanho de verdade:</p>}
      {wasRead && step === 'rooms' && project.rooms.length > 0 && (
        <p className="notice tight">
          A IA não lê os nomes escritos: o tipo de cada cômodo é um palpite. Toque em cada um e confira.
          Se a cozinha é aberta para a sala, escolha “Cômodo” e toque onde ela fica.
        </p>
      )}
      {!isLine && <p className="hint">{hint}</p>}
      {isLine && !reference.line && <ScaleExample />}
      {isLine && reference.line && (
        <p className="hint">As bolinhas têm de encostar nas duas paredes, por dentro. Arraste-as se precisar.</p>
      )}
      <div className="tools" role="group" aria-label="Ferramentas">
        {tools.length > 1 && tools.map((item) => (
          <button className="tool" key={item} aria-pressed={tool === item} onClick={() => onTool(item)}>
            <Icon name={item} />
            {TOOLS.find((t) => t.tool === item)!.name}
          </button>
        ))}
        <div className="history">
          <button className="tool" aria-label="Desfazer" title="Desfazer" disabled={!canUndo} onClick={onUndo}><Icon name="undo" /></button>
          <button className="tool" aria-label="Refazer" title="Refazer" disabled={!canRedo} onClick={onRedo}><Icon name="redo" /></button>
        </div>
      </div>
      {tool === 'fit' && reference?.kind === 'line' && reference.line && (
        <section className="inspector">
          <h2>Que número está escrito aí?</h2>
          <Field
            key={reference.length === null ? 'new' : 'set'}
            label="Medida riscada"
            value={reference.length}
            min={500}
            autoFocus={reference.length === null}
            onChange={(length) => onReference({ ...reference, length })}
          />
          <p className="hint">Só o número escrito nesse trecho, sem somar com outros. Pode ser 3,92 ou 392.</p>
          {reference.length !== null && <PhotoSize reading={reading} wasRead={wasRead} />}
        </section>
      )}
      {tool === 'fit' && reference?.kind === 'corners' && (
        <section className="inspector">
          <h2>Cômodo de referência</h2>
          <Field label="Largura" value={reference.width} min={500} onChange={(width) => onReference({ ...reference, width })} />
          <Field label="Profundidade" value={reference.depth} min={500} onChange={(depth) => onReference({ ...reference, depth })} />
        </section>
      )}
      {tool === 'fit' && reference && (reference.kind === 'corners' || project.walls.length === 0) && (
        reference.kind === 'corners' ? (
          <button className="link" onClick={() => onReference({ kind: 'line', line: null, length: null })}>
            Voltar a riscar uma medida só
          </button>
        ) : (
          <details className="tilted">
            <summary>A foto foi tirada de lado?</summary>
            <p className="hint">Se a planta parece um trapézio na foto, marque os quatro cantos de um cômodo. Se ela está de frente, não precisa.</p>
            <button className="btn" onClick={() => onReference({ kind: 'corners', width: null, depth: null })}>Marcar quatro cantos</button>
          </details>
        )
      )}
      {tool === 'erase' && project.walls.length > 0 && (
        <button className="btn danger" onClick={() => onEdit(clearPlan(project), null)}>Apagar tudo e recomeçar</button>
      )}
      {selection && <Inspector key={`${selection.kind}-${selection.id}`} project={project} selection={selection} onEdit={onEdit} />}
    </>
  )
}

/** Um número errado na escala aparece logo aqui, antes de a planta inteira ser desenhada em cima dele. */
function PhotoSize({ reading, wasRead }: { reading: Reading; wasRead: boolean }) {
  const { minX, minY, maxX, maxY } = projectBounds(reading.project)
  const [width, depth] = wasRead ? [maxX - minX, maxY - minY] : reading.anchors[2].plan
  const isOdd = Math.max(width, depth) > 40000 || Math.max(width, depth) < 3000
  return (
    <p className={isOdd ? 'notice tight' : 'hint'}>
      Assim, {wasRead ? 'o apartamento' : 'a foto inteira'} mede {formatNumber(width)} × {formatNumber(depth)} m.{isOdd && ' Confira o número digitado.'}
    </p>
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
        <Field label="Comprimento" value={Math.round(Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]))} min={100} onChange={(length) => apply(setWallLength(project, id, length))} />
        <Field label="Altura" value={wall.height ?? project.ceilingHeight} min={100} max={project.ceilingHeight} onChange={(height) => apply(setWall(project, id, { height }))} />
        <Field label="Espessura" value={wall.thickness} min={40} max={500} onChange={(thickness) => apply(setWall(project, id, { thickness }))} />
        <label className="toggle">
          <span>Mureta de 1,10 m</span>
          <input type="checkbox" checked={wall.height !== undefined} onChange={(e) => apply(setWall(project, id, { low: e.target.checked }))} />
        </label>
        {axisOf(wall) === null && (
          <button className="btn" onClick={() => apply(straightenWall(project, id))}>Endireitar parede</button>
        )}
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
function Field({ label, value, min, max = Infinity, autoFocus, onChange }: {
  label: string
  /** Null enquanto a pessoa não digitou. */
  value: number | null
  min: number
  max?: number
  autoFocus?: boolean
  onChange: (mm: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const typed = text === null ? value : parseMeters(text, min, max)
  const wrong = !!text && typed === null
  const save = () => {
    if (text && !wrong && typed !== null && typed !== value) onChange(typed)
    if (!wrong) setText(null)
  }
  return (
    <label className="field">
      <span>{label}{wrong && <small>escreva como {formatNumber(value ?? 2700)}</small>}</span>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-invalid={wrong}
        value={text ?? (value === null ? '' : formatNumber(value))}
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
