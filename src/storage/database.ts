import { pack, unpack, type Work } from './work'

const STORE = 'projetos'
/** Um projeto por vez: o novo toma o lugar do anterior. */
const KEY = 'atual'

let connection: Promise<IDBDatabase> | null = null

/** O IndexedDB guarda a foto como ela é; o localStorage só aceita texto e tem pouco espaço. */
function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('cabe-aqui', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      // O celular pode fechar o banco com a aba parada; a próxima gravação abre de novo.
      database.onclose = () => (connection = null)
      database.onversionchange = () => {
        database.close()
        connection = null
      }
      resolve(database)
    }
  }).catch((error) => {
    connection = null
    throw error
  })
  return connection
}

/** Termina quando a gravação está mesmo no disco, e não quando o pedido foi aceito. */
async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    // Sem esperar por outros pedidos: a página pode estar fechando.
    transaction.commit()
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error)
  })
}

export const saveWork = (work: Work) => run('readwrite', (s) => s.put(pack(work), KEY)).then(() => {})
export const deleteWork = () => run('readwrite', (s) => s.delete(KEY))

/** O que há guardado. `damaged` é um projeto que existe mas não dá mais para abrir. */
export async function loadWork(): Promise<Work | 'damaged' | null> {
  const stored = await run('readonly', (s) => s.get(KEY))
  if (stored === undefined) return null
  try {
    return unpack(stored)
  } catch {
    return 'damaged'
  }
}
