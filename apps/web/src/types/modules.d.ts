declare module 'heic-convert' {
  interface ConvertOptions {
    /** HEIC/HEIF file contents. */
    buffer: ArrayBufferLike | Uint8Array;
    format: 'JPEG' | 'PNG';
    /** 0–1, JPEG only. */
    quality?: number;
  }
  export default function convert(options: ConvertOptions): Promise<ArrayBuffer>;
}

declare module '@ordery/ui/tailwind-preset' {
  const preset: Record<string, unknown>;
  export default preset;
}

declare module '*.css';
