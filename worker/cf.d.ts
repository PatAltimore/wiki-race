// Just the bits of the Cloudflare Workers runtime we use, so the worker type-checks
// together with the rest of the project without pulling in the full workers-types.
interface CFWebSocket extends WebSocket {
  accept(): void;
}
declare class WebSocketPair {
  0: CFWebSocket;
  1: CFWebSocket;
}
interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}
interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}
interface DurableObjectState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
  };
}
