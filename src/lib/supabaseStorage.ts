import {
  buildStorageObjectPath,
  isPrivateStorageBucket,
  resolveBucketForUploadKind,
  STORAGE_BUCKETS,
  type UploadTargetKind,
  validateStorageFile,
} from '../domain/storage';
import type { StorageBucketName } from '../domain/types';
import { getSupabaseClient, getSupabasePublicConfig, isSupabaseConfigured } from './supabase';

export interface SupabaseUploadResult {
  bucket: StorageBucketName;
  storagePath: string;
  publicUrl?: string;
  isPrivate: boolean;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  liveUploaded: boolean;
}

export function isLiveSupabaseStorageAvailable(): boolean {
  return isSupabaseConfigured();
}

export function getPublicStorageUrl(
  bucket: StorageBucketName,
  storagePath: string
): string | undefined {
  if (isPrivateStorageBucket(bucket)) {
    return undefined;
  }
  const client = getSupabaseClient();
  if (client) {
    const { data } = client.storage.from(bucket).getPublicUrl(storagePath);
    return data?.publicUrl;
  }
  const cfg = getSupabasePublicConfig();
  return `${cfg.url}/storage/v1/object/public/${bucket}/${storagePath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
}

export async function createPrivateDocumentSignedUrl(
  storagePath: string,
  expiresInSeconds = 120
): Promise<{ signedUrl?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase is not configured in this environment.' };
  }
  const { data, error } = await client.storage
    .from(STORAGE_BUCKETS.PROPERTY_DOCUMENTS)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return { error: error?.message || 'Unable to generate temporary document link.' };
  }
  return { signedUrl: data.signedUrl };
}

export async function deleteStorageObject(
  bucket: StorageBucketName,
  storagePath: string
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: true };
  }
  const { error } = await client.storage.from(bucket).remove([storagePath]);
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

async function uploadViaXhr(params: {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  bucket: StorageBucketName;
  storagePath: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const encodedPath = params.storagePath
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const endpoint = `${params.supabaseUrl}/storage/v1/object/${params.bucket}/${encodedPath}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.setRequestHeader('Authorization', `Bearer ${params.accessToken}`);
    xhr.setRequestHeader('apikey', params.anonKey);
    xhr.setRequestHeader('x-upsert', 'true');
    if (params.file.type) {
      xhr.setRequestHeader('Content-Type', params.file.type);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
        params.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        resolve();
        return;
      }
      let message = `Supabase Storage upload failed (${xhr.status})`;
      try {
        const body = JSON.parse(xhr.responseText);
        if (body?.message || body?.error) {
          message = body.message || body.error;
        }
      } catch {
        if (xhr.responseText) message = xhr.responseText;
      }
      reject(new Error(message));
    };

    xhr.onerror = () => reject(new Error('Network error during Supabase Storage upload.'));
    xhr.send(params.file);
  });
}

/**
 * Validates file type & size, resolves the exact existing ABSU-LodgeSafe bucket
 * (`lodge-images`, `room-images`, `lodge-videos`, `road-media`, or `property-documents`),
 * and uploads via authenticated Supabase Storage with real progress tracking.
 */
export async function uploadFileToSupabaseStorage(params: {
  file: File;
  kind: UploadTargetKind;
  ownerUid: string;
  propertyId: string;
  roomId?: string;
  isDemoMode?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<SupabaseUploadResult> {
  const check = validateStorageFile(
    { name: params.file.name, type: params.file.type, size: params.file.size },
    params.kind
  );
  if (!check.valid) {
    throw new Error(check.error || 'File failed upload validation.');
  }

  const bucket = resolveBucketForUploadKind(params.kind);
  const isPrivate = isPrivateStorageBucket(bucket);
  const storagePath = buildStorageObjectPath({
    ownerUid: params.ownerUid,
    propertyId: params.propertyId,
    kind: params.kind,
    fileName: params.file.name,
    roomId: params.roomId,
  });

  const client = getSupabaseClient();
  const cfg = getSupabasePublicConfig();

  if (!client || !cfg.configured || params.isDemoMode) {
    params.onProgress?.(100);
    return {
      bucket,
      storagePath,
      publicUrl: isPrivate ? undefined : URL.createObjectURL(params.file),
      isPrivate,
      mimeType: params.file.type || 'application/octet-stream',
      sizeBytes: params.file.size,
      fileName: params.file.name,
      liveUploaded: false,
    };
  }

  const {
    data: { session },
    error: sessionErr,
  } = await client.auth.getSession();

  if (sessionErr || !session?.access_token) {
    throw new Error(
      'Authenticated Supabase session required to upload files to ABSU-LodgeSafe Storage.'
    );
  }

  // Ensure owner path matches authenticated Supabase auth UID so RLS enforces ownership cleanly
  const authPath = buildStorageObjectPath({
    ownerUid: session.user.id,
    propertyId: params.propertyId,
    kind: params.kind,
    fileName: params.file.name,
    roomId: params.roomId,
  });

  params.onProgress?.(5);

  if (typeof XMLHttpRequest !== 'undefined') {
    await uploadViaXhr({
      supabaseUrl: cfg.url,
      anonKey: cfg.anonKey,
      accessToken: session.access_token,
      bucket,
      storagePath: authPath,
      file: params.file,
      onProgress: params.onProgress,
    });
  } else {
    const { error } = await client.storage.from(bucket).upload(authPath, params.file, {
      contentType: params.file.type || undefined,
      upsert: true,
    });
    if (error) {
      throw new Error(error.message);
    }
    params.onProgress?.(100);
  }

  return {
    bucket,
    storagePath: authPath,
    publicUrl: isPrivate ? undefined : getPublicStorageUrl(bucket, authPath),
    isPrivate,
    mimeType: params.file.type || 'application/octet-stream',
    sizeBytes: params.file.size,
    fileName: params.file.name,
    liveUploaded: true,
  };
}
