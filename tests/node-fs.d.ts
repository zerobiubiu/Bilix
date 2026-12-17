declare module 'node:fs' {
  export function openSync(path: string, flags: string): number
  export function writeSync(
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number,
  ): number
  export function closeSync(fd: number): void
  export function readFileSync(path: string): Uint8Array
  export function existsSync(path: string): boolean
  export function unlinkSync(path: string): void
}
