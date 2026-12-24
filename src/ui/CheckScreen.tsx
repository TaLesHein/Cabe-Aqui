import { useEffect, useMemo, useRef, useState } from 'react'
import { correctDimensions } from '../model/correction'
import { addAllDimensions, planIssues, planWarnings, type Edit, type Selection } from '../model/editing'
import { measureDimension } from '../model/geometry'
import type { Point, Project } from '../model/schema'
import { finishPlan, straighten } from '../model/straighten'
import type { PlanImage } from '../reader/image'
import {
  applyReference, blankReading, cornersProblem, isScaled as hasScale, middleSquare, moveDrawing, type Line, type Reference,
} from '../reader/manual'
import { placePieces } from '../reader/place'
import type { Reading } from '../reader/reading'
import { EditToolbar } from './EditToolbar'
import { formatNumber, parseMeters } from './format'
import { PlanOverlay, type Tool } from './PlanOverlay'
import { STEPS, type Step } from './steps'

type Snapshot = Pick<Draft, 'reading' | 'reference'>

/** O que a pessoa já fez na conferência. Fica guardado para ela poder voltar do 3D e corrigir. */
export type Draft = {
  image: PlanImage
  reading: Reading
  /** De onde vem a escala. Null só em projetos guardados por versões antigas do site. */
  reference: Reference | null
  /** Texto digitado em cada cota, pelo nome; sem entrada, vale o que foi lido. */
  typed: Record<string, string>
  checked: string[]
  /** Como estava antes e depois de cada conserto, para desfazer e refazer. */
  past: Snapshot[]
  future: Snapshot[]
}

export const newDraft = (image: PlanImage, reading: Reading): Draft => ({
  image, reading, reference: null, typed: {}, checked: [], past: [], future: [],
})

/** Lida pela IA: a planta já vem desenhada, e a pessoa dá a escala e confere. */
export const readDraft = (image: PlanImage, reading: Reading): Draft => ({
  ...newDraft(image, reading), reference: { kind: 'line', line: null, length: null, fitted: true },
})

/** Sem leitura: a pessoa marca a escala e desenha a planta sobre a foto. */
export const blankDraft = (image: PlanImage): Draft => ({
  ...newDraft(image, blankReading(image)), reference: { kind: 'line', line: null, length: null },
})

const MAX_UNDO = 100
const UNSCALED = {
  line: 'Risque uma medida escrita na planta e digite o número dela',
  corners: 'Digite as duas medidas do cômodo de referência',
}
const CORNERS = {
  slanted: 'A casa vai sair torta: os quatro pontos da escala não formam um cômodo retangular, e a foto parece tirada de frente',
  stretched: 'A casa vai sair esticada: a largura e a profundidade digitadas não combinam com os quatro pontos na foto',
}
/** Diferença entre o traço e a cota que já não é tremor da mão. */
const DRAWING_GAP = 50

type Props = {
  draft: Draft
  onChange: (draft: Draft) => void
  onBack: () => void
  onConfirm: (project: Project) => void
}

