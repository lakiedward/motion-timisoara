const HEADERS = {
  'image/jpeg': [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/webp': [0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
  'image/gif': [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
} as const

export type ImageType = keyof typeof HEADERS

export function imageFile(name: string, type: ImageType = 'image/jpeg', size = 0): File {
  const header = new Uint8Array(HEADERS[type])
  const parts: BlobPart[] = [header]
  if (size > header.length) parts.push(new Uint8Array(size - header.length))
  return new File(parts, name, { type })
}

export function contentFor(type: string): BlobPart {
  return type in HEADERS ? new Uint8Array(HEADERS[type as ImageType]) : 'x'
}
