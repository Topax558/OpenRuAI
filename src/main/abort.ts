export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Подключение отменено.')
}

export function timeoutSignal(timeoutMs: number, parent?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return parent ? AbortSignal.any([parent, timeout]) : timeout
}