export function CheckScreen({ draft, onChange, onBack, onConfirm }: Props) {
  const { image, reading, reference, typed, checked } = draft
  const isScaled = !reference || hasScale(reference)
  const { dimensions } = reading.project
  const wasRead = !reference || (reference.kind === 'line' && !!reference.fitted)
  const [selected, setSelected] = useState<string | null>(null)
  const [step, setStep] = useState<Step>(isScaled ? 'walls' : 'scale')
  const [tool, setTool] = useState<Tool>(isScaled ? 'select' : 'fit')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const chooseTool = (next: Tool) => {
    setTool(next)
    setMessage(null)
    if (next !== 'select') setSelection(null)
  }
  const goTo = (next: Step) => {
    if (!isScaled && next !== 'scale') return setMessage(UNSCALED[reference.kind])
    setStep(next)
    setSelected(null)
    setSelection(null)
    const { tools } = STEPS.find((s) => s.step === next)!
    // Quem desenha entra em cada passo pronto para desenhar; quem confere uma leitura, para consertar.
    chooseTool(!wasRead || !tools.includes('select') ? tools[0] ?? 'select' : 'select')
  }

  const now: Snapshot = { reading, reference }
  /** Muda o desenho guardando como ele estava. */
  const change = (next: Partial<Snapshot>) =>
    onChange({ ...draft, ...next, past: [...draft.past, now].slice(-MAX_UNDO), future: [] })
  const edit = (result: Edit, next: Selection | null) => {
    setMessage(result.ok ? null : result.message)
    if (!result.ok) return
    if (result.project !== reading.project) change({ reading: { ...reading, project: result.project } })
    setSelection(next)
  }
  const undo = () => {
    const previous = draft.past.at(-1)
    if (!previous) return
    setMessage(null)
    // Desfeita a escala, só resta marcá-la de novo.
    if (previous.reference && !hasScale(previous.reference)) {
      setStep('scale')
      chooseTool('fit')
    }
    onChange({ ...draft, ...previous, past: draft.past.slice(0, -1), future: [now, ...draft.future] })
  }
  const redo = () => {
    const [next, ...rest] = draft.future
    if (!next) return
    setMessage(null)
    onChange({ ...draft, ...next, past: [...draft.past, now], future: rest })
  }

  const shortcuts = useRef({ undo, redo })
  shortcuts.current = { undo, redo }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement) return
      const key = e.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      e.preventDefault()
      if (key === 'y' || e.shiftKey) shortcuts.current.redo()
      else shortcuts.current.undo()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  // Quina que o ajuste fecha sozinho na hora de gerar não precisa incomodar a pessoa.
  const straightened = useMemo(() => straighten(reading.project), [reading.project])
  const issues = useMemo(
    () => (isScaled ? planIssues(straightened) : [UNSCALED[reference.kind]]),
    [straightened, isScaled, reference],
  )
  const problem = useMemo(
    () => (isScaled && reference?.kind === 'corners' ? cornersProblem(image, reading) : null),
    [image, reading, isScaled, reference],
  )
  const warnings = useMemo(() => planWarnings(straightened), [straightened])

  const invalid = dimensions.filter((d) => d.name in typed && parseMeters(typed[d.name]) === null).map((d) => d.name)
  const measures = useMemo(() => {
    const values: Record<string, number> = {}
    for (const [name, text] of Object.entries(typed)) {
      const mm = parseMeters(text)
      if (mm !== null) values[name] = mm
    }
    // Quem marcou como conferida uma medida tirada do desenho disse que ela está certa.
    for (const d of reading.project.dimensions) {
      if (d.source === 'user' && checked.includes(d.name)) values[d.name] ??= d.value
    }
    return values
  }, [reading.project, typed, checked])
  const correction = useMemo(() => correctDimensions(reading.project, measures), [reading.project, measures])

  const setTyped = (name: string, text: string) =>
    onChange({
      ...draft,
      typed: { ...typed, [name]: text },
      // Quem corrigiu a cota já a conferiu.
      checked: checked.includes(name) ? checked : [...checked, name],
    })
  const setChecked = (name: string, on: boolean) =>
    onChange({ ...draft, checked: on ? [...checked, name] : checked.filter((c) => c !== name) })
  const moveAnchor = (index: number, position: Point, isStart: boolean) => {
    const anchors = reading.anchors.map((a, i) => (i === index ? { ...a, image: position } : a))
    // Quem desenhou sobre a foto não pode ver o desenho sair do lugar. Parte sempre do começo do arraste,
    // para o arredondamento de cada passo não se somar.
    const from = isStart ? reading : draft.past.at(-1)?.reading ?? reading
    const moved = reference ? moveDrawing(from, anchors) : { ...reading, anchors }
    if (!moved) return
    const next = { reading: moved }
    // O arraste inteiro é um passo só no desfazer.
    if (isStart) change(next)
    else onChange({ ...draft, ...next })
  }
  /** A medida nova muda a escala do que já foi desenhado, que continua no mesmo lugar da foto. */
  const setReference = (next: Reference) => {
    setMessage(null)
    // Só se troca de referência antes de desenhar, então os pontos podem voltar ao meio da foto.
    const from = next.kind === 'corners' && reference?.kind === 'line' ? { ...reading, anchors: middleSquare(image) } : reading
    change({ reference: next, reading: applyReference(from, next, image) })
  }
  /** Troca os quatro cantos pelo risco. O desenho fica onde está e se acerta quando a medida for digitada. */
  const useLine = () => {
    setStep('scale')
    chooseTool('fit')
    setReference({ kind: 'line', line: null, length: null })
  }
  const setLine = (line: Line, isNew: boolean) =>
    // O resto da referência continua: numa planta lida, é o que preserva a inclinação da foto.
    setReference(reference?.kind === 'line'
      ? { ...reference, line, length: isNew ? null : reference.length }
      : { kind: 'line', line, length: null })

  const confirm = () => {
    if (!ready || !correction.ok) return
    // Os móveis entram antes dos acertos finais: assim acompanham a parede deles se ela andar.
    const furnished = correctDimensions({ ...reading.project, furniture: placePieces(reading) }, measures)
    const project = finishPlan(furnished.ok ? furnished.project : correction.project, measures)
    onConfirm({
      ...project,
      dimensions: project.dimensions.map((d) => ({ ...d, confirmed: checked.includes(d.name) })),
    })
  }

  const ready = correction.ok && invalid.length === 0 && issues.length === 0
  const conflicts = correction.ok ? [] : correction.dimensions
  // Apagar uma parede apaga as cotas dela, que podem ter sido conferidas antes.
  const missing = dimensions.filter((d) => !checked.includes(d.name)).length
  const allChecked = missing === 0
  const missingDimensions = useMemo(() => addAllDimensions(reading.project), [reading.project])
  const chosen = dimensions.find((d) => d.name === selected)
  const position = STEPS.findIndex((s) => s.step === step)
  const following = STEPS[position + 1]
  const isDone: Record<Step, boolean> = {
    scale: isScaled,
    walls: reading.project.walls.length > 2,
    doors: reading.project.openings.some((o) => o.type === 'door' && o.entrance),
    windows: reading.project.openings.some((o) => o.type === 'window'),
    rooms: reading.project.rooms.length > 0,
    dimensions: dimensions.length > 0 && missing === 0,
  }
  // O que falta só interessa quando a pessoa já passou por onde se resolve.
  const showsIssues = (wasRead && isScaled) || step === 'rooms' || step === 'dimensions'
  const label = chosen ? `${typed[chosen.name] ?? formatNumber(chosen.value)} m` : ''

  return (
    <main className="screen check">
      <div className="check-plan">
        <PlanOverlay
          image={image}
          reading={reading}
          editable={step !== 'dimensions'}
          tool={tool}
          reference={reference}
          selection={selection}
          measure={selected}
          label={label}
          onSelect={(s) => {
            setMessage(null)
            setSelection(s)
          }}
          onEdit={edit}
          onMoveAnchor={moveAnchor}
          onLine={setLine}
        />
      </div>

      <section className="check-list">
        <h1>{wasRead ? 'Confira a planta' : 'Desenhe a planta'}</h1>
        <nav className="steps" aria-label="Passos">
          {STEPS.map((s, i) => (
            <button
              key={s.step}
              className={isDone[s.step] ? 'done' : undefined}
              aria-current={s.step === step ? 'step' : undefined}
              disabled={!isScaled && s.step !== 'scale'}
              onClick={() => goTo(s.step)}
            >
              <i>{isDone[s.step] && s.step !== step ? '✓' : i + 1}</i>
              {s.step === 'scale' && !reference ? 'Encaixe' : s.name}
            </button>
          ))}
        </nav>

        {message && <p className="notice tight" role="alert">{message}.</p>}
        {step !== 'dimensions' && (
          <>
            <EditToolbar
              step={step}
              reading={reading}
              tool={tool}
              reference={reference}
              onReference={setReference}
              selection={selection}
              canUndo={draft.past.length > 0}
              canRedo={draft.future.length > 0}
              onTool={chooseTool}
              onEdit={edit}
              onUndo={undo}
              onRedo={redo}
            />
          </>
        )}

        {step === 'dimensions' && (
          <>
            <p className="hint">Toque numa medida para ver onde ela fica. Compare com a planta e corrija o que estiver errado.</p>

            {dimensions.some((d) => d.source === 'user') && (
              <p className="hint">As medidas que você acrescentou vêm do seu desenho. Troque pelas que estão escritas na planta.</p>
            )}
            {missingDimensions.ok && (
              <button className="btn" onClick={() => edit(missingDimensions, null)}>Medir todos os cômodos</button>
            )}
            {dimensions.length > 0 && <button
              className="btn"
              onClick={() => onChange({ ...draft, checked: allChecked ? [] : dimensions.map((d) => d.name) })}
            >
              {allChecked ? 'Desmarcar todas' : 'Marcar todas como conferidas'}
            </button>}

            <ul className="dimensions">
              {dimensions.map((d) => {
                const wrong = invalid.includes(d.name) || conflicts.includes(d.name)
                const changed = d.name in typed && parseMeters(typed[d.name]) !== d.value
                const drawn = measureDimension(reading.project, d)
                const differs = !(d.name in typed) && drawn !== null && Math.abs(drawn - d.value) > DRAWING_GAP
                const classes = [selected === d.name && 'selected', wrong && 'wrong'].filter(Boolean).join(' ')
                return (
                  <li key={d.name} className={classes} onClick={() => setSelected(d.name)}>
                    <input
                      type="checkbox"
                      aria-label={`${d.name}: conferida`}
                      checked={checked.includes(d.name)}
                      onFocus={() => setSelected(d.name)}
                      onChange={(e) => setChecked(d.name, e.target.checked)}
                    />
                    <span className="name">
                      {d.name}
                      {changed && <small>{d.source === 'user' ? 'no desenho' : 'lido'}: {formatNumber(d.value)} m</small>}
                      {differs && (
                        <small>
                          no desenho: {formatNumber(drawn)} m{' '}
                          <button className="link" onClick={() => setTyped(d.name, formatNumber(drawn))}>usar</button>
                        </small>
                      )}
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={`${d.name}, em metros`}
                      aria-invalid={wrong}
                      value={typed[d.name] ?? formatNumber(d.value)}
                      onFocus={(e) => {
                        setSelected(d.name)
                        e.target.select()
                      }}
                      onChange={(e) => setTyped(d.name, e.target.value)}
                      onBlur={() => {
                        const mm = d.name in typed ? parseMeters(typed[d.name]) : null
                        if (mm !== null && typed[d.name] !== formatNumber(mm)) setTyped(d.name, formatNumber(mm))
                      }}
                    />
                    <span>m</span>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <div className="check-actions">
          {problem && (
            <div className="notice blocks" role="alert">
              {CORNERS[problem]}. Risque uma medida só: o desenho que você já fez continua.
              <button className="btn" onClick={useLine}>Riscar uma medida</button>
            </div>
          )}
          {showsIssues && issues.length > 0 && <p className="notice blocks" role="alert">{issues.join('. ')}.</p>}
          {showsIssues && isScaled && warnings.map((w) => <p className="notice tight" key={w}>{w}</p>)}
          {invalid.length > 0 && (
            <p className="notice blocks" role="alert">Escreva a medida como 2,40 ou 240: {invalid.join('; ')}.</p>
          )}
          {!correction.ok && issues.length === 0 && (
            <p className="notice blocks" role="alert">
              {correction.message}
              {conflicts.length > 0 && `: ${conflicts.join('; ')}. Uma delas precisa mudar junto`}.
            </p>
          )}
          {step === 'dimensions' && missing > 0 && (
            <p className="hint">
              {missing === 1 ? 'Falta conferir 1 medida.' : `Faltam conferir ${missing} medidas.`} Dá para gerar assim mesmo.
            </p>
          )}
          <div className="choices">
            {position === 0 || !reference
              ? <button className="btn" onClick={onBack}>Outra planta</button>
              : <button className="btn" onClick={() => goTo(STEPS[position - 1].step)}>Voltar</button>}
            {following && (
              // Nunca apagado: o toque nele é que tira a pessoa do campo e confirma a medida digitada.
              <button className={ready ? 'btn' : 'btn primary'} onClick={() => goTo(following.step)}>Próximo: {following.name}</button>
            )}
            {(ready || !following) && <button className="btn primary" disabled={!ready} onClick={confirm}>Gerar o 3D</button>}
          </div>
        </div>
      </section>
    </main>
  )
}
