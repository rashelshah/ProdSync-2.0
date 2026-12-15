declare module 'node:buffer' {
  export const Buffer: {
    from(input: any, encoding?: string): any
    concat(list: any[]): any
    byteLength(input: string, encoding?: string): number
  }
}
