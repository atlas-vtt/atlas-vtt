/** Base64 characters decoded per task; a multiple of four, so every slice decodes on its own. */
const SLICE = 1 << 20;

/** A turn of this thread's other work, without the four milliseconds nested timers wait. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (): void => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * Decodes what the build inlined: base64, then gzip. This runs in the window's own thread, so the
 * base64 is decoded a megabyte per task and the window keeps drawing; the gzip stream decodes off
 * the thread.
 */
export async function gunzipBase64(text: string): Promise<Uint8Array<ArrayBuffer>> {
  let at = 0;
  const gzip = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller): Promise<void> {
      if (at >= text.length) {
        controller.close();
        return;
      }
      await nextTask();
      const binary = atob(text.slice(at, at + SLICE));
      at += SLICE;
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      controller.enqueue(bytes);
    },
  });
  return new Uint8Array(await new Response(gzip.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
