import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Droplets,
  Expand,
  Flag,
  Lock,
  Play,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { calculateDirectBookingBreakdown, formatNairaFromKobo } from '../domain/finance';
import { resolveActiveGateOrigin } from '../domain/maps';
import { MediaCategory, StorageBucketName } from '../domain/types';
import { LodgeDirectionsAndStreetView } from './GoogleMapsLodgeExperience';
import { SignedStorageImage, SignedStorageVideo } from './SignedStorageMedia';

const GALLERY_CATEGORIES: { id: 'all' | MediaCategory; label: string }[] = [
  { id: 'all', label: 'All Photos' },
  { id: 'exterior', label: 'Lodge Entrance' },
  { id: 'room', label: 'Rooms' },
  { id: 'road', label: 'Approach Road' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'bathroom', label: 'Bathroom' },
];

export function LodgeDetailsView() {
  const {
    properties,
    selectedPropertyId,
    setActivePage,
    agents,
    reviews,
    bookings,
    reservations,
    settings,
    currentUser,
    setAuthModalOpen,
    reserveRoomForStudent,
    submitPropertyReview,
    reportPropertyOrAgent,
    showToast,
  } = useMarketplace();

  const property =
    properties.find((p) => p.propertyId === selectedPropertyId) || properties[0];

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [galleryFilter, setGalleryFilter] = useState<'all' | MediaCategory>('all');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [reserving, setReserving] = useState(false);
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [enlargedGalleryUrl, setEnlargedGalleryUrl] = useState<{
    url: string;
    caption: string;
    storageBucket?: StorageBucketName;
    storagePath?: string;
  } | null>(null);
  const [reportTarget, setReportTarget] = useState<'property' | 'agent' | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const touchStartX = useRef<number | null>(null);

  const rooms = property?.rooms || [];

  useEffect(() => {
    if (!property) return;
    setActivePhotoIndex(0);
    setGalleryFilter('all');
    const firstAvailable = rooms.find((r) => r.status === 'Available') || rooms[0];
    setSelectedRoomId(firstAvailable?.roomId || '');
  }, [property?.propertyId]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.roomId === selectedRoomId) || rooms.find((r) => r.status === 'Available') || rooms[0],
    [rooms, selectedRoomId]
  );

  const propertyMedia = property?.media || [];
  const allPhotos = useMemo(() => {
    const baseImages = [...propertyMedia, ...(property?.roadMedia || [])].filter(
      (m) => m.type === 'image'
    );
    const selectedRmMedia = (selectedRoom?.media || []).filter((m) => m.type === 'image');
    const combined: typeof baseImages = [];
    const seen = new Set<string>();
    for (const img of [...baseImages, ...selectedRmMedia]) {
      if (!seen.has(img.id)) {
        seen.add(img.id);
        combined.push(img);
      }
    }
    if (!selectedRoom) return combined;
    // Prioritize photos assigned specifically to the currently selected room
    return [...combined].sort((a, b) => {
      const aMatch =
        a.roomId === selectedRoom.roomId || a.roomNumber === selectedRoom.roomNumber ? 0 : 1;
      const bMatch =
        b.roomId === selectedRoom.roomId || b.roomNumber === selectedRoom.roomNumber ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [propertyMedia, property?.roadMedia, selectedRoom]);

  const photos = useMemo(() => {
    if (galleryFilter === 'all') return allPhotos;
    return allPhotos.filter((m) => m.category === galleryFilter);
  }, [allPhotos, galleryFilter]);

  if (!property) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-lg font-semibold text-[#111827]">Lodge not found</p>
        <button
          type="button"
          onClick={() => setActivePage('home')}
          className="px-5 py-3 min-h-[48px] bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl text-sm font-semibold"
        >
          Back to Marketplace
        </button>
      </div>
    );
  }

  const effectiveRentKobo = selectedRoom?.yearlyRentKobo || property.yearlyRentKobo;
  const breakdown = calculateDirectBookingBreakdown(effectiveRentKobo, settings);
  const agent = agents.find((a) => a.agentId === property.agentId || a.ownerUid === property.agentUid);
  const propertyReviews = reviews.filter((r) => r.propertyId === property.propertyId);

  const hasConfirmedBookingForUser = Boolean(
    currentUser &&
      bookings.some(
        (b) =>
          b.propertyId === property.propertyId &&
          b.studentUid === currentUser.uid &&
          (b.status === 'Settled' || b.status === 'Confirmed')
      )
  );
  const hasAnyBookingForUser = Boolean(
    currentUser &&
      bookings.some(
        (b) =>
          b.propertyId === property.propertyId &&
          b.studentUid === currentUser.uid &&
          b.status !== 'Payment Failed' &&
          b.status !== 'Cancelled' &&
          b.status !== 'Pending Payment'
      )
  );

  const safePhotoIdx = Math.min(activePhotoIndex, Math.max(0, photos.length - 1));
  const currentMedia = photos[safePhotoIdx];
  const currentImage = currentMedia?.url || property.coverImageUrl;
  const videoMedia = propertyMedia.find((m) => m.type === 'video');
  const hasVideo = Boolean(property.videoTourUrl || videoMedia);

  const availableRoomsCount =
    rooms.length > 0 ? rooms.filter((r) => r.status === 'Available').length : property.availableRooms;

  const isApproved =
    property.lodgeStatus === 'Approved' || property.verificationStatus === 'SUG Verified';
  const isAvailable = availableRoomsCount > 0 && property.availabilityStatus === 'Available';

  const isSelectedRoomHeldByCurrentUser = Boolean(
    currentUser &&
      selectedRoom &&
      reservations.some(
        (r) =>
          r.roomId === selectedRoom.roomId &&
          r.studentUid === currentUser.uid &&
          r.status === 'active' &&
          new Date(r.expiresAt).getTime() > Date.now()
      )
  );

  const canBookSelectedRoom = Boolean(
    isApproved &&
      selectedRoom &&
      (selectedRoom.status === 'Available' || isSelectedRoomHeldByCurrentUser)
  );

  const handlePrevPhoto = () => {
    if (photos.length <= 1) return;
    setActivePhotoIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const handleNextPhoto = () => {
    if (photos.length <= 1) return;
    setActivePhotoIndex((prev) => (prev + 1) % photos.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const diff = touchStartX.current - endX;
    if (Math.abs(diff) > 40) {
      if (diff > 0) handleNextPhoto();
      else handlePrevPhoto();
    }
    touchStartX.current = null;
  };

  const handleBookClick = async () => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    if (!selectedRoom) {
      showToast('error', 'Please select an available room unit first.');
      return;
    }
    setReserving(true);
    const res = await reserveRoomForStudent(property, selectedRoom);
    setReserving(false);
    if (!res.ok) {
      showToast('error', res.error || 'Could not reserve room.');
    }
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewComment.trim()) return;
    const res = submitPropertyReview({
      propertyId: property.propertyId,
      bookingReference: '',
      rating: reviewRating,
      comment: reviewComment,
    });
    if (res.ok) setReviewComment('');
  };

  const handleReportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !reportReason.trim()) return;
    reportPropertyOrAgent({
      targetType: reportTarget,
      targetId: reportTarget === 'property' ? property.propertyId : property.agentId,
      targetName: reportTarget === 'property' ? property.title : property.agentName,
      reason: reportReason.trim(),
    });
    setReportTarget(null);
    setReportReason('');
  };

  return (
    <div className="bg-white min-h-screen text-[#111827]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <button
          type="button"
          onClick={() => setActivePage('home')}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-[#16A34A] min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to ABSU Lodges</span>
        </button>

        {/* Header Row */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-[#111827]">{property.locationArea}, Uturu</span>
              <span aria-hidden="true">·</span>
              <span>{property.accommodationType || property.category}</span>
              <span aria-hidden="true">·</span>
              <span>{availableRoomsCount} room{availableRoomsCount === 1 ? '' : 's'} available</span>
              <span aria-hidden="true">·</span>
              <span>Last confirmed: {property.lastConfirmedAt.slice(0, 10)}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-[#111827]">
              {property.title}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              {isApproved ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                  <ShieldCheck className="w-4 h-4" />
                  <span>SUG Approved Lodge</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                  <Lock className="w-4 h-4" />
                  <span>Status: {property.lodgeStatus}</span>
                </span>
              )}
              {property.landlordVerified && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#111827]">
                  <UserCheck className="w-4 h-4 text-[#16A34A]" />
                  <span>Verified Landlord Bank On File</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setReportTarget('property')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Report Lodge</span>
            </button>
            <button
              type="button"
              onClick={() => setReportTarget('agent')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Report Agent</span>
            </button>
          </div>
        </div>

        {/* Main 2-column content + contiguous booking module */}
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* Left Column */}
          <div className="lg:col-span-7 space-y-8">
            {/* Categorized Photo Gallery + Video Walkthrough */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {GALLERY_CATEGORIES.map((cat) => {
                  const catCount =
                    cat.id === 'all'
                      ? allPhotos.length
                      : allPhotos.filter((m) => m.category === cat.id).length;
                  if (cat.id !== 'all' && catCount === 0) return null;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setGalleryFilter(cat.id);
                        setActivePhotoIndex(0);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                        galleryFilter === cat.id
                          ? 'bg-[#16A34A] text-white border-[#16A34A]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#16A34A]'
                      }`}
                    >
                      {cat.label} ({catCount})
                    </button>
                  );
                })}
              </div>

              <div
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                className="relative aspect-[16/10] bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 select-none"
              >
                {(currentImage || currentMedia?.storagePath) ? (
                  <>
                    <SignedStorageImage
                      src={currentImage}
                      storageBucket={currentMedia?.storageBucket}
                      storagePath={currentMedia?.storagePath}
                      alt={property.title}
                      onClick={() =>
                        setEnlargedGalleryUrl({
                          url: currentImage || '',
                          caption: currentMedia?.caption || property.title,
                          storageBucket: currentMedia?.storageBucket,
                          storagePath: currentMedia?.storagePath,
                        })
                      }
                      className="w-full h-full object-cover cursor-zoom-in"
                      fallback={
                        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-emerald-900 p-6 text-center">
                          <Building2 className="w-10 h-10 mb-2 opacity-70" />
                          <span className="text-sm font-medium">{property.title}</span>
                        </div>
                      }
                    />
                    <button
                      type="button"
                      aria-label="Enlarge photo"
                      onClick={() =>
                        setEnlargedGalleryUrl({
                          url: currentImage || '',
                          caption: currentMedia?.caption || property.title,
                          storageBucket: currentMedia?.storageBucket,
                          storagePath: currentMedia?.storagePath,
                        })
                      }
                      className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-black/65 hover:bg-black/85 text-white text-xs font-medium rounded-lg transition-colors"
                    >
                      <Expand className="w-3.5 h-3.5" />
                      <span>Enlarge</span>
                    </button>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-emerald-900 p-6 text-center">
                    <Building2 className="w-10 h-10 mb-2 opacity-70" />
                    <span className="text-sm font-medium">{property.title}</span>
                  </div>
                )}

                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous photo"
                      onClick={handlePrevPhoto}
                      className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      onClick={handleNextPhoto}
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <span className="absolute bottom-4 left-4 px-2.5 py-1 bg-black/70 text-white text-xs font-mono rounded-lg">
                      {safePhotoIdx + 1} / {photos.length}
                      {photos[safePhotoIdx]?.category ? ` · ${photos[safePhotoIdx].category}` : ''}
                    </span>
                  </>
                )}

                {hasVideo && (
                  <button
                    type="button"
                    onClick={() => setShowVideoModal(true)}
                    className="absolute bottom-4 right-4 inline-flex items-center gap-2 px-4 py-2.5 bg-[#111827]/90 text-white text-xs font-semibold rounded-xl hover:bg-[#111827]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Watch Room Video</span>
                  </button>
                )}
              </div>

              {photos.length > 1 && (
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                  {photos.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActivePhotoIndex(idx)}
                      className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-colors ${
                        safePhotoIdx === idx ? 'border-[#16A34A]' : 'border-slate-200'
                      }`}
                    >
                      <SignedStorageImage
                        src={m.url}
                        storageBucket={m.storageBucket}
                        storagePath={m.storagePath}
                        alt={m.caption}
                        className="w-full h-full object-cover"
                      />
                      {m.roomNumber && (
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/75 text-white text-[9px] font-mono rounded">
                          {m.roomNumber}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Individual Room Unit Selector */}
            <section className="border border-slate-200 rounded-2xl p-5 space-y-4 bg-slate-50/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#111827] flex items-center gap-2">
                    <DoorOpen className="w-5 h-5 text-[#16A34A]" />
                    <span>Select Your Room Unit</span>
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pick a specific room below to calculate your Platform Charges and start a 30-minute reservation hold.
                  </p>
                </div>
                <span className="text-xs font-mono font-semibold text-[#15803D]">
                  {availableRoomsCount} of {rooms.length || property.availableRooms} Available
                </span>
              </div>

              {rooms.length === 0 ? (
                <p className="text-xs text-slate-600">Standard room allocation assigned on booking.</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  {rooms.map((rm) => {
                    const heldByMe = Boolean(
                      currentUser &&
                        reservations.some(
                          (r) =>
                            r.roomId === rm.roomId &&
                            r.studentUid === currentUser.uid &&
                            r.status === 'active' &&
                            new Date(r.expiresAt).getTime() > Date.now()
                        )
                    );
                    const selectable = rm.status === 'Available' || heldByMe;
                    const isSelected = selectedRoom?.roomId === rm.roomId;

                    return (
                      <button
                        key={rm.roomId}
                        type="button"
                        disabled={!selectable}
                        onClick={() => setSelectedRoomId(rm.roomId)}
                        className={`text-left p-4 rounded-xl border-2 transition-all space-y-2 ${
                          isSelected
                            ? 'border-[#16A34A] bg-white shadow-sm'
                            : selectable
                            ? 'border-slate-200 bg-white hover:border-[#16A34A]/50'
                            : 'border-slate-200 bg-slate-100 opacity-65 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-display font-bold text-[#111827]">
                            {rm.roomNumber}
                          </span>
                          <span
                            className={`text-[11px] font-bold ${
                              rm.status === 'Available'
                                ? 'text-[#15803D]'
                                : rm.status === 'Reserved'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {heldByMe ? 'Locked by You' : rm.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          {rm.floorLabel} · {rm.roomType}
                        </p>
                        <p className="text-sm font-mono font-bold text-[#111827] tabular-nums">
                          {formatNairaFromKobo(rm.yearlyRentKobo)}{' '}
                          <span className="text-[11px] font-normal text-slate-500">/ yr</span>
                        </p>
                        {rm.amenities.length > 0 && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {rm.amenities.join(' · ')}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* About + Utilities & Security */}
            <div className="space-y-4">
              <div className="space-y-2">
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  About This Lodge
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed">{property.description}</p>
              </div>

              {(property.electricityInfo || property.waterInfo || property.securityInfo) && (
                <div className="grid sm:grid-cols-3 gap-3 text-xs">
                  {property.electricityInfo && (
                    <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-1">
                      <p className="font-semibold text-[#111827] flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Power Supply</span>
                      </p>
                      <p className="text-slate-600">{property.electricityInfo}</p>
                    </div>
                  )}
                  {property.waterInfo && (
                    <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-1">
                      <p className="font-semibold text-[#111827] flex items-center gap-1.5">
                        <Droplets className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Water Supply</span>
                      </p>
                      <p className="text-slate-600">{property.waterInfo}</p>
                    </div>
                  )}
                  {property.securityInfo && (
                    <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-1">
                      <p className="font-semibold text-[#111827] flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Security</span>
                      </p>
                      <p className="text-slate-600">{property.securityInfo}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h2 className="text-lg font-display font-bold text-[#111827]">
                Verified Amenities
              </h2>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {property.amenities.map((item) => (
                  <div
                    key={item}
                    className="flex items-center gap-2 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5"
                  >
                    <Check className="w-4 h-4 text-[#16A34A] shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Google Maps Directions + Street View + Distinct Agent Road Media */}
            {(() => {
              const gateOrigin = resolveActiveGateOrigin(settings);
              return (
                <LodgeDirectionsAndStreetView
                  property={property}
                  originLat={gateOrigin.lat}
                  originLng={gateOrigin.lng}
                  originLabel={gateOrigin.label}
                  originPlaceId={gateOrigin.placeId}
                />
              );
            })()}

            {/* Privacy Protection for Landlord & Caretaker Details */}
            <div className="border border-slate-200 rounded-2xl p-5 space-y-3 bg-slate-50/70">
              <p className="text-sm font-display font-bold text-[#111827] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#16A34A]" />
                <span>Landlord Bank &amp; Contact Privacy Protection</span>
              </p>
              {hasAnyBookingForUser ? (
                <div className="bg-white border border-green-200 rounded-xl p-4 text-xs text-slate-700 space-y-1.5">
                  <p className="font-semibold text-[#15803D]">
                    Address &amp; Verified Property Contacts Unlocked for Your Booking:
                  </p>
                  <p>
                    <strong>Address:</strong> {property.preciseAddress}
                  </p>
                  <p>
                    <strong>Landlord:</strong> {property.landlordName} ({property.landlordPhone})
                  </p>
                  <p>
                    <strong>Caretaker:</strong> {property.caretakerName} ({property.caretakerPhone})
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-600 leading-relaxed">
                  Verified Landlord Bank Account details, phone numbers, and exact unit contacts stay hidden until your Platform Charges clear online—preventing off-platform fraud and guaranteeing room reservation locking.
                </p>
              )}
            </div>

            {/* Verified Student Reviews */}
            <div className="space-y-4 border-t border-slate-200 pt-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Verified Student Reviews ({propertyReviews.length})
                </h2>
                <span className="text-xs text-slate-500">
                  From verified ABSU student tenants
                </span>
              </div>

              {propertyReviews.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No verified reviews yet for this lodge.
                </p>
              ) : (
                <div className="space-y-3">
                  {propertyReviews.map((rev) => (
                    <div key={rev.reviewId} className="border border-slate-200 rounded-2xl p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#111827]">{rev.studentName}</span>
                        <span className="inline-flex items-center gap-1 text-[#15803D] font-mono">
                          <Star className="w-3.5 h-3.5 fill-[#16A34A] text-[#16A34A]" />
                          {rev.rating}.0
                        </span>
                      </div>
                      <p className="text-sm text-slate-700">{rev.comment}</p>
                      <p className="text-xs text-slate-400 font-mono">
                        Verified Booking: {rev.bookingReference}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {hasConfirmedBookingForUser && (
                <form onSubmit={handleReviewSubmit} className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50">
                  <p className="text-sm font-semibold text-[#111827]">
                    Leave a Verified Student Review
                  </p>
                  <div className="flex items-center gap-3">
                    <label htmlFor="review-rating" className="text-xs text-slate-600">
                      Rating:
                    </label>
                    <select
                      id="review-rating"
                      value={reviewRating}
                      onChange={(e) => setReviewRating(Number(e.target.value))}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {[5, 4, 3, 2, 1].map((r) => (
                        <option key={r} value={r}>
                          {r} Stars
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    required
                    rows={2}
                    placeholder="Share how the room, utilities, and move-in experience compared to photos..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 min-h-[48px] text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
                  >
                    Submit Verified Review
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Right Column: Contiguous Price Breakdown & Room Reservation Module */}
          <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
            <div className="border border-slate-200 rounded-2xl p-6 bg-white space-y-5 shadow-sm">
              <div>
                <p className="text-xs font-semibold text-[#16A34A] uppercase tracking-wide">
                  Direct Online Booking Breakdown
                </p>
                <h2 className="text-lg font-display font-bold text-[#111827] mt-1">
                  {selectedRoom
                    ? `${selectedRoom.roomNumber} · ${selectedRoom.roomType}`
                    : property.accommodationType || property.category}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pay Platform Charges now to unlock Verified Landlord Bank Details.
                </p>
              </div>

              <dl className="space-y-3 text-sm border-y border-slate-200 py-4">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Annual Rent (Direct to Verified Landlord)</dt>
                  <dd className="font-mono font-semibold text-[#111827] tabular-nums">
                    {formatNairaFromKobo(breakdown.yearlyRentKobo)}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">
                    Agent Fee ({settings.agentCommissionPct}%)
                  </dt>
                  <dd className="font-mono font-semibold text-[#111827] tabular-nums">
                    {formatNairaFromKobo(breakdown.agentCommissionKobo)}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">Inspection Fee (100% Platform)</dt>
                  <dd className="font-mono font-semibold text-[#111827] tabular-nums">
                    {formatNairaFromKobo(breakdown.infrastructureFeeKobo + breakdown.inspectionFeeKobo)}
                  </dd>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-base">
                  <dt className="font-display font-bold text-[#111827]">
                    Total Platform Charges (Pay Now)
                  </dt>
                  <dd className="font-mono font-bold text-[#16A34A] tabular-nums">
                    {formatNairaFromKobo(breakdown.totalPayableKobo)}
                  </dd>
                </div>
              </dl>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 flex items-start gap-2.5 leading-relaxed">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p className="font-medium">
                  Verified Landlord Bank Details unlock right after Platform Charges clear. Transfer Annual Rent directly to the landlord—never pay rent to an agent.
                </p>
              </div>

              {canBookSelectedRoom ? (
                <button
                  type="button"
                  disabled={reserving}
                  onClick={handleBookClick}
                  className="w-full py-3.5 px-5 min-h-[48px] bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-60"
                >
                  {reserving
                    ? `Locking ${selectedRoom?.roomNumber || 'Room'}...`
                    : `Reserve ${selectedRoom?.roomNumber || 'Room'} & Pay Platform Charges (${formatNairaFromKobo(breakdown.totalPayableKobo)})`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="w-full py-3.5 px-5 min-h-[48px] bg-slate-200 text-slate-500 text-sm font-bold rounded-xl cursor-not-allowed"
                >
                  {!isApproved
                    ? 'Awaiting SUG Approval'
                    : !isAvailable
                    ? 'All Rooms Occupied / Unavailable'
                    : `${selectedRoom?.roomNumber || 'Selected Room'} Is Currently ${selectedRoom?.status || 'Unavailable'}`}
                </button>
              )}

              <div className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                <CalendarCheck className="w-4 h-4 text-[#16A34A] shrink-0" />
                <span>
                  {settings.reservationWindowMinutes}-minute atomic room lock · Physical inspection optional · 48-hour payment protection.
                </span>
              </div>
            </div>

            {/* Verified Agent Card */}
            <div className="border border-slate-200 rounded-2xl p-5 bg-slate-50 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {agent?.profilePhotoUrl && (
                    <img
                      src={agent.profilePhotoUrl}
                      alt={agent.fullName}
                      className="w-10 h-10 rounded-full object-cover border border-slate-200"
                    />
                  )}
                  <div>
                    <p className="text-sm font-bold text-[#111827]">
                      {agent?.fullName || property.agentName}
                    </p>
                    <p className="text-xs text-slate-500">
                      ABSU Verified Agent · {agent?.operatingArea || property.locationArea}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#15803D]">
                  {agent?.status || 'Approved'}
                </span>
              </div>
              <div className="text-xs text-slate-600 space-y-1 pt-1 border-t border-slate-200">
                <p>
                  Completed Bookings:{' '}
                  <span className="font-mono font-semibold text-[#111827]">
                    {agent?.completedInspections ?? 0}
                  </span>{' '}
                  · Rating:{' '}
                  <span className="font-mono font-semibold text-[#111827]">
                    {agent?.rating || 'New'} ★
                  </span>
                </p>
                <p>Experience: {agent?.experienceYears ?? 1} years in Uturu</p>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Gallery Photo Lightbox Modal */}
      {enlargedGalleryUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={enlargedGalleryUrl.caption}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setEnlargedGalleryUrl(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-slate-950 rounded-2xl overflow-hidden border border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 text-white">
              <p className="text-xs sm:text-sm font-medium truncate pr-4">
                {enlargedGalleryUrl.caption}
              </p>
              <button
                type="button"
                aria-label="Close photo preview"
                onClick={() => setEnlargedGalleryUrl(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[80vh]">
              <SignedStorageImage
                src={enlargedGalleryUrl.url}
                storageBucket={enlargedGalleryUrl.storageBucket}
                storagePath={enlargedGalleryUrl.storagePath}
                alt={enlargedGalleryUrl.caption}
                className="max-h-[80vh] w-auto max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Video Tour Modal */}
      {showVideoModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden border border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#111827]">
                Room Video — {property.title}
              </h3>
              <button
                type="button"
                onClick={() => setShowVideoModal(false)}
                className="text-xs font-semibold text-slate-600 hover:text-[#111827] px-3 py-1.5 rounded-lg"
              >
                Close
              </button>
            </div>
            <div className="p-5 space-y-4">
              <SignedStorageVideo
                controls
                autoPlay
                playsInline
                src={property.videoTourUrl || videoMedia?.url}
                storageBucket={videoMedia?.storageBucket}
                storagePath={videoMedia?.storagePath}
                className="w-full aspect-video bg-black rounded-xl"
                fallback={
                  <div className="relative aspect-video bg-slate-900 rounded-xl overflow-hidden flex flex-col items-center justify-center text-white p-6 text-center">
                    <div className="relative z-10 space-y-2 max-w-md">
                      <Play className="w-10 h-10 mx-auto text-[#16A34A]" />
                      <p className="text-sm font-semibold">Room Video Unavailable</p>
                      <p className="text-xs text-slate-200">
                        Room videos uploaded by agents stream securely via signed URLs from ABSU LodgeSafe private storage.
                      </p>
                    </div>
                  </div>
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReportSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200"
          >
            <h3 className="text-lg font-display font-bold text-[#111827]">
              Report {reportTarget === 'property' ? 'Lodge' : 'Agent'} to SUG
            </h3>
            <p className="text-xs text-slate-600">
              Target: {reportTarget === 'property' ? property.title : property.agentName}
            </p>
            <div>
              <label htmlFor="report-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Describe the issue or suspicious conduct
              </label>
              <textarea
                id="report-reason"
                required
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="e.g., Agent demanded extra fee or rent payment..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 text-xs font-semibold text-white bg-rose-700 rounded-xl hover:bg-rose-800"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
