import type { MediaCategory, StorageBucketName } from './types.ts';

export const STORAGE_BUCKETS = {
  LODGE_IMAGES: 'lodge-images',
  ROOM_IMAGES: 'room-images',
  LODGE_VIDEOS: 'lodge-videos',
  ROAD_MEDIA: 'road-media',
  PROPERTY_DOCUMENTS: 'property-documents',
} as const satisfies Record<string, StorageBucketName>;

export const EXISTING_STORAGE_BUCKET_NAMES: readonly StorageBucketName[] = [
  STORAGE_BUCKETS.LODGE_IMAGES,
  STORAGE_BUCKETS.ROOM_IMAGES,
  STORAGE_BUCKETS.LODGE_VIDEOS,
  STORAGE_BUCKETS.ROAD_MEDIA,
  STORAGE_BUCKETS.PROPERTY_DOCUMENTS,
];

// Production buckets `lodge-images`, `room-images`, and `lodge-videos` have
// bucket-level file_size_limit = NULL (plan-level global upload limits still apply on Supabase).

export type UploadTargetKind =
  | 'lodge_photo'
  | 'room_photo'
  | 'room_video'
  | 'walkthrough_video'
  | 'road_photo'
  | 'road_video'
  | 'property_document';

export const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

export const VIDEO_MIME_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;

export const DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;

export const BUCKET_LIMITS: Record<
  StorageBucketName,
  {
    isPrivate: boolean;
    bucketSizeLimitBytes: number | null;
    maxSizeBytes: number | null;
    allowedExtensions: readonly string[];
    allowedMimeTypes: readonly string[];
    label: string;
  }
> = {
  'lodge-images': {
    isPrivate: true,
    bucketSizeLimitBytes: null,
    maxSizeBytes: null,
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
    allowedMimeTypes: IMAGE_MIME_TYPES,
    label: 'Lodge Entrance Photo',
  },
  'room-images': {
    isPrivate: true,
    bucketSizeLimitBytes: null,
    maxSizeBytes: null,
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
    allowedMimeTypes: IMAGE_MIME_TYPES,
    label: 'Room Photo',
  },
  'lodge-videos': {
    isPrivate: true,
    bucketSizeLimitBytes: null,
    maxSizeBytes: null,
    allowedExtensions: ['mp4', 'webm', 'mov'],
    allowedMimeTypes: VIDEO_MIME_TYPES,
    label: 'Room Interior Video',
  },
  'road-media': {
    isPrivate: true,
    bucketSizeLimitBytes: null,
    maxSizeBytes: null,
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'mp4', 'webm', 'mov'],
    allowedMimeTypes: [...IMAGE_MIME_TYPES, ...VIDEO_MIME_TYPES],
    label: 'Approach Road Media',
  },
  'property-documents': {
    isPrivate: true,
    bucketSizeLimitBytes: null,
    maxSizeBytes: null,
    allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'avif'],
    allowedMimeTypes: DOCUMENT_MIME_TYPES,
    label: 'Private Property Document',
  },
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): boolean {
  if (!value) return false;
  return UUID_REGEX.test(value.trim());
}

