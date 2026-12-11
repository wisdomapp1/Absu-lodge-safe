import React, { useEffect, useState } from 'react';
import { parseBucketAndPathFromStorageUrl } from '../domain/storage';
import type { StorageBucketName } from '../domain/types';
import { createSignedMediaUrl, getCachedSignedMediaUrl } from '../lib/supabaseStorage';
import { isSupabaseConfigured } from '../lib/supabase';

interface SignedStorageImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string;
  storageBucket?: StorageBucketName;
  storagePath?: string;
  fallback?: React.ReactNode;
  onPermanentError?: () => void;
}

export function SignedStorageImage({
  src,
  storageBucket,
  storagePath,
  fallback = null,
  onPermanentError,
  onError,
  ...imgProps
}: SignedStorageImageProps) {
  const parsed = parseBucketAndPathFromStorageUrl(src);
  const bucket = storageBucket || parsed?.bucket;
  const path = storagePath || parsed?.storagePath;

  const isLocalBlobOrData = Boolean(src && (src.startsWith('blob:') || src.startsWith('data:')));
  const isBrokenPublicUrl = Boolean(src && src.includes('/object/public/'));

  const initialUrl = (() => {
    if (isLocalBlobOrData) return src;
    if (bucket && path) {
      const cached = getCachedSignedMediaUrl(bucket, path);
      if (cached) return cached;
    }
    if (src && !src.startsWith('storage://') && !isBrokenPublicUrl) return src;
    return undefined;
  })();

  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(initialUrl);
  const [refreshAttempted, setRefreshAttempted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setRefreshAttempted(false);

    if (isLocalBlobOrData) {
      setResolvedUrl(src);
      return;
    }

    if (bucket && path && isSupabaseConfigured()) {
      const cached = getCachedSignedMediaUrl(bucket, path);
      if (cached) {
        setResolvedUrl(cached);
        return;
      }
      void createSignedMediaUrl(bucket, path).then((res) => {
        if (!active) return;
        if (res.signedUrl) {
          setResolvedUrl(res.signedUrl);
        } else if (src && !src.startsWith('storage://') && !isBrokenPublicUrl) {
          setResolvedUrl(src);
        } else {
          setFailed(true);
        }
      });
      return () => {
        active = false;
      };
    }

    setResolvedUrl(src && !src.startsWith('storage://') ? src : undefined);
    return () => {
      active = false;
    };
  }, [src, bucket, path, isLocalBlobOrData, isBrokenPublicUrl]);

  if (failed || !resolvedUrl) {
    return <>{fallback}</>;
  }

  return (
    <img
      {...imgProps}
      src={resolvedUrl}
      referrerPolicy={imgProps.referrerPolicy || 'no-referrer'}
      onError={(e) => {
        if (!refreshAttempted && bucket && path && isSupabaseConfigured() && !isLocalBlobOrData) {
          setRefreshAttempted(true);
          void createSignedMediaUrl(bucket, path, { forceRefresh: true }).then((res) => {
            if (res.signedUrl) {
              setResolvedUrl(res.signedUrl);
            } else {
              setFailed(true);
              onPermanentError?.();
            }
          });
          return;
        }
        setFailed(true);
        onPermanentError?.();
        onError?.(e);
      }}
    />
  );
}

interface SignedStorageVideoProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src?: string;
  storageBucket?: StorageBucketName;
  storagePath?: string;
  fallback?: React.ReactNode;
}

export function SignedStorageVideo({
  src,
  storageBucket,
  storagePath,
  fallback = null,
  onError,
  ...videoProps
}: SignedStorageVideoProps) {
  const parsed = parseBucketAndPathFromStorageUrl(src);
  const bucket = storageBucket || parsed?.bucket;
  const path = storagePath || parsed?.storagePath;

  const isLocalBlobOrData = Boolean(src && (src.startsWith('blob:') || src.startsWith('data:')));
  const isBrokenPublicUrl = Boolean(src && src.includes('/object/public/'));

  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(() => {
    if (isLocalBlobOrData) return src;
    if (bucket && path) {
      const cached = getCachedSignedMediaUrl(bucket, path);
      if (cached) return cached;
    }
    return src && !src.startsWith('storage://') && !isBrokenPublicUrl ? src : undefined;
  });
  const [refreshAttempted, setRefreshAttempted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setRefreshAttempted(false);

    if (isLocalBlobOrData) {
      setResolvedUrl(src);
      return;
    }

    if (bucket && path && isSupabaseConfigured()) {
      const cached = getCachedSignedMediaUrl(bucket, path);
      if (cached) {
        setResolvedUrl(cached);
        return;
      }
      void createSignedMediaUrl(bucket, path).then((res) => {
        if (!active) return;
        if (res.signedUrl) {
          setResolvedUrl(res.signedUrl);
        } else if (src && !src.startsWith('storage://') && !isBrokenPublicUrl) {
          setResolvedUrl(src);
        } else {
          setFailed(true);
        }
      });
      return () => {
        active = false;
      };
    }

    setResolvedUrl(src && !src.startsWith('storage://') ? src : undefined);
    return () => {
      active = false;
    };
  }, [src, bucket, path, isLocalBlobOrData, isBrokenPublicUrl]);

  if (failed || !resolvedUrl) {
    return <>{fallback}</>;
  }

  return (
    <video
      {...videoProps}
      src={resolvedUrl}
      onError={(e) => {
        if (!refreshAttempted && bucket && path && isSupabaseConfigured() && !isLocalBlobOrData) {
          setRefreshAttempted(true);
          void createSignedMediaUrl(bucket, path, { forceRefresh: true }).then((res) => {
            if (res.signedUrl) {
              setResolvedUrl(res.signedUrl);
            } else {
              setFailed(true);
            }
          });
          return;
        }
        setFailed(true);
        onError?.(e);
      }}
    />
  );
}
