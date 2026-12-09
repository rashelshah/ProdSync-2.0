declare module 'socket.io' {
  export interface BroadcastOperator {
    to(room: string): BroadcastOperator
    emit(...args: any[]): void
  }
  export class Server {
    constructor(server?: any, options?: any)
    use(handler: any): this
    on(event: string, handler: any): this
    to(room: string): BroadcastOperator
    emit(...args: any[]): boolean
    fetchSockets(): Promise<Array<{ data: any; join(room: string): void | Promise<void>; leave(room: string): void | Promise<void> }>>
  }
}