export function generatePropertyDraftUuid(): string {
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function resolveBucketForUploadKind(kind: UploadTargetKind): StorageBucketName {
  switch (kind) {
    case 'lodge_photo':
      return STORAGE_BUCKETS.LODGE_IMAGES;
    case 'room_photo':
      return STORAGE_BUCKETS.ROOM_IMAGES;
    case 'room_video':
    case 'walkthrough_video':
      return STORAGE_BUCKETS.LODGE_VIDEOS;
    case 'road_photo':
    case 'road_video':
      return STORAGE_BUCKETS.ROAD_MEDIA;
    case 'property_document':
      return STORAGE_BUCKETS.PROPERTY_DOCUMENTS;
  }
}

export function resolveUploadKindFromMedia(
  type: 'image' | 'video',
  category: MediaCategory | 'document'
): UploadTargetKind {
  if (category === 'document') return 'property_document';
  if (category === 'road') return type === 'video' ? 'road_video' : 'road_photo';
  if (type === 'video') return 'room_video';
  if (category === 'exterior') return 'lodge_photo';
  return 'room_photo';
}

export function isPrivateStorageBucket(bucket: StorageBucketName): boolean {
  return BUCKET_LIMITS[bucket].isPrivate;
}

export function resolveNormalizedMimeType(fileName: string, rawMime?: string): string {
  const mime = (rawMime || '').trim().toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (mime === 'video/x-quicktime') return 'video/quicktime';
  if (mime && mime !== 'application/octet-stream') return mime;

  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'avif':
      return 'image/avif';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'pdf':
      return 'application/pdf';
    default:
      return mime || 'application/octet-stream';
  }
}

export function validateStorageFile(
  file: { name: string; type: string; size: number },
  kind: UploadTargetKind
): {
  valid: boolean;
  bucket: StorageBucketName;
  mediaKind: 'image' | 'video' | 'document';
  isPrivate: boolean;
  normalizedMimeType: string;
  error?: string;
} {
  const bucket = resolveBucketForUploadKind(kind);
  const rules = BUCKET_LIMITS[bucket];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const mime = resolveNormalizedMimeType(file.name, file.type);

  const mediaKind: 'image' | 'video' | 'document' =
    kind === 'property_document'
      ? 'document'
      : kind === 'room_video' || kind === 'walkthrough_video' || kind === 'road_video'
      ? 'video'
      : 'image';

  if (kind === 'road_photo') {
    const validMime = IMAGE_MIME_TYPES.includes(mime as (typeof IMAGE_MIME_TYPES)[number]);
    const validExt = ['jpg', 'jpeg', 'png', 'webp', 'avif'].includes(ext);
    if (!validMime && !validExt) {
      return {
        valid: false,
        bucket,
        mediaKind: 'image',
        isPrivate: rules.isPrivate,
        normalizedMimeType: mime,
        error: `${file.name} must be a JPEG, PNG, WebP, or AVIF image.`,
      };
    }
  } else if (kind === 'road_video') {
    const validMime = VIDEO_MIME_TYPES.includes(mime as (typeof VIDEO_MIME_TYPES)[number]);
    const validExt = ['mp4', 'mov', 'webm'].includes(ext);
    if (!validMime && !validExt) {
      return {
        valid: false,
        bucket,
        mediaKind: 'video',
        isPrivate: rules.isPrivate,
        normalizedMimeType: mime,
        error: `${file.name} must be an MP4, WebM, or QuickTime (MOV) video.`,
      };
    }
  } else {
    const matchesMime = rules.allowedMimeTypes.includes(mime);
    const matchesExt = rules.allowedExtensions.includes(ext);
    if (!matchesMime && !matchesExt) {
      return {
        valid: false,
        bucket,
        mediaKind,
        isPrivate: rules.isPrivate,
        normalizedMimeType: mime,
        error: `Unsupported file type for ${file.name} in ${bucket}. Allowed: ${rules.allowedExtensions.join(', ').toUpperCase()}.`,
      };
    }
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      bucket,
      mediaKind,
      isPrivate: rules.isPrivate,
      normalizedMimeType: mime,
      error: `${file.name} is empty (0 bytes).`,
    };
  }

  return {
    valid: true,
    bucket,
    mediaKind,
    isPrivate: rules.isPrivate,
    normalizedMimeType: mime,
  };
}

