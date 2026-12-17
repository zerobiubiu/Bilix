export const BILIBILI_REFERER = 'https://www.bilibili.com/'
export const DEFAULT_MEDIA_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export interface DownloadCommandInput {
  url: string
  filename: string
  referer?: string
  userAgent?: string
}

function doubleQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function sanitizeFilename(value: string): string {
  return value.replace(/[\\/:*?"<>|\r\n]/g, '_').trim() || 'bilibili-media'
}

export function buildCurlCommand(input: DownloadCommandInput): string {
  const referer = input.referer ?? BILIBILI_REFERER
  const userAgent = input.userAgent ?? DEFAULT_MEDIA_USER_AGENT
  return [
    'curl -L',
    `-H ${doubleQuote(`Referer: ${referer}`)}`,
    `-H ${doubleQuote(`User-Agent: ${userAgent}`)}`,
    `-o ${doubleQuote(sanitizeFilename(input.filename))}`,
    doubleQuote(input.url),
  ].join(' ')
}

export function buildAria2cCommand(input: DownloadCommandInput): string {
  const referer = input.referer ?? BILIBILI_REFERER
  const userAgent = input.userAgent ?? DEFAULT_MEDIA_USER_AGENT
  return [
    'aria2c',
    `--header=${doubleQuote(`Referer: ${referer}`)}`,
    `--header=${doubleQuote(`User-Agent: ${userAgent}`)}`,
    `-o ${doubleQuote(sanitizeFilename(input.filename))}`,
    doubleQuote(input.url),
  ].join(' ')
}
