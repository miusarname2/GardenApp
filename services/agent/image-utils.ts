import { File } from 'expo-file-system';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';

export const MAX_IMAGE_BYTES = 1_500_000;

const IMAGE_COMPRESSION_STEPS = [
  { width: 1024, compress: 0.72 },
  { width: 800, compress: 0.56 },
  { width: 640, compress: 0.42 },
] as const;

export class ImageTooLargeError extends Error {
  constructor(message = 'Image exceeds maximum allowed size') {
    super(message);
    this.name = 'ImageTooLargeError';
  }
}

function estimateBase64DecodedBytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export interface PreparedImagePayload {
  uri: string;
  base64: string;
  mimeType: 'image/jpeg';
  byteSize: number;
}

/**
 * Resizes and compresses an image to JPEG, stepping down resolution/quality if needed
 * to stay strictly within `maxBytes`.
 */
export async function prepareImageForAgent(
  sourceUri: string,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<PreparedImagePayload> {
  for (const step of IMAGE_COMPRESSION_STEPS) {
    const manipulated = await manipulateAsync(
      sourceUri,
      [{ resize: { width: step.width } }],
      {
        compress: step.compress,
        format: SaveFormat.JPEG,
        base64: true,
      },
    );

    if (!manipulated.base64) {
      throw new Error('IMAGE_ENCODE_FAILED');
    }

    const byteSize = estimateBase64DecodedBytes(manipulated.base64);
    if (byteSize <= maxBytes) {
      return {
        uri: manipulated.uri,
        base64: manipulated.base64,
        mimeType: 'image/jpeg',
        byteSize,
      };
    }
  }

  throw new ImageTooLargeError();
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return globalThis.btoa(binary);
}

export async function readAudioFileAsBase64(uri: string): Promise<{ base64: string; mimeType: string }> {
  const file = new File(uri);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const base64 = uint8ArrayToBase64(bytes);
  const lower = uri.toLowerCase();
  const mimeType = lower.endsWith('.wav')
    ? 'audio/wav'
    : lower.endsWith('.caf')
      ? 'audio/x-caf'
      : 'audio/mp4';

  return { base64, mimeType };
}
