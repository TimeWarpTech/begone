// jpeg-js ships no types for its decoder alone. Only what skyWorker.ts uses of it.
declare module 'jpeg-js/lib/decoder.js' {
  export default function decode(
    data: ArrayBuffer,
    options: { useTArray: true },
  ): { width: number; height: number; data: Uint8Array };
}
