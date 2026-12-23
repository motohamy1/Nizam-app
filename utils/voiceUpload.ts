import * as FileSystem from 'expo-file-system/legacy';
import { FileSystemUploadType } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

export function getConvexSiteUrl(): string | null {
  const explicit = process.env.EXPO_PUBLIC_CONVEX_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const cloud = process.env.EXPO_PUBLIC_CONVEX_URL?.trim();
  if (cloud && cloud.includes('.convex.cloud')) {
    return cloud.replace(/\.convex\.cloud\/?$/, '.convex.site');
  }
  return null;
}

export function getVoiceMimeType(uri: string): string {
  const lower = (uri || '').toLowerCase();
  if (Platform.OS === 'web' || lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  return 'audio/m4a';
}

export async function postVoiceBinary<T = any>(
  path: string,
  uri: string,
  params: Record<string, string | number | boolean | undefined | null>,
  mimeTypeOverride?: string
): Promise<T> {
  const siteUrl = getConvexSiteUrl();
  if (!siteUrl) {
    throw new Error('Convex site URL is not configured');
  }

  const mimeType = mimeTypeOverride || getVoiceMimeType(uri);
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      query.set(k, String(v));
    }
  }
  if (!query.has('mimeType')) {
    query.set('mimeType', mimeType);
  }

  const url = `${siteUrl}${path.startsWith('/') ? path : `/${path}`}?${query.toString()}`;

  if (Platform.OS !== 'web') {
    const res = await FileSystem.uploadAsync(url, uri, {
      httpMethod: 'POST',
      uploadType: FileSystemUploadType.BINARY_CONTENT,
      headers: {
        'Content-Type': mimeType,
      },
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Voice HTTP request failed (${res.status}): ${res.body}`);
    }
    return JSON.parse(res.body) as T;
  }

  const fileResp = await fetch(uri);
  const blob = await fileResp.blob();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': mimeType },
    body: blob,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Voice HTTP request failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T;
}
