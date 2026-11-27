import { File } from 'expo-file-system';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';

const MAX_IMAGE_WIDTH = 1024;
const JPEG_QUALITY = 0.72;

export interface PreparedImagePayload {
  uri: string;
  base64: string;
  mimeType: 'image/jpeg';
}

/**
 * Resizes and compresses an image to max 1024px wide JPEG (0.72 quality),
 * matching Bases/Agrobot-Ai-main to keep token/bandwidth cost low.
 */
export async function prepareImageForAgent(sourceUri: string): Promise<PreparedImagePayload> {
  const manipulated = await manipulateAsync(
    sourceUri,
    [{ resize: { width: MAX_IMAGE_WIDTH } }],
    {
      compress: JPEG_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    },
  );

  if (!manipulated.base64) {
    throw new Error('IMAGE_ENCODE_FAILED');
  }

  return {
    uri: manipulated.uri,
    base64: manipulated.base64,
    mimeType: 'image/jpeg',
  };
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