export function sanitizeStorageSegment(raw: string, fallback = 'item'): string {
  const cleaned = raw
    .trim()
    .replace(/\.\.+/g, '_')
    .replace(/[/\\]+/g, '_')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export function normalizeUploadCategorySegment(kind: UploadTargetKind): string {
  if (kind === 'walkthrough_video') return 'room_video';
  return kind;
}

export function buildStorageObjectPath(params: {
  ownerUid: string;
  propertyId: string;
  kind: UploadTargetKind;
  fileName: string;
  roomId?: string;
  uniqueSuffix?: string;
}): string {
  const safeOwner = sanitizeStorageSegment(params.ownerUid, 'agent');
  const safeProp = sanitizeStorageSegment(params.propertyId, 'draft');
  const safeFile = sanitizeStorageSegment(params.fileName, 'upload.bin');
  const roomTag = params.roomId ? `${sanitizeStorageSegment(params.roomId, 'unit')}_` : '';
  const stamp = params.uniqueSuffix || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const categoryFolder = normalizeUploadCategorySegment(params.kind);

  return `${safeOwner}/${safeProp}/${categoryFolder}/${stamp}_${roomTag}${safeFile}`;
}

export function assertValidAgentStoragePath(params: {
  storagePath: string;
  expectedAgentUid: string;
  expectedPropertyUuid: string;
}): { valid: boolean; error?: string } {
  const segments = params.storagePath.split('/').filter(Boolean);
  if (segments.length !== 4) {
    return {
      valid: false,
      error: `Storage path must match AGENT_USER_UUID/PROPERTY_UUID/CATEGORY/FILENAME (got ${segments.length} segments).`,
    };
  }
  const [ownerSeg, propSeg] = segments;
  if (!isValidUuid(ownerSeg) || ownerSeg.toLowerCase() !== params.expectedAgentUid.trim().toLowerCase()) {
    return {
      valid: false,
      error: 'Storage upload path owner segment does not match the signed-in agent UUID.',
    };
  }
  if (!isValidUuid(propSeg) || propSeg.toLowerCase() !== params.expectedPropertyUuid.trim().toLowerCase()) {
    return {
      valid: false,
      error: `Storage upload rejected before network call: property segment "${propSeg}" must be a valid property UUID matching an agent-owned property record.`,
    };
  }
  return { valid: true };
}

export function parseBucketAndPathFromStorageUrl(url?: string | null): {
  bucket: StorageBucketName;
  storagePath: string;
} | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('storage://')) {
    const rest = trimmed.slice('storage://'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null;
    const bucket = rest.slice(0, slashIdx) as StorageBucketName;
    const storagePath = rest.slice(slashIdx + 1);
    if (!EXISTING_STORAGE_BUCKET_NAMES.includes(bucket) || !storagePath) return null;
    return { bucket, storagePath };
  }

  const match = trimmed.match(
    /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i
  );
  if (!match) return null;
  const bucket = decodeURIComponent(match[1]) as StorageBucketName;
  if (!EXISTING_STORAGE_BUCKET_NAMES.includes(bucket)) return null;
  const storagePath = match[2]
    .split('/')
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join('/');
  return { bucket, storagePath };
}

export interface StorageUploadDiagnostics {
  stage:
    | 'validation'
    | 'session'
    | 'draft_property'
    | 'file_read'
    | 'network_send'
    | 'http_response'
    | 'signed_url'
    | 'db_metadata';
  errorName: string;
  errorMessage: string;
  supabaseError?: string;
  httpStatus?: number;
  responseBody?: string;
  requestSent: boolean;
  aborted: boolean;
  bytesUploaded?: number;
  bytesTotal?: number;
}

export class StorageUploadFailure extends Error {
  readonly diagnostics: StorageUploadDiagnostics;

  constructor(diagnostics: StorageUploadDiagnostics) {
    super(formatStorageUploadDiagnostics(diagnostics));
    this.name = diagnostics.errorName || 'StorageUploadFailure';
    this.diagnostics = diagnostics;
  }
}

export function redactUploadSecrets(rawText: string): string {
  return String(rawText || '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/g, '[REDACTED_JWT]')
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]');
}

