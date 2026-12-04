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

export type UploadTargetKind =
  | 'lodge_photo'
  | 'room_photo'
  | 'walkthrough_video'
  | 'road_photo'
  | 'road_video'
  | 'property_document';

export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'] as const;
export const VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export const DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export const BUCKET_LIMITS: Record<
  StorageBucketName,
  {
    isPrivate: boolean;
    maxSizeBytes: number;
    allowedExtensions: readonly string[];
    allowedMimeTypes: readonly string[];
    label: string;
  }
> = {
  'lodge-images': {
    isPrivate: false,
    maxSizeBytes: 5 * 1024 * 1024, // 5 MB
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp'],
    allowedMimeTypes: IMAGE_MIME_TYPES,
    label: 'Lodge Photograph',
  },
  'room-images': {
    isPrivate: false,
    maxSizeBytes: 5 * 1024 * 1024, // 5 MB
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp'],
    allowedMimeTypes: IMAGE_MIME_TYPES,
    label: 'Room Photograph',
  },
  'lodge-videos': {
    isPrivate: false,
    maxSizeBytes: 50 * 1024 * 1024, // 50 MB
    allowedExtensions: ['mp4', 'mov', 'webm'],
    allowedMimeTypes: VIDEO_MIME_TYPES,
    label: 'Lodge Walkthrough Video',
  },
  'road-media': {
    isPrivate: false,
    maxSizeBytes: 50 * 1024 * 1024, // 50 MB (supports both road images <=5MB and road videos <=50MB)
    allowedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'webm'],
    allowedMimeTypes: [...IMAGE_MIME_TYPES, ...VIDEO_MIME_TYPES],
    label: 'Approach Road Media',
  },
  'property-documents': {
    isPrivate: true,
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB
    allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp'],
    allowedMimeTypes: DOCUMENT_MIME_TYPES,
    label: 'Private Property Verification Document',
  },
};

export function resolveBucketForUploadKind(kind: UploadTargetKind): StorageBucketName {
  switch (kind) {
    case 'lodge_photo':
      return STORAGE_BUCKETS.LODGE_IMAGES;
    case 'room_photo':
      return STORAGE_BUCKETS.ROOM_IMAGES;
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
  if (type === 'video') return 'walkthrough_video';
  if (category === 'room' || category === 'bathroom' || category === 'kitchen') {
    return 'room_photo';
  }
  return 'lodge_photo';
}

export function isPrivateStorageBucket(bucket: StorageBucketName): boolean {
  return BUCKET_LIMITS[bucket].isPrivate;
}

export function validateStorageFile(
  file: { name: string; type: string; size: number },
  kind: UploadTargetKind
): {
  valid: boolean;
  bucket: StorageBucketName;
  mediaKind: 'image' | 'video' | 'document';
  isPrivate: boolean;
  error?: string;
} {
  const bucket = resolveBucketForUploadKind(kind);
  const rules = BUCKET_LIMITS[bucket];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const mime = (file.type || '').toLowerCase();

  if (kind === 'road_photo') {
    const validMime = IMAGE_MIME_TYPES.includes(mime as (typeof IMAGE_MIME_TYPES)[number]);
    const validExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
    if (!validMime && !validExt) {
      return {
        valid: false,
        bucket,
        mediaKind: 'image',
        isPrivate: false,
        error: `${file.name} must be a JPG, JPEG, PNG, or WebP road photo.`,
      };
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      return {
        valid: false,
        bucket,
        mediaKind: 'image',
        isPrivate: false,
        error: `${file.name} exceeds the 5 MB limit for road photos.`,
      };
    }
    return { valid: true, bucket, mediaKind: 'image', isPrivate: false };
  }

  if (kind === 'road_video') {
    const validMime = VIDEO_MIME_TYPES.includes(mime as (typeof VIDEO_MIME_TYPES)[number]);
    const validExt = ['mp4', 'mov', 'webm'].includes(ext);
    if (!validMime && !validExt) {
      return {
        valid: false,
        bucket,
        mediaKind: 'video',
        isPrivate: false,
        error: `${file.name} must be an MP4, MOV, or WebM road video.`,
      };
    }
    if (file.size <= 0 || file.size > rules.maxSizeBytes) {
      return {
        valid: false,
        bucket,
        mediaKind: 'video',
        isPrivate: false,
        error: `${file.name} exceeds the 50 MB limit for road videos.`,
      };
    }
    return { valid: true, bucket, mediaKind: 'video', isPrivate: false };
  }

  const matchesMime = rules.allowedMimeTypes.includes(mime);
  const matchesExt = rules.allowedExtensions.includes(ext);

  if (!matchesMime && !matchesExt) {
    return {
      valid: false,
      bucket,
      mediaKind: kind === 'property_document' ? 'document' : kind === 'walkthrough_video' ? 'video' : 'image',
      isPrivate: rules.isPrivate,
      error: `Unsupported file type for ${file.name} in ${bucket}. Allowed: ${rules.allowedExtensions.join(', ').toUpperCase()}.`,
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      bucket,
      mediaKind: kind === 'property_document' ? 'document' : kind === 'walkthrough_video' ? 'video' : 'image',
      isPrivate: rules.isPrivate,
      error: `${file.name} is empty.`,
    };
  }

  if (file.size > rules.maxSizeBytes) {
    const maxMb = Math.round(rules.maxSizeBytes / (1024 * 1024));
    return {
      valid: false,
      bucket,
      mediaKind: kind === 'property_document' ? 'document' : kind === 'walkthrough_video' ? 'video' : 'image',
      isPrivate: rules.isPrivate,
      error: `${file.name} exceeds the ${maxMb} MB limit for ${rules.label}.`,
    };
  }

  return {
    valid: true,
    bucket,
    mediaKind: kind === 'property_document' ? 'document' : kind === 'walkthrough_video' ? 'video' : 'image',
    isPrivate: rules.isPrivate,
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
  const stamp = params.uniqueSuffix || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const categoryFolder =
    params.kind === 'room_photo' && params.roomId
      ? `rooms/${sanitizeStorageSegment(params.roomId, 'unit')}`
      : params.kind;

  return `${safeOwner}/${safeProp}/${categoryFolder}/${stamp}_${safeFile}`;
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
