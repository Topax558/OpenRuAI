import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export class ProcessMonitor {
  private timer: NodeJS.Timeout | null = null
  private polling = false
  private running = new Set<string>()

  constructor(private readonly onChange: (processes: string[]) => void) {}

  start(): void {
    void this.poll()
    this.timer = setInterval(() => void this.poll(), 30 * 60 * 1000)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async refresh(): Promise<void> {
    await this.poll()
  }

  private async poll(): Promise<void> {
    if (this.polling) return
    this.polling = true
    try {
      const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
        windowsHide: true,
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
      })
      const next = new Set<string>()
      for (const line of stdout.split(/\r?\n/)) {
        const name = /^"([^"]+)"/.exec(line)?.[1]
        if (name) next.add(name)
      }
      if (!setsEqual(next, this.running)) {
        this.running = next
        this.onChange([...next])
      }
    } catch {
      // Сохраняем последнее известное состояние до следующего опроса.
    } finally {
      this.polling = false
    }
  }
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((value) => b.has(value))
}