export function formatStorageUploadDiagnostics(
  diag: StorageUploadDiagnostics,
  fileName?: string
): string {
  const prefix = fileName ? `${fileName}: ` : '';
  const parts: string[] = [`[${diag.stage}] ${diag.errorName}: ${redactUploadSecrets(diag.errorMessage)}`];
  if (typeof diag.httpStatus === 'number' && diag.httpStatus > 0) {
    parts.push(`HTTP ${diag.httpStatus}`);
  }
  if (diag.supabaseError) {
    parts.push(`Supabase: ${redactUploadSecrets(diag.supabaseError)}`);
  }
  if (diag.responseBody) {
    const cleanBody = redactUploadSecrets(diag.responseBody).replace(/\s+/g, ' ').trim();
    if (cleanBody) {
      parts.push(`Body: ${cleanBody.slice(0, 220)}`);
    }
  }
  if (typeof diag.bytesUploaded === 'number' && typeof diag.bytesTotal === 'number' && diag.bytesTotal > 0) {
    parts.push(`Sent: ${diag.bytesUploaded}/${diag.bytesTotal} bytes`);
  }
  parts.push(`requestSent=${diag.requestSent ? 'yes' : 'no'}`);
  parts.push(`aborted=${diag.aborted ? 'yes' : 'no'}`);
  return `${prefix}${parts.join(' · ')}`;
}

