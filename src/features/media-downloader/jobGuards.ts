export interface SimpleJobBusyShape {
  starting: boolean
  status: { state: string } | null
  error: unknown
}

export function isSimpleJobBusy(job: SimpleJobBusyShape | null | undefined): boolean {
  return Boolean(
    job && !job.error && (job.starting || !job.status || job.status.state === 'running'),
  )
}

export function canStartDownload(
  simpleJob: SimpleJobBusyShape | null | undefined,
  advancedRunning: boolean,
): boolean {
  return !isSimpleJobBusy(simpleJob) && !advancedRunning
}

export function isExpiredMediaError(message: string | undefined): boolean {
  return Boolean(message && /HTTP\s*(?:403|410)\b|SERVER_FORBIDDEN/i.test(message))
}

export function shouldRefreshRetryOnError(
  status: { state: string; error?: string },
  allowRefreshRetry: boolean,
): boolean {
  return (
    allowRefreshRetry &&
    status.state === 'error' &&
    isExpiredMediaError(status.error)
  )
}
