import {
  assertValidAgentStoragePath,
  buildStorageObjectPath,
  classifyStorageUploadError,
  isPrivateStorageBucket,
  isValidUuid,
  parseBucketAndPathFromStorageUrl,
  resolveBucketForUploadKind,
  resolveNormalizedMimeType,
  StorageUploadFailure,
  type UploadTargetKind,
  validateStorageFile,
} from '../domain/storage';
import type { StorageBucketName } from '../domain/types';
import { getSupabaseClient, getSupabasePublicConfig, isSupabaseConfigured } from './supabase';

export interface SupabaseUploadResult {
  bucket: StorageBucketName;
  storagePath: string;
  publicUrl?: string;
  signedUrl?: string;
  isPrivate: boolean;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  liveUploaded: boolean;
  transport: 'xhr' | 'sdk' | 'local_preview';
}

export interface StorageUploadControlHandle {
  cancel: () => Promise<void>;
}

const DEFAULT_MEDIA_SIGNED_URL_TTL_SECONDS = 3600; // 1 hour
const SIGNED_URL_REFRESH_BUFFER_MS = 90_000;

const signedUrlCache = new Map<string, { url: string; expiresAtMs: number }>();

function makeCacheKey(bucket: StorageBucketName, storagePath: string): string {
  return `${bucket}::${storagePath}`;
}

export function getCachedSignedMediaUrl(
  bucket: StorageBucketName,
  storagePath: string
): string | undefined {
  const cached = signedUrlCache.get(makeCacheKey(bucket, storagePath));
  if (!cached) return undefined;
  if (cached.expiresAtMs - Date.now() <= SIGNED_URL_REFRESH_BUFFER_MS) {
    signedUrlCache.delete(makeCacheKey(bucket, storagePath));
    return undefined;
  }
  return cached.url;
}

export function clearSignedMediaUrlCache(bucket?: StorageBucketName, storagePath?: string): void {
  if (bucket && storagePath) {
    signedUrlCache.delete(makeCacheKey(bucket, storagePath));
    return;
  }
  signedUrlCache.clear();
}

export function isLiveSupabaseStorageAvailable(): boolean {
  return isSupabaseConfigured();
}

