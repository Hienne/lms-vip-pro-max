import { inject, type Provider } from '@angular/core';
import { EditingCommandSchema, editingSocket } from '@lms/contracts';
import type { EditingLine } from '@lms/mocks';
import { OPEN_SOCKET } from '../../http/endpoint-client';
import { MockBackend } from './mock-api.interceptor';

/** The part of a browser socket `EndpointClient` uses, answered in memory. */
class MockSocket {
  readyState: number = WebSocket.CONNECTING;
  readonly bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  private line: EditingLine | undefined;

  constructor(url: URL, backend: MockBackend | null) {
    queueMicrotask(() => {
      if (this.readyState !== WebSocket.CONNECTING) return;
      this.readyState = WebSocket.OPEN;
      if (url.pathname === editingSocket.path)
        this.line = backend?.editing.connect(
          url.searchParams.get('ticket') ?? '',
          {
            receive: (event) => {
              if (this.readyState === WebSocket.OPEN)
                this.onmessage?.({ data: JSON.stringify(event) });
            },
            closed: (code) => this.closed(code),
          },
        );
      if (this.line) this.onopen?.();
      else this.closed(1006);
    });
  }

  send(data: string): void {
    this.line?.say(EditingCommandSchema.parse(JSON.parse(data)));
  }

  close(): void {
    this.line?.leave();
    this.closed(1000);
  }

  private closed(code: number): void {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.onclose?.({ code });
  }
}

/** Every socket is refused, as behind a proxy that does not pass them on. */
export const NO_SOCKETS: Provider = {
  provide: OPEN_SOCKET,
  useValue: (url: URL) => new MockSocket(url, null) as unknown as WebSocket,
};

/** Sockets answered by the in-memory backend of the spec. */
export const MOCK_SOCKETS: Provider = {
  provide: OPEN_SOCKET,
  useFactory: () => {
    const backend = inject(MockBackend);
    return (url: URL) => new MockSocket(url, backend) as unknown as WebSocket;
  },
};
