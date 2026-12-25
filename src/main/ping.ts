import { connect } from 'node:net'

export function tcpPing(host: string, port: number, timeoutMs = 4000, signal?: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now()
    const socket = connect({ host, port })
    let settled = false
    const onAbort = () => finish(new Error('Подключение отменено.'))
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      socket.destroy()
      if (error) reject(error)
      else resolve(Math.max(1, Math.round(performance.now() - startedAt)))
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish())
    socket.once('timeout', () => finish(new Error('Превышено время ожидания пинга.')))
    socket.once('error', (error) => finish(error))
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
}
