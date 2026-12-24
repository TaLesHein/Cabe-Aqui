import { useEffect, useMemo, useRef, useState } from 'react'
import { correctDimensions } from '../model/correction'
import { addAllDimensions, planIssues, planWarnings, rescale, type Edit, type Selection } from '../model/editing'
import { measureDimension } from '../model/geometry'
import type { Point, Project } from '../model/schema'
import type { PlanImage } from '../reader/image'
import { blankReading, REFERENCE_SIZE, referenceCorners } from '../reader/manual'
import type { Reading } from '../reader/reading'
import { EditToolbar } from './EditToolbar'
import { formatNumber, parseMeters } from './format'
import { PlanOverlay, type Tool } from './PlanOverlay'

/** Medidas do cômodo que dá a escala da foto, em mm; null enquanto a pessoa não digitou. */
export type Reference = { width: number | null; depth: number | null }
type Snapshot = Pick<Draft, 'reading' | 'reference'>

/** O que a pessoa já fez na conferência. Fica guardado para ela poder voltar do 3D e corrigir. */
export type Draft = {
  image: PlanImage
  reading: Reading
  /** Só existe quando a pessoa desenha a planta; numa leitura, a escala já vem pronta. */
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

/** Sem leitura: a pessoa marca a escala e desenha a planta sobre a foto. */
export const blankDraft = (image: PlanImage): Draft => ({
  ...newDraft(image, blankReading(image)), reference: { width: null, depth: null },
})

const MAX_UNDO = 100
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
  const isScaled = !reference || (reference.width !== null && reference.depth !== null)
  const { dimensions } = reading.project
  const [selected, setSelected] = useState<string | null>(null)
  const [step, setStep] = useState<'drawing' | 'dimensions'>('drawing')
  const [tool, setTool] = useState<Tool>(isScaled ? 'select' : 'fit')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [message, setMessage] = useState<string | null>(null)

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
    if (previous.reference && (previous.reference.width === null || previous.reference.depth === null)) setTool('fit')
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

  const issues = useMemo(
    () => (isScaled ? planIssues(reading.project) : ['Digite as duas medidas do cômodo de referência']),
    [reading.project, isScaled],
  )
  const warnings = useMemo(() => planWarnings(reading.project), [reading.project])

  const invalid = dimensions.filter((d) => d.name in typed && parseMeters(typed[d.name]) === null).map((d) => d.name)
  const correction = useMemo(() => {
    const values: Record<string, number> = {}
    for (const [name, text] of Object.entries(typed)) {
      const mm = parseMeters(text)
      if (mm !== null) values[name] = mm
    }
    // Quem marcou como conferida uma medida tirada do desenho disse que ela está certa.
    for (const d of reading.project.dimensions) {
      if (d.source === 'user' && checked.includes(d.name)) values[d.name] ??= d.value
    }
    return correctDimensions(reading.project, values)
  }, [reading.project, typed, checked])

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
    const next = { reading: { ...reading, anchors } }
    // O arraste inteiro é um passo só no desfazer.
    if (isStart) change(next)
    else onChange({ ...draft, ...next })
  }
  /** A medida nova muda a escala do que já foi desenhado, que continua no mesmo lugar da foto. */
  const setReference = (next: Reference) => {
    const [width, depth] = [next.width ?? REFERENCE_SIZE, next.depth ?? REFERENCE_SIZE]
    const old = reading.anchors[2].plan
    const corners = referenceCorners(width, depth)
    change({
      reference: next,
      reading: {
        project: rescale(reading.project, width / old[0], depth / old[1]),
        anchors: reading.anchors.map((a, i) => ({ ...a, plan: corners[i] })),
      },
    })
  }

  const confirm = () => {
    if (!ready || !correction.ok) return
    const { project } = correction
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
  const label = chosen ? `${typed[chosen.name] ?? formatNumber(chosen.value)} m` : ''

  return (
    <main className="screen check">
      <div className="check-plan">
        <PlanOverlay
          image={image}
          reading={reading}
          editable={step === 'drawing'}
          tool={tool}
          hasReference={reference !== null}
          selection={selection}
          measure={selected}
          label={label}
          onSelect={(s) => {
            setMessage(null)
            setSelection(s)
          }}
          onEdit={edit}
          onMoveAnchor={moveAnchor}
        />
      </div>

      <section className="check-list">
        <h1>{reference ? 'Desenhe a planta' : 'Confira a planta'}</h1>
        <div className="choices" role="group" aria-label="O que conferir">
          <button className="btn" aria-pressed={step === 'drawing'} onClick={() => setStep('drawing')}>1. Desenho</button>
          <button className="btn" aria-pressed={step === 'dimensions'} onClick={() => setStep('dimensions')}>2. Medidas</button>
        </div>

        {step === 'drawing' && (
          <>
            {message && <p className="notice tight" role="alert">{message}.</p>}
            <EditToolbar
              project={reading.project}
              tool={tool}
              reference={reference}
              onReference={setReference}
              selection={selection}
              canUndo={draft.past.length > 0}
              canRedo={draft.future.length > 0}
              onTool={(t) => {
                setTool(t)
                setMessage(null)
                if (t !== 'select') setSelection(null)
              }}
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
                    />
                    <span>m</span>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <div className="check-actions">
          {issues.length > 0 && <p className="notice blocks" role="alert">{issues.join('. ')}.</p>}
          {issues.length === 0 && warnings.map((w) => <p className="notice tight" key={w}>{w}</p>)}
          {invalid.length > 0 && (
            <p className="notice blocks" role="alert">Escreva a medida em metros, como 2,40: {invalid.join('; ')}.</p>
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
            <button className="btn" onClick={onBack}>Outra planta</button>
            <button className="btn primary" disabled={!ready} onClick={confirm}>
              Gerar o 3D
            </button>
          </div>
        </div>
      </section>
    </main>
  )
}
