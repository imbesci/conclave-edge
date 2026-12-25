/** Stands in for the browser's WebSocket: a test opens it, sends frames and closes it with a code. */
export class FakeSocket {
  static all: FakeSocket[] = [];
  static OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
  static last(part = "/live"): FakeSocket {
    return FakeSocket.all.filter((s) => s.url.includes(part)).at(-1)!;
  }
  receive(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}
