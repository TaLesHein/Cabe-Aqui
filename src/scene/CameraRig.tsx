import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { entranceViewpoint, findPath, obstacles, roomAreas, roomAt, step, viewpoint } from '../model/collision'
import { outerDoors } from '../model/building'
import { projectBounds } from '../model/geometry'
import type { Point, Project } from '../model/schema'
import { useFloor, useViewer } from '../store'
import { walkInput } from '../walkInput'
import { overviewFor } from './overview'
import { toMeters } from './units'

// Valores dos simuladores originais.
const TRANSITION_SECONDS = 1.3
const WALK_FOV = 72
const EYE_HEIGHT = 1.62
const WALK_SPEED = 1.5
const RUN_FACTOR = 1.9
const JOYSTICK_RUN = 0.97
const SMOOTHING = 9
const TURN_SPEED = 1.9
const LOOK_SPEED = 0.0042
const MAX_PITCH = 1.25
const START_PITCH = -0.1
const BOB_HEIGHT = 0.012
const BOB_RATE = 5.5
const DEAD_ZONE = 0.05
/** Distância, em mm, em que um ponto do caminho conta como alcançado. */
const ARRIVED = 60
/** Tempo parada, em segundos, até desistir de um caminho que ficou bloqueado. */
const GIVE_UP = 0.6

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
/** Em cômodo pequeno as peças ficam quase aos pés da pessoa: olhando reto, só se veria a parede. */
const pitchFor = (metersToCenter: number) =>
  THREE.MathUtils.clamp(START_PITCH - (1.4 - metersToCenter) * 0.55, -0.6, START_PITCH)
const lookRotation = (yaw: number, pitch: number) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'))

type Pose = { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number }
type Transition = { time: number; from: Pose; to: Pose; arrive: () => void }

/**
 * Dona da câmera nos dois modos. Um componente só evita que órbita e caminhar
 * disputem a câmera durante a transição entre eles.
 */
