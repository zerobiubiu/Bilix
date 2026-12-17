declare module 'mp4box' {
  export interface MP4Sample {
    data: Uint8Array
    size: number
    duration: number
    cts: number
    dts: number
    is_sync: boolean
    timescale?: number
  }

  export interface MP4AudioTrackInfo {
    channel_count?: number
    sample_rate?: number
    sample_size?: number
  }

  export interface MP4VideoTrackInfo {
    width?: number
    height?: number
  }

  export interface MP4TrackInfo {
    id: number
    codec: string
    timescale: number
    track_width?: number
    track_height?: number
    channel_count?: number
    samplerate?: number
    samplesize?: number
    audio?: MP4AudioTrackInfo
    video?: MP4VideoTrackInfo
    avcDecoderConfigRecord?: Uint8Array
    hevcDecoderConfigRecord?: Uint8Array
  }

  export interface MP4Info {
    videoTracks: MP4TrackInfo[]
    audioTracks: MP4TrackInfo[]
  }

  export interface MP4BoxEntry {
    type?: string
    boxes?: unknown[]
  }

  export interface MP4File {
    onReady?: (info: MP4Info) => void
    onError?: (error: string) => void
    onSamples?: (id: number, user: unknown, samples: MP4Sample[]) => void
    appendBuffer(buffer: ArrayBuffer & { fileStart: number }): void
    flush(): void
    start(): void
    setExtractionOptions(id: number, user: unknown, options?: { nbSamples?: number }): void
    getTrackById(id: number): unknown
    addTrack(options: Record<string, unknown>): number | null
    addSample(
      trackId: number,
      data: Uint8Array,
      options?: {
        duration?: number
        cts?: number
        dts?: number
        is_sync?: boolean
        timescale?: number
      },
    ): void
    getBuffer(): ArrayBuffer
  }

  const MP4Box: {
    createFile(keepMdatData?: boolean, stream?: unknown): MP4File
    DataStream: unknown
    BoxParser: unknown
    ISOFile: unknown
  }

  export default MP4Box
}