export function classifyStorageUploadError(
  rawError: unknown,
  fileName?: string
): {
  code: 'rls' | 'auth' | 'size_limit' | 'mime_type' | 'missing_bucket' | 'quota' | 'network' | 'unknown';
  message: string;
  retryable: boolean;
  diagnostics?: StorageUploadDiagnostics;
} {
  const diag =
    rawError instanceof StorageUploadFailure
      ? rawError.diagnostics
      : typeof rawError === 'object' &&
          rawError !== null &&
          'diagnostics' in rawError &&
          typeof (rawError as { diagnostics?: unknown }).diagnostics === 'object'
        ? ((rawError as { diagnostics: StorageUploadDiagnostics }).diagnostics)
        : undefined;

  const rawName =
    diag?.errorName || (rawError instanceof Error && rawError.name ? rawError.name : 'Error');
  const raw = diag
    ? formatStorageUploadDiagnostics(diag, fileName)
    : redactUploadSecrets(
        rawError instanceof Error ? rawError.message : String(rawError || 'Upload failed.')
      );
  const combinedForCode = `${diag?.errorMessage || ''} ${diag?.supabaseError || ''} ${diag?.responseBody || ''} ${raw}`.toLowerCase();
  const label = fileName ? `${fileName}: ` : '';
  const diagSuffix = diag ? ` (${formatStorageUploadDiagnostics(diag)})` : '';

  if (
    diag?.httpStatus === 403 ||
    combinedForCode.includes('42501') ||
    combinedForCode.includes('row-level security') ||
    combinedForCode.includes('violates row-level security') ||
    (combinedForCode.includes('unauthorized') && combinedForCode.includes('policy')) ||
    /\b403\b/.test(combinedForCode)
  ) {
    return {
      code: 'rls',
      message: `${label}Upload blocked by Storage permission policy (42501/403). Confirm your agent account owns this draft property UUID and try again.${diagSuffix}`,
      retryable: true,
      diagnostics: diag,
    };
  }

  if (
    diag?.httpStatus === 401 ||
    /\b401\b/.test(combinedForCode) ||
    combinedForCode.includes('jwt') ||
    combinedForCode.includes('bad_length') ||
    (combinedForCode.includes('apikey') && combinedForCode.includes('error')) ||
    (combinedForCode.includes('token') && combinedForCode.includes('expired')) ||
    combinedForCode.includes('session required')
  ) {
    return {
      code: 'auth',
      message: `${label}Your Supabase login session has expired or is missing. Sign in again and retry.${diagSuffix}`,
      retryable: false,
      diagnostics: diag,
    };
  }

  if (
    diag?.httpStatus === 413 ||
    /\b413\b/.test(combinedForCode) ||
    combinedForCode.includes('payload too large') ||
    combinedForCode.includes('exceeded the maximum allowed size') ||
    combinedForCode.includes('entity too large')
  ) {
    return {
      code: 'size_limit',
      message: `${label}File exceeds the maximum single-file size allowed by the current Supabase Storage plan or standard upload limit.${diagSuffix}`,
      retryable: false,
      diagnostics: diag,
    };
  }

  if (
    diag?.httpStatus === 415 ||
    /\b415\b/.test(combinedForCode) ||
    combinedForCode.includes('mime') ||
    combinedForCode.includes('unsupported file type') ||
    combinedForCode.includes('invalid content type')
  ) {
    return {
      code: 'mime_type',
      message: `${label}Unsupported media format. Images support JPEG, PNG, WebP, or AVIF; videos support MP4, WebM, or QuickTime (MOV).${diagSuffix}`,
      retryable: false,
      diagnostics: diag,
    };
  }

  if (
    combinedForCode.includes('bucket not found') ||
    (combinedForCode.includes('bucket') && combinedForCode.includes('not found'))
  ) {
    return {
      code: 'missing_bucket',
      message: `${label}Target Supabase Storage bucket could not be reached. Verify project jjidjcnyknoavmefrrpi bucket configuration.${diagSuffix}`,
      retryable: false,
      diagnostics: diag,
    };
  }

  if (
    combinedForCode.includes('quota') ||
    combinedForCode.includes('storage limit') ||
    combinedForCode.includes('insufficient storage')
  ) {
    return {
      code: 'quota',
      message: `${label}Supabase project storage quota exceeded on the current plan.${diagSuffix}`,
      retryable: false,
      diagnostics: diag,
    };
  }

  if (
    diag?.stage === 'network_send' ||
    diag?.aborted ||
    combinedForCode.includes('network') ||
    combinedForCode.includes('failed to fetch') ||
    combinedForCode.includes('timeout') ||
    combinedForCode.includes('aborted') ||
    combinedForCode.includes('connection')
  ) {
    return {
      code: 'network',
      message: diag
        ? formatStorageUploadDiagnostics(diag, fileName)
        : `${label}${rawName}: ${raw} · requestSent=unknown · aborted=${combinedForCode.includes('abort') ? 'yes' : 'no'}`,
      retryable: true,
      diagnostics: diag,
    };
  }

  return {
    code: 'unknown',
    message: diag ? formatStorageUploadDiagnostics(diag, fileName) : `${label}${rawName}: ${raw}`,
    retryable: true,
    diagnostics: diag,
  };
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function decodeJwtPayloadUnsafe(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const jsonStr =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function validateSupabaseAnonKeyForFrontend(rawKey?: string | null): {
  valid: boolean;
  cleanKey?: string;
  error?: string;
} {
  const cleaned = String(rawKey || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!cleaned) {
    return { valid: false, error: 'Missing VITE_SUPABASE_ANON_KEY configuration.' };
  }
  if (
    cleaned.includes('YOUR_') ||
    cleaned.includes('MY_') ||
    cleaned.includes('PLACEHOLDER') ||
    cleaned.startsWith('http://') ||
    cleaned.startsWith('https://') ||
    /[\s,]/.test(cleaned) ||
    cleaned.length < 30
  ) {
    return { valid: false, error: 'Malformed Supabase publishable/anon key configuration.' };
  }
  if (cleaned.startsWith('sb_publishable_')) {
    return { valid: true, cleanKey: cleaned };
  }
  if (cleaned.startsWith('eyJ') && cleaned.split('.').length === 3) {
    const payload = decodeJwtPayloadUnsafe(cleaned);
    if (payload?.role === 'service_role') {
      return {
        valid: false,
        error: 'Service-role keys must never be used in frontend uploads.',
      };
    }
    return { valid: true, cleanKey: cleaned };
  }
  return { valid: false, error: 'Unsupported Supabase publishable/anon key format.' };
}
