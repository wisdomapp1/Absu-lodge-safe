import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertValidAgentStoragePath,
  BUCKET_LIMITS,
  buildStorageObjectPath,
  classifyStorageUploadError,
  EXISTING_STORAGE_BUCKET_NAMES,
  formatStorageUploadDiagnostics,
  generatePropertyDraftUuid,
  isPrivateStorageBucket,
  isValidUuid,
  parseBucketAndPathFromStorageUrl,
  redactUploadSecrets,
  resolveBucketForUploadKind,
  resolveNormalizedMimeType,
  resolveUploadKindFromMedia,
  sanitizeStorageSegment,
  StorageUploadFailure,
  validateStorageFile,
  validateSupabaseAnonKeyForFrontend,
} from './storage.ts';

test('maps exactly to the 5 existing Supabase Storage buckets with zero duplicates', () => {
  assert.deepEqual(EXISTING_STORAGE_BUCKET_NAMES, [
    'lodge-images',
    'room-images',
    'lodge-videos',
    'road-media',
    'property-documents',
  ]);
  assert.equal(resolveBucketForUploadKind('lodge_photo'), 'lodge-images');
  assert.equal(resolveBucketForUploadKind('room_photo'), 'room-images');
  assert.equal(resolveBucketForUploadKind('room_video'), 'lodge-videos');
  assert.equal(resolveBucketForUploadKind('walkthrough_video'), 'lodge-videos');
  assert.equal(resolveBucketForUploadKind('road_photo'), 'road-media');
  assert.equal(resolveBucketForUploadKind('road_video'), 'road-media');
  assert.equal(resolveBucketForUploadKind('property_document'), 'property-documents');
});

test('marks media and document buckets private with NULL bucket limit and no arbitrary app-level cap', () => {
  for (const bucket of EXISTING_STORAGE_BUCKET_NAMES) {
    assert.equal(isPrivateStorageBucket(bucket), true);
    assert.equal(BUCKET_LIMITS[bucket].bucketSizeLimitBytes, null);
    assert.equal(BUCKET_LIMITS[bucket].maxSizeBytes, null);
  }
});

test('validates images and videos (including 3.7 MB MP4, WebM, MOV) without arbitrary 50 MB blocking', () => {
  assert.equal(
    validateStorageFile(
      { name: 'entrance.avif', type: 'image/avif', size: 8 * 1024 * 1024 },
      'lodge_photo'
    ).valid,
    true
  );

  assert.equal(
    validateStorageFile(
      { name: 'room_hd.png', type: 'image/png', size: 8 * 1024 * 1024 },
      'room_photo'
    ).valid,
    true
  );

  // Typical 3.7 MB room walkthrough MP4 passes cleanly
  const sampleMp4 = validateStorageFile(
    { name: 'room_walkthrough.mp4', type: 'video/mp4', size: Math.round(3.7 * 1024 * 1024) },
    'room_video'
  );
  assert.equal(sampleMp4.valid, true);
  assert.equal(sampleMp4.bucket, 'lodge-videos');
  assert.equal(sampleMp4.mediaKind, 'video');
  assert.equal(sampleMp4.normalizedMimeType, 'video/mp4');

  // WebM video passes
  const sampleWebm = validateStorageFile(
    { name: 'room_tour.webm', type: 'video/webm', size: 6 * 1024 * 1024 },
    'room_video'
  );
  assert.equal(sampleWebm.valid, true);
  assert.equal(sampleWebm.bucket, 'lodge-videos');
  assert.equal(sampleWebm.normalizedMimeType, 'video/webm');

  // QuickTime .mov accepted with video/quicktime normalization
  const movCheck = validateStorageFile(
    { name: 'room_tour.mov', type: 'application/octet-stream', size: 35 * 1024 * 1024 },
    'room_video'
  );
  assert.equal(movCheck.valid, true);
  assert.equal(movCheck.bucket, 'lodge-videos');
  assert.equal(movCheck.normalizedMimeType, 'video/quicktime');

  // Larger video is not blocked by an arbitrary 50 MB client limit
  const largerVideo = validateStorageFile(
    { name: 'large_tour.mp4', type: 'video/mp4', size: 55 * 1024 * 1024 },
    'room_video'
  );
  assert.equal(largerVideo.valid, true);

  // Executable rejected
  const badDoc = validateStorageFile(
    { name: 'script.exe', type: 'application/x-msdownload', size: 1000 },
    'property_document'
  );
  assert.equal(badDoc.valid, false);
});

