#!/usr/bin/env node
/**
 * 将 Extension.js 生成的 Chrome ZIP 打包为可安装的 CRX3 扩展包。
 * 仅使用 Node.js 内置模块，不引入额外依赖。
 *
 * 用法：
 *   node scripts/package-crx.mjs [--zip <path>] [--out <path>] [--key <pem>]
 *
 * 默认值：
 *   --zip  dist/bilix-<version>-chrome.zip
 *   --out  dist/Bilix-v<version>-chrome.crx
 *   --key  .crx-key/bilix.pem（不存在时自动生成 RSA 2048 私钥；请妥善备份，勿提交）
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CRX_MAGIC = Buffer.from('Cr24', 'ascii')
const SIGNATURE_CONTEXT = Buffer.from('CRX3 SignedData\0', 'ascii')

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) {
      args[key] = next
      i += 1
    } else {
      args[key] = 'true'
    }
  }
  return args
}

function encodeVarint(value) {
  let remaining = value
  const bytes = []
  while (remaining >= 0x80) {
    bytes.push((remaining % 0x80) | 0x80)
    remaining = Math.floor(remaining / 0x80)
  }
  bytes.push(remaining)
  return Buffer.from(bytes)
}

function pbBytes(fieldNumber, data) {
  return Buffer.concat([
    encodeVarint((fieldNumber << 3) | 2),
    encodeVarint(data.length),
    data,
  ])
}

function readVarint(buffer, start) {
  let result = 0
  let multiplier = 1
  let offset = start
  for (;;) {
    if (offset >= buffer.length) throw new Error('CRX protobuf varint 越界')
    const byte = buffer[offset]
    offset += 1
    result += (byte & 0x7f) * multiplier
    if ((byte & 0x80) === 0) break
    multiplier *= 128
    if (multiplier > 2 ** 53) throw new Error('CRX protobuf varint 过大')
  }
  return { value: result, offset }
}

function parsePbFields(buffer) {
  const fields = []
  let offset = 0
  while (offset < buffer.length) {
    const tag = readVarint(buffer, offset)
    offset = tag.offset
    const fieldNumber = Math.floor(tag.value / 8)
    const wireType = tag.value & 7
    if (wireType !== 2) {
      throw new Error(`不支持的 protobuf wire type ${wireType}`)
    }
    const length = readVarint(buffer, offset)
    offset = length.offset
    const end = offset + length.value
    if (end > buffer.length) throw new Error('CRX protobuf 字段越界')
    fields.push({ fieldNumber, data: buffer.subarray(offset, end) })
    offset = end
  }
  return fields
}

function extensionIdFromCrxId(crxId) {
  let id = ''
  for (const byte of crxId) {
    id += String.fromCharCode(97 + (byte >> 4))
    id += String.fromCharCode(97 + (byte & 0x0f))
  }
  return id
}

function loadOrCreatePrivateKey(keyPath) {
  if (existsSync(keyPath)) {
    return createPrivateKey(readFileSync(keyPath))
  }
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  mkdirSync(dirname(keyPath), { recursive: true })
  writeFileSync(keyPath, privateKey, { mode: 0o600 })
  console.log(`已生成新的 CRX 签名私钥：${keyPath}`)
  console.log('请妥善备份该私钥，后续更新必须继续使用同一私钥以保持扩展 ID 不变；该文件已被 .gitignore 忽略。')
  return createPrivateKey(privateKey)
}

function buildCrx3(zipBytes, privateKey) {
  const publicKeyDer = createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
  const crxId = createHash('sha256').update(publicKeyDer).digest().subarray(0, 16)
  const signedHeaderData = pbBytes(1, crxId)
  const signedPayload = Buffer.concat([
    SIGNATURE_CONTEXT,
    uint32le(signedHeaderData.length),
    signedHeaderData,
    zipBytes,
  ])
  const signature = sign('sha256', signedPayload, privateKey)
  const proof = Buffer.concat([
    pbBytes(1, publicKeyDer),
    pbBytes(2, signature),
  ])
  const header = Buffer.concat([
    pbBytes(2, proof),
    pbBytes(10000, signedHeaderData),
  ])
  const crx = Buffer.concat([
    CRX_MAGIC,
    uint32le(3),
    uint32le(header.length),
    header,
    zipBytes,
  ])
  return { crx, crxId, publicKeyDer, signedHeaderData, signedPayload, signature }
}

function uint32le(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

function verifyCrx3(crxBytes) {
  if (crxBytes.length < 12 || !crxBytes.subarray(0, 4).equals(CRX_MAGIC)) {
    throw new Error('CRX 魔数校验失败')
  }
  const version = crxBytes.readUInt32LE(4)
  if (version !== 3) throw new Error(`CRX 版本应为 3，实际为 ${version}`)
  const headerSize = crxBytes.readUInt32LE(8)
  const header = crxBytes.subarray(12, 12 + headerSize)
  if (header.length !== headerSize) throw new Error('CRX 头部长度越界')
  const zipBytes = crxBytes.subarray(12 + headerSize)
  const fields = parsePbFields(header)
  const rsaField = fields.find((field) => field.fieldNumber === 2)
  const signedHeaderField = fields.find((field) => field.fieldNumber === 10000)
  if (!rsaField || !signedHeaderField) throw new Error('CRX 头部缺少 RSA 证明或签名数据')
  const proofFields = parsePbFields(rsaField.data)
  const publicKeyDer = proofFields.find((field) => field.fieldNumber === 1)?.data
  const signature = proofFields.find((field) => field.fieldNumber === 2)?.data
  if (!publicKeyDer || !signature) throw new Error('CRX RSA 证明字段不完整')
  const signedHeaderData = signedHeaderField.data
  const signedDataFields = parsePbFields(signedHeaderData)
  const crxId = signedDataFields.find((field) => field.fieldNumber === 1)?.data
  if (!crxId || crxId.length !== 16) throw new Error('CRX signed_header_data 缺少 16 字节 crx_id')
  const expectedCrxId = createHash('sha256').update(publicKeyDer).digest().subarray(0, 16)
  if (!crxId.equals(expectedCrxId)) throw new Error('CRX crx_id 与公钥不匹配')
  const signedPayload = Buffer.concat([
    SIGNATURE_CONTEXT,
    uint32le(signedHeaderData.length),
    signedHeaderData,
    zipBytes,
  ])
  const publicKey = createPublicKey({ key: publicKeyDer, format: 'der', type: 'spki' })
  const valid = verify('sha256', signedPayload, publicKey, signature)
  if (!valid) throw new Error('CRX3 签名校验失败')
  return {
    extensionId: extensionIdFromCrxId(crxId),
    payloadSize: zipBytes.length,
    headerSize,
  }
}

const args = parseArgs(process.argv.slice(2))
const manifest = JSON.parse(readFileSync(resolve(ROOT, 'src/manifest.json'), 'utf8'))
const version = typeof manifest.version === 'string' ? manifest.version : '0.0.0'
const zipPath = resolve(ROOT, args.zip ?? `dist/bilix-${version}-chrome.zip`)
const outPath = resolve(ROOT, args.out ?? `dist/Bilix-v${version}-chrome.crx`)
const keyPath = resolve(ROOT, args.key ?? '.crx-key/bilix.pem')

if (!existsSync(zipPath)) {
  console.error(`未找到扩展 ZIP：${zipPath}`)
  console.error('请先运行：bunx extension build --browser=chrome --zip')
  process.exit(1)
}

const zipBytes = readFileSync(zipPath)
const privateKey = loadOrCreatePrivateKey(keyPath)
const built = buildCrx3(zipBytes, privateKey)
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, built.crx)
const verified = verifyCrx3(readFileSync(outPath))
const sha256 = createHash('sha256').update(built.crx).digest('hex')
console.log(`CRX 输出：${outPath}`)
console.log(`扩展 ID：${verified.extensionId}`)
console.log(`文件大小：${built.crx.length} bytes（ZIP ${zipBytes.length} bytes）`)
console.log(`SHA-256：${sha256}`)
console.log('CRX3 签名自检通过。')