export function getPublicStorageUrl(
  bucket: StorageBucketName,
  storagePath: string
): string | undefined {
  // All ABSU LodgeSafe media & document buckets are strictly PRIVATE.
  // Public /object/public/ URLs must never be generated for private buckets.
  if (isPrivateStorageBucket(bucket)) {
    return getCachedSignedMediaUrl(bucket, storagePath);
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

export async function createSignedMediaUrl(
  bucket: StorageBucketName,
  storagePath: string,
  options?: { expiresInSeconds?: number; forceRefresh?: boolean }
): Promise<{ signedUrl?: string; error?: string }> {
  const expiresInSeconds = options?.expiresInSeconds ?? DEFAULT_MEDIA_SIGNED_URL_TTL_SECONDS;
  if (!options?.forceRefresh) {
    const cached = getCachedSignedMediaUrl(bucket, storagePath);
    if (cached) return { signedUrl: cached };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase is not configured in this environment.' };
  }

  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return {
      error: error?.message || `Unable to generate signed URL for ${bucket}/${storagePath}.`,
    };
  }

  signedUrlCache.set(makeCacheKey(bucket, storagePath), {
    url: data.signedUrl,
    expiresAtMs: Date.now() + expiresInSeconds * 1000,
  });
  return { signedUrl: data.signedUrl };
}

export async function createSignedMediaUrlsBatch(
  items: { bucket: StorageBucketName; storagePath: string }[],
  expiresInSeconds = DEFAULT_MEDIA_SIGNED_URL_TTL_SECONDS
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const client = getSupabaseClient();
  if (!client || items.length === 0) return resolved;

  const grouped = new Map<StorageBucketName, Set<string>>();
  for (const item of items) {
    if (!item.bucket || !item.storagePath) continue;
    const cached = getCachedSignedMediaUrl(item.bucket, item.storagePath);
    if (cached) {
      resolved.set(makeCacheKey(item.bucket, item.storagePath), cached);
      continue;
    }
    if (!grouped.has(item.bucket)) grouped.set(item.bucket, new Set());
    grouped.get(item.bucket)!.add(item.storagePath);
  }

  await Promise.all(
    Array.from(grouped.entries()).map(async ([bucket, pathSet]) => {
      const paths = Array.from(pathSet);
      if (paths.length === 0) return;

      try {
        const { data, error } = await client.storage
          .from(bucket)
          .createSignedUrls(paths, expiresInSeconds);

        const missingPaths: string[] = [];
        if (!error && Array.isArray(data)) {
          for (const entry of data) {
            const p = entry?.path;
            const url = entry?.signedUrl;
            if (p && url && !entry.error) {
              signedUrlCache.set(makeCacheKey(bucket, p), {
                url,
                expiresAtMs: Date.now() + expiresInSeconds * 1000,
              });
              resolved.set(makeCacheKey(bucket, p), url);
            } else if (p) {
              missingPaths.push(p);
            }
          }
        } else {
          missingPaths.push(...paths);
        }

        // Fallback individually so a single blocked/missing path never breaks valid siblings
        if (missingPaths.length > 0 && missingPaths.length <= 24) {
          await Promise.all(
            missingPaths.map(async (p) => {
              const single = await createSignedMediaUrl(bucket, p, {
                expiresInSeconds,
                forceRefresh: true,
              });
              if (single.signedUrl) {
                resolved.set(makeCacheKey(bucket, p), single.signedUrl);
              }
            })
          );
        }
      } catch {
        // Non-fatal: UI handles fallback gracefully
      }
    })
  );

  return resolved;
}

export async function createPrivateDocumentSignedUrl(
  storagePath: string,
  expiresInSeconds = 120
): Promise<{ signedUrl?: string; error?: string }> {
  return createSignedMediaUrl('property-documents', storagePath, {
    expiresInSeconds,
    forceRefresh: true,
  });
}

export async function resolveRenderableMediaUrl(params: {
  url?: string;
  storageBucket?: StorageBucketName;
  storagePath?: string;
  forceRefresh?: boolean;
}): Promise<string | undefined> {
  if (params.url && (params.url.startsWith('blob:') || params.url.startsWith('data:'))) {
    return params.url;
  }

  let bucket = params.storageBucket;
  let storagePath = params.storagePath;
  if ((!bucket || !storagePath) && params.url) {
    const parsed = parseBucketAndPathFromStorageUrl(params.url);
    if (parsed) {
      bucket = parsed.bucket;
      storagePath = parsed.storagePath;
    }
  }

  if (bucket && storagePath && isSupabaseConfigured()) {
    const signed = await createSignedMediaUrl(bucket, storagePath, {
      forceRefresh: params.forceRefresh,
    });
    if (signed.signedUrl) return signed.signedUrl;
  }

  if (params.url && !params.url.startsWith('storage://') && !params.url.includes('/object/public/')) {
    return params.url;
  }
  return undefined;
}

export async function deleteStorageObject(
  bucket: StorageBucketName,
  storagePath: string
): Promise<{ ok: boolean; error?: string }> {
  clearSignedMediaUrlCache(bucket, storagePath);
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
  contentType: string;
  file: File;
  body?: Blob | ArrayBuffer;
  upsert?: boolean;
  maxPercentBeforeDbSave?: number;
  onProgress?: (percent: number, bytesUploaded: number, bytesTotal: number) => void;
  onControlReady?: (handle: StorageUploadControlHandle) => void;
}): Promise<void> {
  const encodedPath = params.storagePath
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const endpoint = `${params.supabaseUrl}/storage/v1/object/${params.bucket}/${encodedPath}`;
  const payload: Blob | ArrayBuffer = params.body ?? params.file;
  const totalBytes =
    payload instanceof ArrayBuffer ? payload.byteLength : params.file.size;
  const maxPct = params.maxPercentBeforeDbSave ?? 100;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let abortedByUser = false;
    let requestOpened = false;
    let loadStartFired = false;
    let lastBytesUploaded = 0;

    params.onControlReady?.({
      cancel: async () => {
        abortedByUser = true;
        xhr.abort();
      },
    });

    try {
      xhr.open('POST', endpoint);
      requestOpened = true;
      xhr.setRequestHeader('Authorization', `Bearer ${params.accessToken}`);
      xhr.setRequestHeader('apikey', params.anonKey);
      xhr.setRequestHeader('x-upsert', params.upsert === false ? 'false' : 'true');
      xhr.setRequestHeader('Content-Type', params.contentType);
    } catch (openErr: unknown) {
      const errName = openErr instanceof Error && openErr.name ? openErr.name : 'XHRSetupError';
      const errMsg = openErr instanceof Error ? openErr.message : String(openErr);
      reject(
        new StorageUploadFailure({
          stage: 'network_send',
          errorName: errName,
          errorMessage: errMsg,
          requestSent: false,
          aborted: false,
          bytesUploaded: 0,
          bytesTotal: totalBytes,
        })
      );
      return;
    }

    xhr.upload.onloadstart = () => {
      loadStartFired = true;
    };

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        lastBytesUploaded = evt.loaded;
        const pct = Math.min(maxPct, Math.max(1, Math.round((evt.loaded / evt.total) * maxPct)));
        params.onProgress?.(pct, evt.loaded, evt.total);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(maxPct, totalBytes, totalBytes);
        resolve();
        return;
      }
      let supabaseErrDetail = xhr.statusText || '';
      try {
        const body = JSON.parse(xhr.responseText);
        const detail = body?.message || body?.error || '';
        const statusCode = body?.statusCode ? ` [${body.statusCode}]` : '';
        if (detail) {
          supabaseErrDetail = `${detail}${statusCode}`;
        }
      } catch {
        // Non-JSON error body still preserved in responseBody
      }
      reject(
        new StorageUploadFailure({
          stage: 'http_response',
          errorName: 'StorageHttpError',
          errorMessage: supabaseErrDetail || `Supabase Storage returned HTTP ${xhr.status}`,
          supabaseError: supabaseErrDetail || undefined,
          httpStatus: xhr.status,
          responseBody: xhr.responseText || xhr.statusText || undefined,
          requestSent: true,
          aborted: false,
          bytesUploaded: lastBytesUploaded || totalBytes,
          bytesTotal: totalBytes,
        })
      );
    };

    xhr.onerror = () => {
      const targetOrigin = (() => {
        try {
          return new URL(endpoint).origin;
        } catch {
          return 'supabase';
        }
      })();
      reject(
        new StorageUploadFailure({
          stage: 'network_send',
          errorName: 'XMLHttpRequestError',
          errorMessage: `Browser XHR network failure uploading to ${targetOrigin} (readyState=${xhr.readyState}, status=${xhr.status})`,
          httpStatus: xhr.status || undefined,
          responseBody: xhr.responseText || undefined,
          requestSent: requestOpened && (loadStartFired || lastBytesUploaded > 0 || xhr.readyState > 1),
          aborted: false,
          bytesUploaded: lastBytesUploaded,
          bytesTotal: totalBytes,
        })
      );
    };

    xhr.ontimeout = () => {
      reject(
        new StorageUploadFailure({
          stage: 'network_send',
          errorName: 'TimeoutError',
          errorMessage: `Upload timed out (readyState=${xhr.readyState})`,
          requestSent: requestOpened && (loadStartFired || lastBytesUploaded > 0),
          aborted: false,
          bytesUploaded: lastBytesUploaded,
          bytesTotal: totalBytes,
        })
      );
    };

    xhr.onabort = () => {
      reject(
        new StorageUploadFailure({
          stage: 'network_send',
          errorName: 'AbortError',
          errorMessage: abortedByUser
            ? 'Upload cancelled by user or replaced by another selection.'
            : 'Upload aborted by browser before completion.',
          requestSent: requestOpened && (loadStartFired || lastBytesUploaded > 0),
          aborted: true,
          bytesUploaded: lastBytesUploaded,
          bytesTotal: totalBytes,
        })
      );
    };

    try {
      xhr.send(payload);
    } catch (sendErr: unknown) {
      const errName = sendErr instanceof Error && sendErr.name ? sendErr.name : 'XHRSendError';
      const errMsg = sendErr instanceof Error ? sendErr.message : String(sendErr);
      reject(
        new StorageUploadFailure({
          stage: 'network_send',
          errorName: errName,
          errorMessage: errMsg,
          requestSent: false,
          aborted: false,
          bytesUploaded: 0,
          bytesTotal: totalBytes,
        })
      );
    }
  });
}

