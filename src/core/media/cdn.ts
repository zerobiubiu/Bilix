export type CdnVendor =
  | 'cos'
  | 'ali'
  | 'hw'
  | 'bos'
  | 'tx'
  | 'ks3'
  | 'ws'
  | 'oversea'
  | 'edge'
  | 'bili'
  | 'pcdn'
  | 'other'

export interface CdnCandidate {
  url: string
  host: string
  vendor: CdnVendor
  label: string
  isPcdn: boolean
  priority: number
  originalIndex: number
}

export interface CdnClassifyResult {
  vendor: CdnVendor
  label: string
  isPcdn: boolean
  priority: number
}

const VENDOR_RULES: Array<{
  vendor: CdnVendor
  label: string
  priority: number
  test: (host: string) => boolean
}> = [
  { vendor: 'cos', label: '腾讯云 COS', priority: 1, test: (host) => host.includes('mirrorcos') || host.includes('cos') },
  { vendor: 'ali', label: '阿里云', priority: 2, test: (host) => host.includes('mirrorali') || host.includes('aliyun') },
  { vendor: 'hw', label: '华为云', priority: 3, test: (host) => host.includes('mirrorhw') || host.includes('huaweicloud') },
  { vendor: 'bos', label: '百度云', priority: 4, test: (host) => host.includes('mirrorbos') || host.includes('bcebos') },
  { vendor: 'tx', label: '腾讯直连', priority: 5, test: (host) => host.includes('upcdntx') },
  { vendor: 'ks3', label: '金山云', priority: 6, test: (host) => host.includes('mirrorks3') || host.includes('ks3') },
  { vendor: 'ws', label: '网宿 CDN', priority: 7, test: (host) => host.includes('mirrorws') || host.includes('wangsu') },
  { vendor: 'oversea', label: '海外 CDN', priority: 8, test: (host) => host.includes('akamai') || host.includes('fastly') },
  { vendor: 'edge', label: 'B 站边缘节点', priority: 9, test: (host) => host.includes('mountaintoys') },
  { vendor: 'bili', label: 'Bilibili CDN', priority: 10, test: (host) => host.includes('bilivideo') },
]

export function classifyCdn(url: string): CdnClassifyResult {
  let host = ''
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    host = ''
  }
  if (host.includes('mcdn')) {
    return { vendor: 'pcdn', label: 'PCDN', isPcdn: true, priority: 100 }
  }
  for (const rule of VENDOR_RULES) {
    if (rule.test(host)) {
      return {
        vendor: rule.vendor,
        label: rule.label,
        isPcdn: false,
        priority: rule.priority,
      }
    }
  }
  return {
    vendor: 'other',
    label: host || '其他线路',
    isPcdn: false,
    priority: 20,
  }
}

function candidateFromUrl(url: string, originalIndex: number): CdnCandidate | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return null
    const info = classifyCdn(url)
    return {
      url: parsed.toString(),
      host: parsed.host,
      vendor: info.vendor,
      label: info.label,
      isPcdn: info.isPcdn,
      priority: info.priority,
      originalIndex,
    }
  } catch {
    return null
  }
}

export interface BuildCdnOptions {
  filterPcdn?: boolean
  preferredUrl?: string
}

export function buildCdnCandidates(
  baseUrl: string | null | undefined,
  backupUrls: readonly (string | null | undefined)[] = [],
  options: BuildCdnOptions = {},
): CdnCandidate[] {
  const rawUrls = [baseUrl, ...backupUrls]
  const seen = new Set<string>()
  const candidates: CdnCandidate[] = []
  rawUrls.forEach((raw, index) => {
    if (typeof raw !== 'string' || !raw.trim()) return
    const candidate = candidateFromUrl(raw.trim(), index)
    if (!candidate || seen.has(candidate.url)) return
    seen.add(candidate.url)
    candidates.push(candidate)
  })
  if (candidates.length === 0) return []

  const filterPcdn = options.filterPcdn !== false
  let filtered = candidates
  if (filterPcdn) {
    const nonPcdn = candidates.filter((candidate) => !candidate.isPcdn)
    // 仅当全部线路都是 PCDN 时保留降级候选，避免彻底无法下载。
    filtered = nonPcdn.length > 0 ? nonPcdn : candidates
  }

  const sorted = [...filtered].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority
    return a.originalIndex - b.originalIndex
  })

  if (options.preferredUrl) {
    const preferred = candidateFromUrl(options.preferredUrl, -1)
    if (preferred) {
      const index = sorted.findIndex((candidate) => candidate.url === preferred.url)
      if (index > 0) {
        const [picked] = sorted.splice(index, 1)
        if (picked) sorted.unshift(picked)
      }
    }
  }
  return sorted
}

export class CdnFailoverError extends Error {
  readonly attempts: number

  constructor(message: string, attempts: number) {
    super(message)
    this.name = 'CdnFailoverError'
    this.attempts = attempts
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error || '未知错误')
}

function errorIsAbort(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

export async function withCdnFailover<T>(
  candidates: readonly ({ url: string } | string)[],
  operation: (candidate: { url: string; index: number; label: string }) => Promise<T>,
  onAttemptError?: (error: unknown, index: number) => void,
): Promise<T> {
  if (candidates.length === 0) {
    throw new CdnFailoverError('没有可用的 CDN 线路', 0)
  }
  let lastError: unknown = null
  let failures = 0
  for (let index = 0; index < candidates.length; index += 1) {
    const entry = candidates[index]!
    const url = typeof entry === 'string' ? entry : entry.url
    const label = typeof entry === 'string' ? classifyCdn(url).label : classifyCdn(entry.url).label
    try {
      return await operation({ url, index, label })
    } catch (error) {
      if (errorIsAbort(error)) throw error
      lastError = error
      failures += 1
      onAttemptError?.(error, index)
    }
  }
  throw new CdnFailoverError(
    `CDN 线路均不可用（尝试 ${failures} 条）：${errorMessage(lastError)}`,
    failures,
  )
}
