// RFC 1321 MD5 over UTF-8 bytes，仅用于 WBI 请求签名。
// 常量直接写出，避免 Math.sin 在不同引擎上的浮点差异导致签名错误。

const K = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee,
  0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
  0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
  0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
  0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
  0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05,
  0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039,
  0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
  0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
]

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]

function rotl(value: number, shift: number): number {
  return (value << shift) | (value >>> (32 - shift))
}

function hexLe(word: number): string {
  let out = ''
  for (let i = 0; i < 4; i += 1) {
    out += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0')
  }
  return out
}

export function md5Hex(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const len = bytes.length
  const paddedLength = ((len + 9 + 63) >> 6) << 6
  const words = new Int32Array(paddedLength >> 2)
  for (let i = 0; i < len; i += 1) {
    words[i >> 2] |= bytes[i]! << ((i & 3) << 3)
  }
  words[len >> 2] |= 0x80 << ((len & 3) << 3)
  words[words.length - 2] = len << 3
  words[words.length - 1] = Math.floor(len / 0x20000000)

  let a0 = 0x67452301
  let b0 = 0xefcdab89 | 0
  let c0 = 0x98badcfe | 0
  let d0 = 0x10325476 | 0

  for (let block = 0; block < words.length; block += 16) {
    let a = a0
    let b = b0
    let c = c0
    let d = d0
    for (let i = 0; i < 64; i += 1) {
      let f: number
      let g: number
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) & 15
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) & 15
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) & 15
      }
      f = (f + a + K[i]! + words[block + g]!) | 0
      a = d
      d = c
      c = b
      b = (b + rotl(f, SHIFTS[(i >> 4) * 4 + (i & 3)]!)) | 0
    }
    a0 = (a0 + a) | 0
    b0 = (b0 + b) | 0
    c0 = (c0 + c) | 0
    d0 = (d0 + d) | 0
  }

  return hexLe(a0) + hexLe(b0) + hexLe(c0) + hexLe(d0)
}