/**
 * Validates file type, enforces strict UUID path segments
 * (`AGENT_USER_UUID/PROPERTY_UUID/CATEGORY/FILENAME`), ensures an active authenticated
 * Supabase session, uploads room videos via standard `supabase.storage.from(bucket).upload(...)`
 * (and images via authenticated XHR/SDK), and returns a fresh signed URL for private buckets.
 */
export async function uploadFileToSupabaseStorage(params: {
  file: File;
  kind: UploadTargetKind;
  ownerUid: string;
  propertyId: string;
  roomId?: string;
  upsert?: boolean;
  isDemoMode?: boolean;
  ensurePropertyDraftBeforeUpload?: (propertyUuid: string) => Promise<{ ok: boolean; error?: string }>;
  onProgress?: (percent: number, bytesUploaded?: number, bytesTotal?: number) => void;
  onControlReady?: (handle: StorageUploadControlHandle) => void;
}): Promise<SupabaseUploadResult> {
  const check = validateStorageFile(
    { name: params.file.name, type: params.file.type, size: params.file.size },
    params.kind
  );
  if (!check.valid) {
    throw new Error(check.error || 'File failed upload validation.');
  }

  const normalizedMime = resolveNormalizedMimeType(params.file.name, params.file.type);
  const bucket = resolveBucketForUploadKind(params.kind);
  const isPrivate = isPrivateStorageBucket(bucket);

  const client = getSupabaseClient();
  const cfg = getSupabasePublicConfig();

  if (!client || !cfg.configured || params.isDemoMode) {
    const storagePath = buildStorageObjectPath({
      ownerUid: params.ownerUid,
      propertyId: params.propertyId,
      kind: params.kind,
      fileName: params.file.name,
      roomId: params.roomId,
    });
    params.onProgress?.(100, params.file.size, params.file.size);
    return {
      bucket,
      storagePath,
      publicUrl: URL.createObjectURL(params.file),
      isPrivate,
      mimeType: normalizedMime,
      sizeBytes: params.file.size,
      fileName: params.file.name,
      liveUploaded: false,
      transport: 'local_preview',
    };
  }

  // 1. Verify active Supabase Auth session (and refresh if expiring within 60s)
  let {
    data: { session },
    error: sessionErr,
  } = await client.auth.getSession();

  if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
    const refreshed = await client.auth.refreshSession().catch(() => null);
    if (refreshed?.data?.session) {
      session = refreshed.data.session;
    }
  }

  if (sessionErr || !session?.access_token || !session.user?.id) {
    throw new StorageUploadFailure({
      stage: 'session',
      errorName: 'SessionMissingError',
      errorMessage:
        sessionErr?.message ||
        'Your login session has expired or is missing. Sign in again to upload media.',
      requestSent: false,
      aborted: false,
    });
  }

  if (!isValidUuid(params.propertyId)) {
    throw new StorageUploadFailure({
      stage: 'validation',
      errorName: 'InvalidPropertyUuidError',
      errorMessage: `Invalid property identifier ("${params.propertyId}"). A valid property UUID is required before uploading to Supabase Storage.`,
      requestSent: false,
      aborted: false,
    });
  }

  // 2. Ensure agent-owned Draft property exists in public.properties BEFORE uploading to Storage
  if (params.ensurePropertyDraftBeforeUpload) {
    const draftReady = await params.ensurePropertyDraftBeforeUpload(params.propertyId);
    if (!draftReady.ok) {
      throw new StorageUploadFailure({
        stage: 'draft_property',
        errorName: 'DraftPropertyError',
        errorMessage:
          draftReady.error ||
          'Could not register your draft lodge UUID in Supabase before uploading media.',
        requestSent: false,
        aborted: false,
      });
    }
  }

  // 3. Enforce strict AGENT_USER_UUID/PROPERTY_UUID/CATEGORY/FILENAME layout
  const authPath = buildStorageObjectPath({
    ownerUid: session.user.id,
    propertyId: params.propertyId,
    kind: params.kind,
    fileName: params.file.name,
    roomId: params.roomId,
  });

  const pathCheck = assertValidAgentStoragePath({
    storagePath: authPath,
    expectedAgentUid: session.user.id,
    expectedPropertyUuid: params.propertyId,
  });
  if (!pathCheck.valid) {
    throw new StorageUploadFailure({
      stage: 'validation',
      errorName: 'InvalidStoragePathError',
      errorMessage: pathCheck.error || 'Invalid Storage upload path.',
      requestSent: false,
      aborted: false,
    });
  }

  params.onProgress?.(5, 0, params.file.size);

  let transport: SupabaseUploadResult['transport'] = 'xhr';

  try {
    if (check.mediaKind === 'video') {
      // Snapshot video bytes in memory (for <= 80 MB clips) before sending so mobile browser
      // file descriptors (e.g. Android content:// URIs) cannot be revoked mid-upload.
      let videoPayload: Blob | ArrayBuffer = params.file;
      if (params.file.size <= 80 * 1024 * 1024 && typeof params.file.arrayBuffer === 'function') {
        try {
          const buf = await params.file.arrayBuffer();
          if (buf.byteLength <= 0) {
            throw new Error('Selected video file resolved to 0 readable bytes.');
          }
          videoPayload = new Blob([buf], { type: normalizedMime });
        } catch (readErr: unknown) {
          const errName =
            readErr instanceof Error && readErr.name ? readErr.name : 'FileReadError';
          const errMsg = readErr instanceof Error ? readErr.message : String(readErr);
          throw new StorageUploadFailure({
            stage: 'file_read',
            errorName: errName,
            errorMessage: `Browser could not read the selected video file before upload: ${errMsg}`,
            requestSent: false,
            aborted: false,
            bytesUploaded: 0,
            bytesTotal: params.file.size,
          });
        }
      }

      if (typeof XMLHttpRequest !== 'undefined') {
        // Use the exact same authenticated POST /storage/v1/object/{bucket}/{encodedPath}
        // XHR upload mechanism that works for lodge & room images, with raw binary body
        // and real byte-level progress events instead of fetch(FormData).
        transport = 'xhr';
        await uploadViaXhr({
          supabaseUrl: cfg.url,
          anonKey: cfg.anonKey,
          accessToken: session.access_token,
          bucket,
          storagePath: authPath,
          contentType: normalizedMime,
          file: params.file,
          body: videoPayload,
          upsert: Boolean(params.upsert),
          maxPercentBeforeDbSave: 95,
          onProgress: params.onProgress,
          onControlReady: params.onControlReady,
        });
      } else {
        transport = 'sdk';
        const sdkPayload =
          videoPayload instanceof Blob && typeof videoPayload.arrayBuffer === 'function'
            ? await videoPayload.arrayBuffer()
            : videoPayload;
        const { error } = await client.storage.from(bucket).upload(authPath, sdkPayload, {
          contentType: normalizedMime,
          cacheControl: '3600',
          upsert: Boolean(params.upsert),
        });
        if (error) {
          const errAny = error as unknown as {
            name?: string;
            message?: string;
            status?: number;
            statusCode?: string | number;
            originalError?: unknown;
          };
          const origMsg =
            errAny.originalError instanceof Error
              ? `${errAny.originalError.name}: ${errAny.originalError.message}`
              : '';
          throw new StorageUploadFailure({
            stage: typeof errAny.status === 'number' ? 'http_response' : 'network_send',
            errorName: errAny.name || 'StorageError',
            errorMessage: [errAny.message, origMsg].filter(Boolean).join(' — ') || 'Storage upload error',
            supabaseError: errAny.statusCode ? `statusCode=${errAny.statusCode}` : undefined,
            httpStatus: typeof errAny.status === 'number' ? errAny.status : undefined,
            requestSent: typeof errAny.status === 'number',
            aborted: false,
            bytesTotal: params.file.size,
          });
        }
        params.onProgress?.(95, params.file.size, params.file.size);
      }
    } else if (typeof XMLHttpRequest === 'undefined') {
      transport = 'sdk';
      const { error } = await client.storage.from(bucket).upload(authPath, params.file, {
        contentType: normalizedMime,
        cacheControl: '3600',
        upsert: true,
      });
      if (error) {
        throw error;
      }
      params.onProgress?.(100, params.file.size, params.file.size);
    } else {
      transport = 'xhr';
      await uploadViaXhr({
        supabaseUrl: cfg.url,
        anonKey: cfg.anonKey,
        accessToken: session.access_token,
        bucket,
        storagePath: authPath,
        contentType: normalizedMime,
        file: params.file,
        onProgress: params.onProgress,
        onControlReady: params.onControlReady,
      });
    }
  } catch (rawErr: unknown) {
    const classified = classifyStorageUploadError(rawErr, params.file.name);
    throw new Error(classified.message);
  }

  // 4. Generate a fresh signed URL for private bucket rendering (never public URL)
  const signedRes = await createSignedMediaUrl(bucket, authPath, {
    expiresInSeconds: DEFAULT_MEDIA_SIGNED_URL_TTL_SECONDS,
    forceRefresh: true,
  });

  return {
    bucket,
    storagePath: authPath,
    signedUrl: signedRes.signedUrl,
    publicUrl: signedRes.signedUrl || `storage://${bucket}/${authPath}`,
    isPrivate,
    mimeType: normalizedMime,
    sizeBytes: params.file.size,
    fileName: params.file.name,
    liveUploaded: true,
    transport,
  };
}