test('enforces strict UUID path format and rejects synthetic prop_XXXXXX segments before upload', () => {
  assert.equal(sanitizeStorageSegment('../../etc/passwd'), 'etc_passwd');

  const agentUid = 'ac3e5612-60bc-4178-8c24-20afd139dba5';
  const propertyUuid = generatePropertyDraftUuid();
  assert.equal(isValidUuid(propertyUuid), true);

  const validPath = buildStorageObjectPath({
    ownerUid: agentUid,
    propertyId: propertyUuid,
    kind: 'lodge_photo',
    fileName: '../front gate (1).jpg',
    uniqueSuffix: 'fixed',
  });
  assert.equal(validPath, `${agentUid}/${propertyUuid}/lodge_photo/fixed_front_gate_1_.jpg`);
  assert.equal(
    assertValidAgentStoragePath({
      storagePath: validPath,
      expectedAgentUid: agentUid,
      expectedPropertyUuid: propertyUuid,
    }).valid,
    true
  );

  // Exact failure shape from live Supabase logs (`prop_387351` rejected)
  const legacyInvalidPath = `${agentUid}/prop_387351/lodge_photo/1796885765372_s8xwts_1001425862.jpg`;
  const rejected = assertValidAgentStoragePath({
    storagePath: legacyInvalidPath,
    expectedAgentUid: agentUid,
    expectedPropertyUuid: 'prop_387351',
  });
  assert.equal(rejected.valid, false);
  assert.match(rejected.error || '', /prop_387351/);
  assert.match(rejected.error || '', /UUID/i);

  assert.equal(resolveUploadKindFromMedia('image', 'exterior'), 'lodge_photo');
  assert.equal(resolveUploadKindFromMedia('image', 'room'), 'room_photo');
  assert.equal(resolveUploadKindFromMedia('video', 'room'), 'room_video');
  assert.equal(resolveUploadKindFromMedia('video', 'road'), 'road_video');
  assert.equal(resolveNormalizedMimeType('photo.jpg', 'image/jpg'), 'image/jpeg');
});

test('parses private storage:// and legacy Supabase object URLs cleanly', () => {
  const parsedSentinel = parseBucketAndPathFromStorageUrl(
    'storage://lodge-images/ac3e5612-60bc-4178-8c24-20afd139dba5/11111111-1111-4111-8111-111111111111/lodge_photo/front.jpg'
  );
  assert.deepEqual(parsedSentinel, {
    bucket: 'lodge-images',
    storagePath:
      'ac3e5612-60bc-4178-8c24-20afd139dba5/11111111-1111-4111-8111-111111111111/lodge_photo/front.jpg',
  });

  const parsedLegacyPublic = parseBucketAndPathFromStorageUrl(
    'https://jjidjcnyknoavmefrrpi.supabase.co/storage/v1/object/public/room-images/uid/prop/room_photo/room%201.webp'
  );
  assert.deepEqual(parsedLegacyPublic, {
    bucket: 'room-images',
    storagePath: 'uid/prop/room_photo/room 1.webp',
  });
});

