declare module 'node:crypto' {
  export function randomUUID(): string
  export function randomBytes(size: number): any
  export function createHash(algorithm: string): {
    update(value: string | Uint8Array): any
    digest(encoding?: string): string
  }
  export function createCipheriv(algorithm: string, key: any, iv: any): {
    update(value: string, inputEncoding?: string): any
    final(): any
    getAuthTag(): any
  }
  export function createDecipheriv(algorithm: string, key: any, iv: any): {
    update(value: any): any
    final(): any
    setAuthTag(tag: any): void
  }
}
