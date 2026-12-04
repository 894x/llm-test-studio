import type { Zlib } from "fflate"

const pngSignature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
const pngMaxDimension = 0x7fff_ffff
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb8_8320 : 0)
  }
  return crc
})

// A PNG can exceed the webview's canvas height. Compress the pages as one
// sequence of scanlines so the complete report never needs a single canvas.
export async function reportCanvasesToPNG(pages: AsyncIterable<HTMLCanvasElement>): Promise<Blob> {
  const { Zlib } = await import("fflate")
  const imageChunks: Uint8Array<ArrayBuffer>[] = []
  const compressor = new Zlib({ level: 4 }, data => {
    if (data.length) imageChunks.push(pngChunk("IDAT", data))
  })
  let width = 0
  let height = 0
  for await (const page of pages) {
    width ||= page.width
    if (page.width !== width || width <= 0 || width > pngMaxDimension || page.height <= 0) {
      throw new Error("Invalid PNG report page dimensions")
    }
    height += page.height
    if (height > pngMaxDimension) throw new Error("PNG report is too tall")
    compressPage(compressor, page)
  }
  if (!height) throw new Error("A PNG report needs at least one page")
  compressor.push(new Uint8Array(), true)

  const header = new Uint8Array(13)
  const headerView = new DataView(header.buffer)
  headerView.setUint32(0, width)
  headerView.setUint32(4, height)
  header[8] = 8
  header[9] = 6
  return new Blob([
    pngSignature, pngChunk("IHDR", header), ...imageChunks, pngChunk("IEND", new Uint8Array()),
  ], { type: "image/png" })
}

function compressPage(compressor: Zlib, page: HTMLCanvasElement) {
  const context = page.getContext("2d")
  if (!context) throw new Error("PNG report canvas is unavailable")
  const pixels = context.getImageData(0, 0, page.width, page.height).data
  const stride = page.width * 4
  // Each PNG scanline starts with a filter byte. Zero leaves the RGBA data unchanged.
  const rows = new Uint8Array((stride + 1) * page.height)
  for (let row = 0; row < page.height; row++) {
    rows.set(pixels.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1)
  }
  compressor.push(rows)
}

function pngChunk(type: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(12 + payload.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, payload.length)
  for (let byte = 0; byte < 4; byte++) chunk[4 + byte] = type.charCodeAt(byte)
  chunk.set(payload, 8)
  let crc = -1
  for (const byte of chunk.subarray(4, 8 + payload.length)) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]
  }
  view.setUint32(8 + payload.length, crc ^ -1)
  return chunk
}