test('classifies Supabase RLS 42501/403, 401 auth, 413 server size limit, 415 MIME, and network errors', () => {
  assert.equal(
    classifyStorageUploadError(new Error('new row violates row-level security policy (42501)')).code,
    'rls'
  );
  assert.equal(
    classifyStorageUploadError(new Error('HTTP 403 unauthorized')).code,
    'rls'
  );
  assert.equal(
    classifyStorageUploadError(new Error('JWT expired HTTP 401')).code,
    'auth'
  );
  const sizeErr = classifyStorageUploadError(new Error('Payload too large HTTP 413'), 'room.mp4');
  assert.equal(sizeErr.code, 'size_limit');
  assert.match(sizeErr.message, /Supabase Storage plan|standard upload limit/i);
  assert.equal(
    classifyStorageUploadError(new Error('Unsupported MIME type HTTP 415')).code,
    'mime_type'
  );
  assert.equal(
    classifyStorageUploadError(new Error('Failed to fetch network timeout')).code,
    'network'
  );
  assert.equal(
    classifyStorageUploadError(new Error('request.sb.apikey.apikey.error: bad_length')).code,
    'auth'
  );
});

function makeUnsignedJwt(payload: Record<string, unknown>): string {
  const b64 = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.fakesig1234567890`;
}

test('validates frontend publishable/anon key and rejects service_role, URLs, and placeholders', () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const anonJwt = makeUnsignedJwt({ role: 'anon', iss: 'supabase', exp: nowSec + 3600 });
  const publishableKey = 'sb_publishable_abcdefghijklmnopqrstuvwxyz123456';
  const serviceJwt = makeUnsignedJwt({ role: 'service_role', iss: 'supabase', exp: nowSec + 3600 });

  assert.equal(validateSupabaseAnonKeyForFrontend(`"${publishableKey}"`).cleanKey, publishableKey);
  assert.equal(validateSupabaseAnonKeyForFrontend(anonJwt).valid, true);
  assert.equal(validateSupabaseAnonKeyForFrontend(serviceJwt).valid, false);
  assert.equal(
    validateSupabaseAnonKeyForFrontend('https://jjidjcnyknoavmefrrpi.supabase.co').valid,
    false
  );
  assert.equal(validateSupabaseAnonKeyForFrontend(`${anonJwt}, ${anonJwt}`).valid, false);
  assert.equal(validateSupabaseAnonKeyForFrontend('your-anon-key').valid, false);
});

test('preserves actual JS exception name, HTTP/Supabase error, requestSent, aborted, and redacts secrets', () => {
  const secretErr = new StorageUploadFailure({
    stage: 'network_send',
    errorName: 'XMLHttpRequestError',
    errorMessage:
      'Failed with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig123 and sb_publishable_secret999',
    httpStatus: 0,
    requestSent: false,
    aborted: false,
    bytesUploaded: 0,
    bytesTotal: 3879731,
  });

  const classified = classifyStorageUploadError(secretErr, 'tour.mp4');
  assert.equal(classified.code, 'network');
  assert.match(classified.message, /XMLHttpRequestError/);
  assert.match(classified.message, /requestSent=no/);
  assert.match(classified.message, /aborted=no/);
  assert.equal(classified.message.includes('Network interruption during upload'), false);
  assert.equal(classified.message.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.equal(classified.message.includes('sb_publishable_secret999'), false);
  assert.match(classified.message, /Bearer \[REDACTED\]/);
  assert.match(classified.message, /\[REDACTED_KEY\]/);

  const httpDiag = formatStorageUploadDiagnostics(
    {
      stage: 'http_response',
      errorName: 'StorageHttpError',
      errorMessage: 'Bucket mime mismatch',
      supabaseError: 'InvalidMimeType [415]',
      httpStatus: 415,
      responseBody: '{"statusCode":"415","error":"InvalidMimeType"}',
      requestSent: true,
      aborted: false,
    },
    'clip.mov'
  );
  assert.match(httpDiag, /HTTP 415/);
  assert.match(httpDiag, /InvalidMimeType/);
  assert.match(httpDiag, /requestSent=yes/);
  assert.match(httpDiag, /aborted=no/);
  assert.equal(redactUploadSecrets('Bearer abc.def.ghi'), 'Bearer [REDACTED]');
});

