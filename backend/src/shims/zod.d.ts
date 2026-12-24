declare module 'zod' {
  export namespace z {
    type infer<T> = any
  }

  export const z: any

  export class ZodError extends Error {
    issues: Array<{ message: string }>
    flatten(): any
  }
}
