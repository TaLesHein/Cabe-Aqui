import * as THREE from 'three'

/** Sorteio com semente: o piso sai igual em toda abertura do site. */
export function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s + 1831565813) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Piso de tábuas desenhado em canvas, como nos simuladores originais. */
export function woodFloorTexture(color: string): THREE.CanvasTexture {
  const size = 256
  const planks = 6
  const plank = size / planks
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const random = seededRandom(11)

  g.fillStyle = color
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < planks; i++) {
    const tone = (random() - 0.5) * 0.16
    g.fillStyle = tone > 0 ? `rgba(255,255,255,${tone})` : `rgba(0,0,0,${-tone})`
    g.fillRect(i * plank, 0, plank, size)
    for (let k = 0; k < 16; k++) {
      g.strokeStyle = `rgba(0,0,0,${0.03 + random() * 0.05})`
      g.beginPath()
      const x = i * plank + random() * plank
      g.moveTo(x, 0)
      g.lineTo(x + (random() - 0.5) * 8, size)
      g.stroke()
    }
    g.fillStyle = 'rgba(0,0,0,.28)'
    g.fillRect(i * plank, 0, 1.6, size)
    g.fillStyle = 'rgba(0,0,0,.16)'
    g.fillRect(i * plank, Math.floor(random() * size), plank, 1.6)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Uma peça de porcelanato com rejunte; repetida, forma o piso frio. */
export function tileFloorTexture(color: string): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const random = seededRandom(7)

  g.fillStyle = color
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < 260; i++) {
    g.fillStyle = random() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.025)'
    g.fillRect(random() * size, random() * size, 4 + random() * 26, 2 + random() * 6)
  }
  g.strokeStyle = 'rgba(70,64,58,.55)'
  g.lineWidth = 3
  g.strokeRect(0, 0, size, size)

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Veio de madeira na vertical, para os planejados. */
export function woodGrainTexture(color: string): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const random = seededRandom(23)

  g.fillStyle = color
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = random() > 0.4 ? `rgba(70,40,15,${0.04 + random() * 0.1})` : 'rgba(255,240,215,.08)'
    g.lineWidth = 0.6 + random() * 2
    const x = random() * size
    g.beginPath()
    g.moveTo(x, 0)
    g.bezierCurveTo(x + (random() - 0.5) * 14, size / 3, x + (random() - 0.5) * 14, (size * 2) / 3, x + (random() - 0.5) * 6, size)
    g.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

const repeating = (canvas: HTMLCanvasElement) => {
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Fachada com `cells` janelas por `cells` andares: de dia o vidro, de noite as que estão acesas. */
export function facadeTextures(cells: number) {
  const cell = 64
  const canvases = [0, 1].map(() => Object.assign(document.createElement('canvas'), { width: cells * cell, height: cells * cell }))
  const [day, night] = canvases.map((c) => c.getContext('2d')!)
  const random = seededRandom(17)
  day.fillStyle = '#ffffff'
  day.fillRect(0, 0, cells * cell, cells * cell)
  night.fillStyle = '#000000'
  night.fillRect(0, 0, cells * cell, cells * cell)
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const [x, y] = [i * cell, j * cell]
      day.fillStyle = 'rgba(0,0,0,.12)'
      day.fillRect(x, y + cell - 4, cell, 4)
      day.fillStyle = ['#7f97a8', '#8ea5b4', '#6d8595', '#a3b0b8'][Math.floor(random() * 4)]
      day.fillRect(x + 14, y + 14, 36, 28)
      day.fillStyle = '#e8e8e6'
      day.fillRect(x + 31, y + 14, 2, 28)
      day.fillRect(x + 12, y + 42, 40, 3)
      if (random() < 0.35) {
        night.fillStyle = ['#ffcf87', '#ffe2b0', '#dfe8ff'][Math.floor(random() * 3)]
        night.fillRect(x + 14, y + 14, 36, 28)
      }
    }
  }
  const [map, lit] = canvases.map(repeating)
  return { map, lit }
}

/** Um quarteirão visto de cima, com calçada e metade de cada rua em volta. Medidas em metros. */
export function streetTexture(block: number, street: number, sidewalk: number): THREE.CanvasTexture {
  const size = 1024
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const g = canvas.getContext('2d')!
  const random = seededRandom(5)
  const px = size / block
  const square = (inset: number, color: string) => {
    g.fillStyle = color
    g.fillRect(inset * px, inset * px, size - 2 * inset * px, size - 2 * inset * px)
  }
  square(0, '#6e7072')
  // Metade da faixa em cada borda; o quarteirão vizinho desenha a outra metade.
  g.fillStyle = '#e9e6dc'
  for (let at = 6; at < block - 6; at += 4) {
    for (const edge of [0, size - 0.08 * px]) {
      g.fillRect(at * px, edge, 2 * px, 0.08 * px)
      g.fillRect(edge, at * px, 0.08 * px, 2 * px)
    }
  }
  square(street / 2, '#c4c0b6')
  square(street / 2 + sidewalk, '#b4bca3')
  const inset = street / 2 + sidewalk
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${random() < 0.5 ? '60,80,40' : '200,205,160'},.06)`
    const [x, y, r] = [inset + 1 + random() * (block - 2 * inset - 2), inset + 1 + random() * (block - 2 * inset - 2), 0.15 + random() * 0.35]
    g.beginPath()
    g.arc(x * px, y * px, r * px, 0, 7)
    g.fill()
  }
  return repeating(canvas)
}