export function CameraRig({ project }: { project: Project }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const canvas = useThree((s) => s.gl.domElement)
  const portrait = useThree((s) => s.size.width < s.size.height)
  const getState = useThree((s) => s.get)
  const cameraRequest = useViewer((s) => s.cameraRequest)
  const doors = useViewer((s) => s.doors)
  const hasFurniture = useViewer((s) => s.furniture)

  const passThrough = useViewer((s) => s.passThrough)
  const isHigh = useFloor() > 0

  const controls = useRef<OrbitControls | null>(null)
  const transition = useRef<Transition | null>(null)
  const handledRequest = useRef(cameraRequest)
  /** Posição em milímetros, como no modelo; velocidade em metros por segundo. */
  const walker = useRef({ active: false, position: [0, 0] as Point, yaw: 0, pitch: 0, vx: 0, vz: 0, bob: 0 })

  // O tamanho da tela é lido sem assinatura, só ao virar o aparelho: a barra do
  // navegador do celular muda a altura toda hora e não pode reenquadrar a cena.
  const overview = useMemo(() => {
    void portrait
    const { width, height } = getState().size
    // Só as paredes contam: trocar a arrumação dos móveis não pode tirar a câmera do lugar.
    return overviewFor(projectBounds(project), toMeters(project.ceilingHeight), width, height)
  }, [project.walls, project.ceilingHeight, portrait, getState])
  /** Caminho até o ponto clicado: os próximos pontos e há quanto tempo a pessoa não sai do lugar. */
  const route = useRef<{ points: Point[]; stuck: number; turns: boolean }>({ points: [], stuck: 0, turns: true })
  const marker = useRef<THREE.Mesh>(null)

  const solid = useMemo(
    () => [
      ...obstacles(hasFurniture ? project : { ...project, furniture: [] }, doors),
      // Do primeiro andar para cima não há chão do outro lado.
      ...(isHigh ? outerDoors(project) : []),
    ],
    [project, doors, hasFurniture, isHigh],
  )
  /** O que barra o passo. `solid` continua valendo para escolher onde a pessoa aparece: nunca dentro de um armário. */
  const walls = useMemo(
    () => (passThrough
      ? [...obstacles({ ...project, furniture: [] }, doors), ...(isHigh ? outerDoors(project) : [])]
      : solid),
    [passThrough, solid, project, doors, isHigh],
  )
  const areas = useMemo(() => roomAreas(project), [project])

  // Quem estava na rua quando o apartamento subiu volta para a porta de entrada.
  useEffect(() => {
    const w = walker.current
    if (isHigh && w.active && !roomAt(areas, w.position)) useViewer.getState().walkTo(null)
  }, [isHigh, areas])

  useEffect(() => {
    const orbit = new OrbitControls(camera, canvas)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.07
    orbit.minDistance = 1.5
    orbit.maxDistance = 24
    orbit.maxPolarAngle = Math.PI / 2 - 0.03
    orbit.screenSpacePanning = true
    controls.current = orbit
    return () => {
      controls.current = null
      orbit.dispose()
    }
  }, [camera, canvas])

  // Enquadra ao abrir, ao trocar de projeto e ao virar o celular. Caminhando, a câmera fica onde está.
  useEffect(() => {
    if (useViewer.getState().mode === 'walk') return
    transition.current = null
    walker.current.active = false
    camera.fov = overview.fov
    camera.updateProjectionMatrix()
    camera.position.copy(overview.position)
    if (controls.current) {
      controls.current.enabled = true
      controls.current.target.copy(overview.target)
      controls.current.update()
    }
  }, [camera, overview])

  // Atende os pedidos de "Visão geral", "Caminhar" e dos atalhos de cômodo.
  useEffect(() => {
    if (!controls.current || handledRequest.current === cameraRequest) return
    handledRequest.current = cameraRequest
    controls.current.enabled = false
    const w = walker.current
    w.active = false
    walkInput.clear()
    route.current.points = []
    const from = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov }

    const { mode, startRoom, set } = useViewer.getState()
    if (mode === 'orbit') {
      const arrive = () => {
        if (!controls.current) return
        controls.current.target.copy(overview.target)
        controls.current.enabled = true
      }
      transition.current = { time: 0, from, to: overview, arrive }
      return
    }

    const room = project.rooms.find((r) => r.id === startRoom)
    const start = room ? viewpoint(project, room, solid) : { ...entranceViewpoint(project), distance: Infinity }
    const { position, look } = start
    const pitch = pitchFor(toMeters(start.distance))
    Object.assign(w, { position, yaw: Math.atan2(-look[0], -look[1]), pitch, vx: 0, vz: 0, bob: 0 })
    transition.current = {
      time: 0,
      from,
      to: {
        position: new THREE.Vector3(toMeters(position[0]), EYE_HEIGHT, toMeters(position[1])),
        quaternion: lookRotation(w.yaw, w.pitch),
        fov: WALK_FOV,
      },
      arrive: () => {
        w.active = true
        set({ ceiling: true })
      },
    }
  }, [camera, cameraRequest, overview, project, solid])

  useEffect(() => {
    // Só um dedo comanda o olhar; o outro pode estar no joystick.
    let look: { id: number; x: number; y: number } | null = null
    const onDown = (e: PointerEvent) => {
      if (look || !walker.current.active) return
      look = { id: e.pointerId, x: e.clientX, y: e.clientY }
      canvas.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== look?.id || !walker.current.active) return
      const w = walker.current
      // Quem está olhando em volta escolhe para onde olha; o caminho não vira mais a cabeça dela.
      if (Math.hypot(e.clientX - look.x, e.clientY - look.y) > 2) route.current.turns = false
      w.yaw -= (e.clientX - look.x) * LOOK_SPEED
      w.pitch = THREE.MathUtils.clamp(w.pitch - (e.clientY - look.y) * LOOK_SPEED, -MAX_PITCH, MAX_PITCH)
      look.x = e.clientX
      look.y = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === look?.id) look = null
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !MOVE_KEYS.includes(e.code)) return
      walkInput.keys.add(e.code)
      if (walker.current.active && e.code.startsWith('Arrow')) e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => walkInput.keys.delete(e.code)
    const onBlur = () => walkInput.clear()

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    addEventListener('keydown', onKeyDown)
    addEventListener('keyup', onKeyUp)
    addEventListener('blur', onBlur)
    return () => {
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      removeEventListener('keydown', onKeyDown)
      removeEventListener('keyup', onKeyUp)
      removeEventListener('blur', onBlur)
    }
  }, [canvas])

  useFrame((_, delta) => {
    if (marker.current) {
      const goal = walker.current.active ? route.current.points.at(-1) : undefined
      marker.current.visible = goal !== undefined
      if (goal) marker.current.position.set(toMeters(goal[0]), 0.012, toMeters(goal[1]))
    }
    const dt = Math.min(delta, 0.05)
    const move = transition.current
    if (move) {
      move.time += dt / TRANSITION_SECONDS
      const k = easeInOut(Math.min(move.time, 1))
      camera.position.lerpVectors(move.from.position, move.to.position, k)
      camera.quaternion.slerpQuaternions(move.from.quaternion, move.to.quaternion, k)
      camera.fov = THREE.MathUtils.lerp(move.from.fov, move.to.fov, k)
      camera.updateProjectionMatrix()
      if (move.time >= 1) {
        transition.current = null
        move.arrive()
      }
    } else if (walker.current.active) {
      walk(dt)
    } else {
      controls.current?.update()
    }
  })

  function walk(dt: number) {
    const w = walker.current
    const { keys, joystick } = walkInput
    const pressed = (...codes: string[]) => (codes.some((c) => keys.has(c)) ? 1 : 0)

    w.yaw += (pressed('ArrowLeft', 'KeyQ') - pressed('ArrowRight', 'KeyE')) * TURN_SPEED * dt
    const forward = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown') - joystick.y
    const sideways = pressed('KeyD') - pressed('KeyA') + joystick.x
    const running = pressed('ShiftLeft', 'ShiftRight') || Math.hypot(joystick.x, joystick.y) > JOYSTICK_RUN
    const speed = WALK_SPEED * (running ? RUN_FACTOR : 1)

    let targetX = 0
    let targetZ = 0
    const r = route.current
    if (walkInput.goTo) {
      Object.assign(r, { points: findPath(w.position, walkInput.goTo, walls), stuck: 0, turns: true })
      walkInput.goTo = null
    }
    const isSteering = Math.abs(forward) > DEAD_ZONE || Math.abs(sideways) > DEAD_ZONE
    if (isSteering) r.points = []
    while (r.points.length && Math.hypot(r.points[0][0] - w.position[0], r.points[0][1] - w.position[1]) < ARRIVED) r.points.shift()
    if (r.points.length) {
      const [dx, dy] = [toMeters(r.points[0][0] - w.position[0]), toMeters(r.points[0][1] - w.position[1])]
      const distance = Math.hypot(dx, dy)
      // Freia ao chegar a cada ponto, para não passar dele nem cortar a quina.
      const pace = Math.min(WALK_SPEED * RUN_FACTOR * 0.7, 0.25 + distance * 3)
      targetX = (dx / distance) * pace
      targetZ = (dy / distance) * pace
      if (r.turns && distance > 0.25) {
        const turn = Math.atan2(-dx, -dy) - w.yaw
        w.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-3 * dt))
      }
    } else if (isSteering) {
      // Na diagonal, a soma não pode passar da velocidade normal.
      const length = Math.max(1, Math.hypot(forward, sideways))
      targetX = ((-Math.sin(w.yaw) * forward + Math.cos(w.yaw) * sideways) / length) * speed
      targetZ = ((-Math.cos(w.yaw) * forward - Math.sin(w.yaw) * sideways) / length) * speed
    }
    const k = 1 - Math.exp(-SMOOTHING * dt)
    w.vx += (targetX - w.vx) * k
    w.vz += (targetZ - w.vz) * k

    const before = w.position
    w.position = step(before, [w.vx * dt * 1000, w.vz * dt * 1000], walls)
    // O balanço segue o que a pessoa andou de fato: encostada na parede, a câmera não treme.
    const walked = toMeters(Math.hypot(w.position[0] - before[0], w.position[1] - before[1]))
    w.bob += walked * BOB_RATE
    if (walked > 0.001 && (isSteering || r.points.length)) {
      if (!useViewer.getState().hasWalked) useViewer.getState().setHasWalked()
    }
    // Uma porta fechada no meio do caminho, por exemplo.
    r.stuck = r.points.length && walked < 0.1 * dt ? r.stuck + dt : 0
    if (r.stuck > GIVE_UP) r.points = []
    const bob = Math.sin(w.bob) * BOB_HEIGHT * Math.min(walked / dt / WALK_SPEED, 1.6)

    camera.position.set(toMeters(w.position[0]), EYE_HEIGHT + bob, toMeters(w.position[1]))
    camera.quaternion.copy(lookRotation(w.yaw, w.pitch))

    const { roomName, setRoomName } = useViewer.getState()
    const name = roomAt(areas, w.position)?.name ?? null
    if (name && name !== roomName) setRoomName(name)
  }

  return (
    <mesh ref={marker} rotation-x={-Math.PI / 2} visible={false}>
      <ringGeometry args={[0.13, 0.19, 32]} />
      <meshBasicMaterial color="#e8803a" transparent opacity={0.85} depthWrite={false} />
    </mesh>
  )
}
