import { useRef, type PointerEvent } from 'react'
import { useViewer } from '../store'
import { walkInput } from '../walkInput'

const REACH = 44

/** Aparece só em tela de toque, no modo caminhar (a regra está no CSS). */
export function Joystick() {
  const walking = useViewer((s) => s.mode === 'walk')
  const knob = useRef<HTMLElement>(null)
  const pointer = useRef<number | null>(null)

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== pointer.current) return
    const box = e.currentTarget.getBoundingClientRect()
    let x = e.clientX - (box.left + box.width / 2)
    let y = e.clientY - (box.top + box.height / 2)
    const distance = Math.hypot(x, y)
    if (distance > REACH) {
      x *= REACH / distance
      y *= REACH / distance
    }
    walkInput.joystick.x = x / REACH
    walkInput.joystick.y = y / REACH
    knob.current!.style.transform = `translate(${x}px, ${y}px)`
  }
  const release = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return
    pointer.current = null
    walkInput.joystick.x = walkInput.joystick.y = 0
    knob.current!.style.transform = ''
  }

  if (!walking) return null
  return (
    <div
      className="joystick"
      onPointerDown={(e) => {
        if (pointer.current !== null) return
        pointer.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <i ref={knob} />
    </div>
  )
}
