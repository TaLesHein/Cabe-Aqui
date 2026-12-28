import type { RoomLayouts } from '../model/arrange'
import type { Project } from '../model/schema'

/** O que o arquivo baixado leva: a planta e as arrumações, com a escolhida, e o andar. A foto da planta não vai. */
export type Visit = { project: Project; rooms: RoomLayouts[]; choices: Record<string, number>; floor: number }

/** Nome do modelo que o site publica: o visualizador inteiro numa página só, sem planta nenhuma. */
export const TEMPLATE = 'visita.html'
export const DATA_ID = 'visita'
const TITLE = '<title>Cabe Aqui</title>'
const SLOT = `<script type="application/json" id="${DATA_ID}"></script>`

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/**
 * Encaixa a visita no modelo. O nome do apartamento e dos cômodos é texto livre: sem trocar o `<`,
 * um nome com `</script>` fecharia o bloco de dados e o resto viraria código da página.
 */
export function visitFile(template: string, visit: Visit): string {
  if (!template.includes(TITLE) || !template.includes(SLOT)) throw new Error('Modelo da visita inválido')
  const data = JSON.stringify(visit).replace(/</g, '\\u003c')
  // Com função, um `$` no nome não vira comando do `replace`.
  return template
    .replace(TITLE, () => `<title>${escapeText(visit.project.name)} · Cabe Aqui</title>`)
    .replace(SLOT, () => SLOT.replace('></', () => `>${data}</`))
}

/** "Meu apartamento" → "meu-apartamento.html", sem acento nem sinal que algum sistema recuse. */
export function fileName(name: string): string {
  const plain = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const slug = plain.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${slug || 'apartamento'}.html`
}

/** Monta o arquivo no próprio aparelho e entrega ao navegador para salvar. */
export async function downloadVisit(visit: Visit): Promise<void> {
  // `no-cache` confere se o modelo guardado ainda é o do site no ar.
  const response = await fetch(import.meta.env.BASE_URL + TEMPLATE, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`Modelo da visita: ${response.status}`)
  const url = URL.createObjectURL(new Blob([visitFile(await response.text(), visit)], { type: 'text/html' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName(visit.project.name) })
  link.click()
  // O navegador ainda está lendo o arquivo quando o clique volta.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
