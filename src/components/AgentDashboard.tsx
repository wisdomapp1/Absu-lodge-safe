import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  DoorOpen,
  ExternalLink,
  FileText,
  Film,
  ImagePlus,
  Landmark,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  PhoneCall,
  PlusCircle,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { calculateDirectBookingBreakdown, formatNairaFromKobo } from '../domain/finance';
import { AGENT_SECTION_LABELS } from '../domain/navigation';
import {
  BUCKET_LIMITS,
  STORAGE_BUCKETS,
  UploadTargetKind,
  formatStorageBytes,
  resolveUploadKindFromMedia,
  validateStorageFile,
} from '../domain/storage';
import {
  LandlordRecord,
  LocationArea,
  LodgeStatus,
  MediaCategory,
  PropertyCategory,
  PropertyDocumentType,
  PropertyListing,
  RoomStatus,
  StorageBucketName,
} from '../domain/types';
import {
  buildAgentWhatsAppLink,
  detectSuspiciousListingDescription,
  validateLodgeMediaRequirements,
} from '../domain/validation';
import {
  inferUturuLocationArea,
  isValidCoordinate,
  resolveActiveGateOrigin,
  validateAgentLodgeLocation,
} from '../domain/maps';
import {
  deleteStorageObject,
  isLiveSupabaseStorageAvailable,
  uploadFileToSupabaseStorage,
} from '../lib/supabaseStorage';
import { AgentLocationMapPicker } from './GoogleMapsLodgeExperience';
import { MySupportRequestsPanel } from './MySupportRequestsPanel';

interface UploadedMediaDraft {
  id: string;
  type: 'image' | 'video';
  category: MediaCategory;
  name: string;
  previewUrl?: string;
  storageBucket: StorageBucketName;
  storagePath?: string;
  mimeType?: string;
  roomId?: string;
  roomNumber?: string;
  sizeBytes: number;
  progress: number;
  status: 'uploading' | 'ready' | 'failed';
  error?: string;
  rawFile?: File;
  newlyUploaded?: boolean;
}

interface UploadedDocDraft {
  id: string;
  documentType: PropertyDocumentType;
  storageBucket: 'property-documents';
  storagePath: string;
  fileName: string;
  mimeType?: string;
  fileSizeBytes: number;
  isPrivate: true;
  progress: number;
  status: 'uploading' | 'ready' | 'failed';
  error?: string;
  rawFile?: File;
  localObjectUrl?: string;
  newlyUploaded?: boolean;
}

const ROOM_TYPE_OPTIONS: PropertyCategory[] = [
  'Self Contain',
  'Single Room',
  '2 Bedroom',
  '3 Bedroom',
  'Face Me I Face You',
];

const MEDIA_CATEGORIES: { id: MediaCategory; label: string }[] = [
  { id: 'room', label: 'Room Interior' },
  { id: 'exterior', label: 'Building Exterior' },
  { id: 'bathroom', label: 'Bathroom' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'road', label: 'Approach Road' },
];

export function AgentDashboard() {
  const {
    currentUser,
    agents,
    landlords,
    bankChangeRequests,
    properties,
    bookings,
    settlements,
    notifications,
    settings,
    agentSection: tab,
    agentSectionResetTick,
    setActivePage,
    submitNewLodge,
    updateLodge,
    getPrivateDocumentSignedUrl,
    addOrUpdateRoomUnit,
    createLandlordRecord,
    submitLandlordBankChangeRequest,
    toggleLodgeAvailability,
    logoutUser,
    showToast,
  } = useMarketplace();

  const [showAddForm, setShowAddForm] = useState(false);
  const [editingPropertyId, setEditingPropertyId] = useState<string | null>(null);
  const [draftPropertyId, setDraftPropertyId] = useState(
    () => `prop_${Date.now().toString().slice(-6)}`
  );
  const [submittingLodge, setSubmittingLodge] = useState(false);

  useEffect(() => {
    setShowAddForm(false);
    setEditingPropertyId(null);
  }, [agentSectionResetTick]);

  const activeGateOrigin = useMemo(() => resolveActiveGateOrigin(settings), [settings]);

  // Add Lodge Form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PropertyCategory>('Self Contain');
  const [locationArea, setLocationArea] = useState<LocationArea>('Uturu');
  const [preciseAddress, setPreciseAddress] = useState('');
  const [mapCoords, setMapCoords] = useState({
    lat: activeGateOrigin.lat,
    lng: activeGateOrigin.lng,
  });
  const [coordsSelected, setCoordsSelected] = useState(false);
  const [entranceConfirmed, setEntranceConfirmed] = useState(false);
  const [selectedLandlordId, setSelectedLandlordId] = useState('');
  const [yearlyRentNaira, setYearlyRentNaira] = useState('150000');
  const [availableRooms, setAvailableRooms] = useState('3');
  const [description, setDescription] = useState('');
  const [amenitiesText, setAmenitiesText] = useState(
    '24/7 Borehole Water, Gated Compound, Prepaid Meter'
  );
  const [electricityInfo, setElectricityInfo] = useState('Prepaid meter installed; steady Uturu feeder.');
  const [waterInfo, setWaterInfo] = useState('Overhead tank with dedicated borehole pump.');
  const [securityInfo, setSecurityInfo] = useState('Fenced compound with lockable steel gate.');
  const [landlordName, setLandlordName] = useState('');
  const [landlordPhone, setLandlordPhone] = useState('');
  const [caretakerName, setCaretakerName] = useState('');
  const [caretakerPhone, setCaretakerPhone] = useState('');
  const [landlordDoc, setLandlordDoc] = useState('Signed_Landlord_Authorization.pdf');
  const [roomPhotoSubCategory, setRoomPhotoSubCategory] = useState<'room' | 'bathroom' | 'kitchen'>('room');
  const [selectedRoomNumberTag, setSelectedRoomNumberTag] = useState('');
  const [selectedDocType, setSelectedDocType] = useState<PropertyDocumentType>('landlord_authorization');
  const [uploadedMedia, setUploadedMedia] = useState<UploadedMediaDraft[]>([]);
  const [uploadedDocs, setUploadedDocs] = useState<UploadedDocDraft[]>([]);
  const [signedDocPreview, setSignedDocPreview] = useState<{
    fileName: string;
    url: string;
    isFallbackLocal?: boolean;
  } | null>(null);

  // Room Unit Quick-Add Modal/State per Lodge
  const [roomDraftPropId, setRoomDraftPropId] = useState<string | null>(null);
  const [roomNumber, setRoomNumber] = useState('Room 104');
  const [roomType, setRoomType] = useState<PropertyCategory>('Self Contain');
  const [roomFloor, setRoomFloor] = useState('First Floor');
  const [roomRentNaira, setRoomRentNaira] = useState('150000');

  // Register Landlord Form
  const [lldName, setLldName] = useState('');
  const [lldPhone, setLldPhone] = useState('');
  const [lldWhatsapp, setLldWhatsapp] = useState('');
  const [lldBankName, setLldBankName] = useState('');
  const [lldAcctNum, setLldAcctNum] = useState('');
  const [lldAcctName, setLldAcctName] = useState('');
  const [lldConsentDoc, setLldConsentDoc] = useState('Signed_Landlord_Consent.pdf');

  // Request Bank Change Modal
  const [bankChangeTarget, setBankChangeTarget] = useState<LandlordRecord | null>(null);
  const [bcBankName, setBcBankName] = useState('');
  const [bcAcctNum, setBcAcctNum] = useState('');
  const [bcAcctName, setBcAcctName] = useState('');
  const [bcReason, setBcReason] = useState('');

  const agentUid = currentUser?.uid ?? '';
  const agentProfile = agents.find((a) => a.ownerUid === agentUid) || {
    agentId: 'pending',
    ownerUid: agentUid,
    fullName: currentUser?.fullName || '',
    phone: currentUser?.phone || '',
    whatsappNumber: currentUser?.whatsappNumber || currentUser?.phone || '',
    email: currentUser?.email || '',
    absuId: 'Pending',
    ninLast4: '----',
    operatingArea: 'Uturu' as LocationArea,
    idDocumentName: 'Pending',
    profilePhotoUrl: '',
    bankName: 'Pending',
    accountNumber: 'Pending',
    accountName: currentUser?.fullName || '',
    emergencyContact: 'Pending',
    experienceYears: 1,
    status: 'Pending Approval' as const,
    rating: 0,
    completedInspections: 0,
    complaintsCount: 0,
    createdAt: currentUser?.createdAt || '',
  };

  const myLodges = useMemo(
    () => (agentUid ? properties.filter((p) => p.agentUid === agentUid) : []),
    [properties, agentUid]
  );
  const myLandlords = useMemo(
    () =>
      agentUid
        ? landlords.filter((l) => l.agentUid === agentUid || l.agentId === agentProfile.agentId)
        : [],
    [landlords, agentUid, agentProfile.agentId]
  );
  const myBookings = useMemo(
    () => (agentUid ? bookings.filter((b) => b.agentUid === agentUid) : []),
    [bookings, agentUid]
  );
  const myBookingIds = useMemo(() => new Set(myBookings.map((b) => b.bookingId)), [myBookings]);
  const myAgentTransfers = useMemo(
    () => settlements.filter((s) => s.recipientType === 'agent' && myBookingIds.has(s.bookingId)),
    [settlements, myBookingIds]
  );

  const earningsStats = useMemo(() => {
    let pending48hHoldKobo = 0;
    let availableBalanceKobo = 0;
    let totalEarnedKobo = 0;
    let refundFrozenKobo = 0;

    for (const bk of myBookings) {
      if (
        bk.status === 'Pending Payment' ||
        bk.status === 'Room Reserved' ||
        bk.status === 'Payment Failed' ||
        bk.status === 'Cancelled'
      ) {
        continue;
      }
      if (bk.status === 'Refunded' || bk.paymentHoldStatus === 'refunded') {
        continue;
      }
      if (bk.paymentHoldStatus === 'refund_pending' || bk.status === 'Under SUG Review') {
        refundFrozenKobo += bk.breakdown.agentEarningsKobo;
        continue;
      }
      if (bk.paymentHoldStatus === 'settled' || bk.status === 'Settled') {
        availableBalanceKobo += bk.breakdown.agentEarningsKobo;
        totalEarnedKobo += bk.breakdown.agentEarningsKobo;
      } else {
        pending48hHoldKobo += bk.breakdown.agentEarningsKobo;
        totalEarnedKobo += bk.breakdown.agentEarningsKobo;
      }
    }

    return {
      pending48hHoldKobo,
      availableBalanceKobo,
      totalEarnedKobo,
      refundFrozenKobo,
    };
  }, [myBookings]);

  const descriptionWarning = useMemo(
    () => detectSuspiciousListingDescription(description),
    [description]
  );

  const liveRentKobo = Math.max(10000, Number(yearlyRentNaira) || 150000) * 100;
  const livePricingPreview = useMemo(() => {
    try {
      return calculateDirectBookingBreakdown(liveRentKobo, settings);
    } catch {
      return calculateDirectBookingBreakdown(15000000, settings);
    }
  }, [liveRentKobo, settings]);

  if (!currentUser || currentUser.role !== 'agent') {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-[#111827]">Agent Portal Access</h1>
        <p className="text-sm text-slate-600">
          Sign in as a verified ABSU Lodge agent to manage lodges, room inventory, landlords, booking alerts, and 40% share earnings.
        </p>
        <button
          type="button"
          onClick={() => setActivePage('home')}
          className="px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
        >
          Return to Marketplace
        </button>
      </div>
    );
  }

  const supabaseStorageLive = isLiveSupabaseStorageAvailable() && !currentUser.isDemo;
  const activeFormPropertyId = editingPropertyId || draftPropertyId;

  const validateUploadOnServer = async (
    file: File,
    kind: UploadTargetKind
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch('/api/storage/validate-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          kind,
        }),
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        return { ok: false, error: payload?.error || 'Backend upload validation failed.' };
      }
      return { ok: true };
    } catch {
      // Allow client validation when backend endpoint is unreachable in isolated offline state
      return { ok: true };
    }
  };

  const resetLodgeForm = () => {
    setEditingPropertyId(null);
    setDraftPropertyId(`prop_${Date.now().toString().slice(-6)}`);
    setTitle('');
    setCategory('Self Contain');
    setLocationArea('Uturu');
    setPreciseAddress('');
    setMapCoords({ lat: activeGateOrigin.lat, lng: activeGateOrigin.lng });
    setCoordsSelected(false);
    setEntranceConfirmed(false);
    setSelectedLandlordId('');
    setYearlyRentNaira('150000');
    setAvailableRooms('3');
    setDescription('');
    setAmenitiesText('24/7 Borehole Water, Gated Compound, Prepaid Meter');
    setElectricityInfo('Prepaid meter installed; steady Uturu feeder.');
    setWaterInfo('Overhead tank with dedicated borehole pump.');
    setSecurityInfo('Fenced compound with lockable steel gate.');
    setLandlordName('');
    setLandlordPhone('');
    setCaretakerName('');
    setCaretakerPhone('');
    setLandlordDoc('Signed_Landlord_Authorization.pdf');
    setSelectedRoomNumberTag('');
    setUploadedMedia([]);
    setUploadedDocs([]);
    setSignedDocPreview(null);
  };

  const startCreatingLodge = () => {
    resetLodgeForm();
    setShowAddForm(true);
  };

  const startEditingLodge = (prop: PropertyListing) => {
    const validExistingCoords = isValidCoordinate(prop.coordinates);
    setEditingPropertyId(prop.propertyId);
    setDraftPropertyId(prop.propertyId);
    setTitle(prop.title);
    setCategory(prop.category);
    setLocationArea(prop.locationArea);
    setPreciseAddress(prop.preciseAddress);
    setMapCoords(
      validExistingCoords
        ? prop.coordinates
        : { lat: activeGateOrigin.lat, lng: activeGateOrigin.lng }
    );
    setCoordsSelected(validExistingCoords);
    setEntranceConfirmed(Boolean(validExistingCoords && prop.entranceVerified));
    setSelectedLandlordId(prop.landlordId || '');
    setYearlyRentNaira(String(Math.round(prop.yearlyRentKobo / 100)));
    setAvailableRooms(String(prop.rooms?.length || prop.availableRooms || 1));
    setDescription(prop.description);
    setAmenitiesText(prop.amenities.join(', '));
    setElectricityInfo(prop.electricityInfo || '');
    setWaterInfo(prop.waterInfo || '');
    setSecurityInfo(prop.securityInfo || '');
    setLandlordName(prop.landlordName);
    setLandlordPhone(prop.landlordPhone);
    setCaretakerName(prop.caretakerName);
    setCaretakerPhone(prop.caretakerPhone);
    setLandlordDoc(prop.landlordAuthorizationDoc || 'Signed_Landlord_Authorization.pdf');

    const combinedMedia = [...(prop.media || [])];
    for (const rm of prop.roadMedia || []) {
      if (!combinedMedia.some((m) => m.id === rm.id)) {
        combinedMedia.push(rm);
      }
    }
    if (prop.videoTourUrl && !combinedMedia.some((m) => m.type === 'video')) {
      combinedMedia.push({
        id: `vid_${prop.propertyId}`,
        type: 'video',
        category: 'room',
        url: prop.videoTourUrl,
        storageBucket: STORAGE_BUCKETS.LODGE_VIDEOS,
        caption: `${prop.title} Walkthrough Video`,
        fileName: `${prop.title.replace(/\s+/g, '_')}_Walkthrough.mp4`,
        sizeBytes: 1200000,
      });
    }

    setUploadedMedia(
      combinedMedia.map((m) => {
        const cat = m.category || 'room';
        const uploadKind = resolveUploadKindFromMedia(m.type, cat);
        const bucket =
          m.storageBucket ||
          (uploadKind === 'lodge_photo'
            ? STORAGE_BUCKETS.LODGE_IMAGES
            : uploadKind === 'room_photo'
            ? STORAGE_BUCKETS.ROOM_IMAGES
            : uploadKind === 'walkthrough_video'
            ? STORAGE_BUCKETS.LODGE_VIDEOS
            : STORAGE_BUCKETS.ROAD_MEDIA);
        return {
          id: m.id,
          type: m.type,
          category: cat,
          name: m.fileName || m.caption || 'media',
          previewUrl: m.url,
          storageBucket: bucket,
          storagePath: m.storagePath,
          mimeType: m.mimeType,
          roomId: m.roomId,
          roomNumber: m.roomNumber,
          sizeBytes: m.sizeBytes || 350000,
          progress: 100,
          status: 'ready',
          newlyUploaded: false,
        };
      })
    );

    setUploadedDocs(
      (prop.propertyDocuments || []).map((d) => ({
        id: d.id,
        documentType: d.documentType,
        storageBucket: 'property-documents',
        storagePath: d.storagePath,
        fileName: d.fileName,
        mimeType: d.mimeType,
        fileSizeBytes: d.fileSizeBytes,
        isPrivate: true,
        progress: 100,
        status: 'ready',
        newlyUploaded: false,
      }))
    );

    setSignedDocPreview(null);
    setShowAddForm(true);
  };

  const processStorageMediaUpload = async (
    file: File,
    kind: UploadTargetKind,
    targetId: string,
    roomNumber?: string
  ) => {
    const serverCheck = await validateUploadOnServer(file, kind);
    if (!serverCheck.ok) {
      setUploadedMedia((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? { ...m, status: 'failed', progress: 0, error: serverCheck.error }
            : m
        )
      );
      showToast('error', serverCheck.error || `Validation failed for ${file.name}.`);
      return;
    }

    try {
      const result = await uploadFileToSupabaseStorage({
        file,
        kind,
        ownerUid: currentUser.uid,
        propertyId: activeFormPropertyId,
        roomId: roomNumber || undefined,
        isDemoMode: Boolean(currentUser.isDemo),
        onProgress: (pct) => {
          setUploadedMedia((prev) =>
            prev.map((m) => (m.id === targetId ? { ...m, progress: pct } : m))
          );
        },
      });

      setUploadedMedia((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? {
                ...m,
                previewUrl: result.publicUrl || m.previewUrl,
                storageBucket: result.bucket,
                storagePath: result.storagePath,
                mimeType: result.mimeType,
                progress: 100,
                status: 'ready',
                error: undefined,
                newlyUploaded: result.liveUploaded,
              }
            : m
        )
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Supabase Storage upload failed.';
      setUploadedMedia((prev) =>
        prev.map((m) =>
          m.id === targetId ? { ...m, status: 'failed', progress: 0, error: msg } : m
        )
      );
      showToast('error', `Upload failed for ${file.name}: ${msg}`);
    }
  };

  const processPrivateDocUpload = async (file: File, targetId: string) => {
    const serverCheck = await validateUploadOnServer(file, 'property_document');
    if (!serverCheck.ok) {
      setUploadedDocs((prev) =>
        prev.map((d) =>
          d.id === targetId
            ? { ...d, status: 'failed', progress: 0, error: serverCheck.error }
            : d
        )
      );
      showToast('error', serverCheck.error || `Validation failed for ${file.name}.`);
      return;
    }

    try {
      const result = await uploadFileToSupabaseStorage({
        file,
        kind: 'property_document',
        ownerUid: currentUser.uid,
        propertyId: activeFormPropertyId,
        isDemoMode: Boolean(currentUser.isDemo),
        onProgress: (pct) => {
          setUploadedDocs((prev) =>
            prev.map((d) => (d.id === targetId ? { ...d, progress: pct } : d))
          );
        },
      });

      setUploadedDocs((prev) =>
        prev.map((d) =>
          d.id === targetId
            ? {
                ...d,
                storagePath: result.storagePath,
                mimeType: result.mimeType,
                progress: 100,
                status: 'ready',
                error: undefined,
                newlyUploaded: result.liveUploaded,
              }
            : d
        )
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Private document upload failed.';
      setUploadedDocs((prev) =>
        prev.map((d) =>
          d.id === targetId ? { ...d, status: 'failed', progress: 0, error: msg } : d
        )
      );
      showToast('error', `Private document upload failed: ${msg}`);
    }
  };

  const handleBucketImagesUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'lodge_photo' | 'room_photo' | 'road_photo',
    categoryTag: MediaCategory,
    roomNumTag?: string
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const existingImagesCount = uploadedMedia.filter((m) => m.type === 'image').length;
    let remainingSlots = Math.max(0, 18 - existingImagesCount);

    for (const file of files) {
      if (remainingSlots <= 0) {
        showToast('info', 'Maximum 18 total photographs allowed per lodge listing.');
        break;
      }
      const check = validateStorageFile({ name: file.name, type: file.type, size: file.size }, kind);
      if (!check.valid) {
        showToast('error', check.error || `${file.name} failed image validation.`);
        continue;
      }
      remainingSlots -= 1;
      const draftId = `med_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const draft: UploadedMediaDraft = {
        id: draftId,
        type: 'image',
        category: categoryTag,
        name: file.name,
        previewUrl: URL.createObjectURL(file),
        storageBucket: check.bucket,
        mimeType: file.type || 'image/jpeg',
        roomNumber: kind === 'room_photo' && roomNumTag ? roomNumTag : undefined,
        sizeBytes: file.size,
        progress: 10,
        status: 'uploading',
        rawFile: file,
      };
      setUploadedMedia((prev) => [...prev, draft]);
      void processStorageMediaUpload(file, kind, draftId, draft.roomNumber);
    }

    e.target.value = '';
  };

  const handleBucketVideoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'walkthrough_video' | 'road_video',
    categoryTag: MediaCategory
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const check = validateStorageFile({ name: file.name, type: file.type, size: file.size }, kind);
    if (!check.valid) {
      showToast('error', check.error || `${file.name} failed video validation.`);
      e.target.value = '';
      return;
    }

    const currentVideos = uploadedMedia.filter((m) => m.type === 'video');
    if (currentVideos.length >= 4) {
      showToast('info', 'Maximum 4 videos (walkthrough + road approach) allowed per lodge.');
      e.target.value = '';
      return;
    }

    const draftId = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const draft: UploadedMediaDraft = {
      id: draftId,
      type: 'video',
      category: categoryTag,
      name: file.name,
      previewUrl: URL.createObjectURL(file),
      storageBucket: check.bucket,
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
      progress: 10,
      status: 'uploading',
      rawFile: file,
    };

    setUploadedMedia((prev) => [...prev, draft]);
    void processStorageMediaUpload(file, kind, draftId);
    e.target.value = '';
  };

  const handlePrivateDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const check = validateStorageFile(
      { name: file.name, type: file.type, size: file.size },
      'property_document'
    );
    if (!check.valid) {
      showToast('error', check.error || `${file.name} failed document validation.`);
      e.target.value = '';
      return;
    }

    const draftId = `pdoc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const localUrl = URL.createObjectURL(file);
    const docDraft: UploadedDocDraft = {
      id: draftId,
      documentType: selectedDocType,
      storageBucket: STORAGE_BUCKETS.PROPERTY_DOCUMENTS,
      storagePath: `${currentUser.uid}/${activeFormPropertyId}/property_document/${file.name}`,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      fileSizeBytes: file.size,
      isPrivate: true,
      progress: 10,
      status: 'uploading',
      rawFile: file,
      localObjectUrl: localUrl,
    };

    setUploadedDocs((prev) => [...prev, docDraft]);
    if (!landlordDoc.trim() || landlordDoc === 'Signed_Landlord_Authorization.pdf') {
      setLandlordDoc(file.name);
    }
    void processPrivateDocUpload(file, draftId);
    e.target.value = '';
  };

  const retryFailedMedia = (item: UploadedMediaDraft) => {
    if (!item.rawFile) return;
    const kind = resolveUploadKindFromMedia(item.type, item.category);
    setUploadedMedia((prev) =>
      prev.map((m) =>
        m.id === item.id ? { ...m, status: 'uploading', progress: 10, error: undefined } : m
      )
    );
    void processStorageMediaUpload(item.rawFile, kind, item.id, item.roomNumber);
  };

  const retryFailedDoc = (docItem: UploadedDocDraft) => {
    if (!docItem.rawFile) return;
    setUploadedDocs((prev) =>
      prev.map((d) =>
        d.id === docItem.id ? { ...d, status: 'uploading', progress: 10, error: undefined } : d
      )
    );
    void processPrivateDocUpload(docItem.rawFile, docItem.id);
  };

  const removeMediaById = async (item: UploadedMediaDraft) => {
    setUploadedMedia((prev) => prev.filter((m) => m.id !== item.id));
    if (item.newlyUploaded && item.storagePath) {
      await deleteStorageObject(item.storageBucket, item.storagePath);
    }
  };

  const removeDocById = async (docItem: UploadedDocDraft) => {
    setUploadedDocs((prev) => prev.filter((d) => d.id !== docItem.id));
    if (docItem.newlyUploaded && docItem.storagePath) {
      await deleteStorageObject(STORAGE_BUCKETS.PROPERTY_DOCUMENTS, docItem.storagePath);
    }
  };

  const handlePreviewPrivateDoc = async (docItem: UploadedDocDraft) => {
    if (docItem.storagePath && supabaseStorageLive) {
      const res = await getPrivateDocumentSignedUrl(docItem.storagePath);
      if (res.signedUrl) {
        setSignedDocPreview({ fileName: docItem.fileName, url: res.signedUrl });
        return;
      }
      if (!docItem.localObjectUrl) {
        showToast('error', res.error || 'Unable to fetch signed URL.');
        return;
      }
    }
    if (docItem.localObjectUrl) {
      setSignedDocPreview({
        fileName: docItem.fileName,
        url: docItem.localObjectUrl,
        isFallbackLocal: true,
      });
      return;
    }
    showToast(
      'info',
      `Private document stored at property-documents/${docItem.storagePath}. Connect live Supabase credentials to mint signed preview URLs.`
    );
  };

  const handleSelectRegisteredLandlord = (id: string) => {
    setSelectedLandlordId(id);
    const found = myLandlords.find((l) => l.landlordId === id);
    if (found) {
      setLandlordName(found.fullName);
      setLandlordPhone(found.phone);
      setLandlordDoc(found.consentDocUrl);
    }
  };

  const submitLodgeForm = async (saveAsDraft: boolean) => {
    const stillUploading =
      uploadedMedia.some((m) => m.status === 'uploading') ||
      uploadedDocs.some((d) => d.status === 'uploading');
    if (stillUploading) {
      showToast('error', 'Wait for all Supabase Storage file uploads to complete first.');
      return;
    }

    const hasFailed =
      uploadedMedia.some((m) => m.status === 'failed') ||
      uploadedDocs.some((d) => d.status === 'failed');
    if (hasFailed) {
      showToast('error', 'Retry or remove failed uploads before submitting.');
      return;
    }

    if (!saveAsDraft) {
      if (!coordsSelected) {
        showToast(
          'error',
          'Please search for the lodge, tap the map, or use your current location before submitting.'
        );
        return;
      }
      const locationCheck = validateAgentLodgeLocation({
        preciseAddress,
        coordinates: mapCoords,
        pinConfirmed: entranceConfirmed,
        gateOrigin: activeGateOrigin,
      });
      if (!locationCheck.valid) {
        showToast('error', locationCheck.error || 'Confirm the actual lodge entrance location.');
        return;
      }
      const mediaCheck = validateLodgeMediaRequirements(uploadedMedia, { requireRoadImage: true });
      if (!mediaCheck.valid) {
        showToast('error', mediaCheck.error || 'Check uploaded lodge & approach-road photos.');
        return;
      }
    }

    const derivedLocationArea = coordsSelected
      ? inferUturuLocationArea(mapCoords, preciseAddress)
      : locationArea;

    setSubmittingLodge(true);
    const payload = {
      propertyId: activeFormPropertyId,
      title,
      category,
      locationArea: derivedLocationArea,
      preciseAddress,
      coordinates: coordsSelected ? mapCoords : undefined,
      entranceConfirmed: coordsSelected && entranceConfirmed,
      landlordId: selectedLandlordId || undefined,
      yearlyRentNaira: Number(yearlyRentNaira),
      availableRooms: Number(availableRooms),
      description,
      amenities: amenitiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      electricityInfo,
      waterInfo,
      securityInfo,
      landlordName,
      landlordPhone,
      caretakerName,
      caretakerPhone,
      landlordAuthorizationDoc: uploadedDocs[0]?.fileName || landlordDoc,
      saveAsDraft,
      mediaNames: uploadedMedia.map((m) => ({
        id: m.id,
        type: m.type,
        category: m.category,
        name: m.name,
        previewUrl: m.previewUrl,
        storageBucket: m.storageBucket,
        storagePath: m.storagePath,
        mimeType: m.mimeType,
        roomId: m.roomId,
        roomNumber: m.roomNumber,
        sizeBytes: m.sizeBytes,
      })),
      propertyDocuments: uploadedDocs.map((d) => ({
        id: d.id,
        documentType: d.documentType,
        storagePath: d.storagePath,
        fileName: d.fileName,
        mimeType: d.mimeType,
        fileSizeBytes: d.fileSizeBytes,
      })),
    };

    const res = editingPropertyId
      ? await updateLodge(editingPropertyId, payload)
      : await submitNewLodge(payload);

    setSubmittingLodge(false);

    if (!res.ok) {
      showToast('error', res.error || 'Failed to save lodge.');
      return;
    }

    resetLodgeForm();
    setShowAddForm(false);
  };

  const handleRegisterLandlord = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createLandlordRecord({
      fullName: lldName,
      phone: lldPhone,
      whatsappNumber: lldWhatsapp,
      bankName: lldBankName,
      accountNumber: lldAcctNum,
      accountName: lldAcctName,
      consentDocUrl: lldConsentDoc,
    });
    if (res.ok) {
      setLldName('');
      setLldPhone('');
      setLldWhatsapp('');
      setLldBankName('');
      setLldAcctNum('');
      setLldAcctName('');
    } else {
      showToast('error', res.error || 'Failed to register landlord.');
    }
  };

  const handleBankChangeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankChangeTarget) return;
    const res = submitLandlordBankChangeRequest({
      landlordId: bankChangeTarget.landlordId,
      bankName: bcBankName,
      accountNumber: bcAcctNum,
      accountName: bcAcctName,
      reason: bcReason,
    });
    if (res.ok) {
      setBankChangeTarget(null);
      setBcBankName('');
      setBcAcctNum('');
      setBcAcctName('');
      setBcReason('');
    } else {
      showToast('error', res.error || 'Could not submit bank change request.');
    }
  };

  const handleAddRoomUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomDraftPropId) return;
    const res = addOrUpdateRoomUnit(roomDraftPropId, {
      roomNumber,
      roomType,
      floorLabel: roomFloor,
      yearlyRentNaira: Number(roomRentNaira),
      status: 'Available',
    });
    if (res.ok) {
      setRoomDraftPropId(null);
    } else {
      showToast('error', res.error || 'Could not add room unit.');
    }
  };

  const images = uploadedMedia.filter((m) => m.type === 'image');
  const roadImagesCount = images.filter((m) => m.category === 'road').length;
  const videos = uploadedMedia.filter((m) => m.type === 'video');

  return (
    <div className="bg-slate-50 min-h-screen text-[#111827]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Compact Agent Workspace Header */}
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#16A34A]">
              Agent Dashboard · {agentProfile.operatingArea} ·{' '}
              <span
                className={
                  agentProfile.status === 'Approved' ? 'text-[#15803D]' : 'text-amber-700'
                }
              >
                {agentProfile.status}
              </span>
            </p>
            <h1 className="text-2xl font-display font-bold text-[#111827] mt-0.5">
              {AGENT_SECTION_LABELS[tab]}
            </h1>
          </div>
          <p className="text-xs text-slate-500">
            Use <strong className="text-[#111827]">My Dashboard</strong> above to switch sections
          </p>
        </div>

        {agentProfile.status !== 'Approved' && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950">
            <strong>Approval Gate:</strong> Your account is <strong>{agentProfile.status}</strong>. Super Admin must approve your NIN &amp; bank KYC before your lodges go live.
          </div>
        )}

        {/* TAB 1: LODGES & INDIVIDUAL ROOMS */}
        {tab === 'lodges' && !showAddForm && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  My Lodges &amp; Room Inventory
                </h2>
                <p className="text-xs text-slate-500">
                  Manage individual room statuses (Available / Maintenance / Occupied) and lodge entrance locations.
                </p>
              </div>
              <button
                type="button"
                onClick={startCreatingLodge}
                className="min-h-[48px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Add New Lodge</span>
              </button>
            </div>

            {myLodges.length === 0 ? (
              <p className="text-sm text-slate-500">No lodges uploaded yet.</p>
            ) : (
              <div className="space-y-4">
                {myLodges.map((p) => (
                  <div
                    key={p.propertyId}
                    className="border border-slate-200 rounded-2xl p-4 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex gap-3.5">
                        {p.coverImageUrl ? (
                          <img
                            src={p.coverImageUrl}
                            alt={p.title}
                            className="w-20 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-20 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                            <Building2 className="w-5 h-5" />
                          </div>
                        )}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#111827]">{p.locationArea}</span>
                            <span>·</span>
                            <span className="text-slate-600">{p.category}</span>
                            <span>·</span>
                            <span
                              className={`font-bold ${
                                p.lodgeStatus === 'Approved'
                                  ? 'text-[#15803D]'
                                  : p.lodgeStatus === 'Rejected'
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {p.lodgeStatus}
                            </span>
                            <span>·</span>
                            <span className="font-mono text-slate-500">
                              {p.mapsVerificationStatus || 'Verified Pin'}
                            </span>
                          </div>
                          <p className="text-base font-bold text-[#111827]">{p.title}</p>
                          <p className="text-xs font-mono text-slate-600 tabular-nums">
                            Rent: {formatNairaFromKobo(p.yearlyRentKobo)} · {settings.agentCommissionPct}% Agent Fee:{' '}
                            {formatNairaFromKobo(p.agentCommissionKobo)} · Available Rooms: {p.availableRooms}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditingLodge(p)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111827] bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit Lodge &amp; Media</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRoomDraftPropId(p.propertyId);
                            setRoomNumber(`Room ${101 + (p.rooms?.length || 0)}`);
                            setRoomRentNaira(String(Math.round(p.yearlyRentKobo / 100)));
                          }}
                          className="px-3.5 py-2 text-xs font-semibold text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-xl"
                        >
                          + Add Room Unit
                        </button>
                        {p.lodgeStatus === 'Draft' && (
                          <button
                            type="button"
                            onClick={() => toggleLodgeAvailability(p.propertyId, 'Pending')}
                            className="px-3.5 py-2 text-xs font-semibold text-white bg-[#16A34A] rounded-xl"
                          >
                            Submit for Approval
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            toggleLodgeAvailability(
                              p.propertyId,
                              p.lodgeStatus === 'Taken' ? 'Approved' : ('Taken' as LodgeStatus)
                            )
                          }
                          className="px-3.5 py-2 text-xs font-semibold border border-slate-200 rounded-xl hover:bg-slate-50"
                        >
                          {p.lodgeStatus === 'Taken' || p.availabilityStatus === 'Unavailable'
                            ? 'Mark Available'
                            : 'Mark Taken'}
                        </button>
                      </div>
                    </div>

                    {/* Room Unit Inventory Matrix */}
                    {p.rooms && p.rooms.length > 0 && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                        <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                          <DoorOpen className="w-3.5 h-3.5 text-[#16A34A]" />
                          <span>Individual Room Units ({p.rooms.length})</span>
                        </p>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {p.rooms.map((rm) => (
                            <div
                              key={rm.roomId}
                              className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <p className="font-bold text-[#111827]">{rm.roomNumber}</p>
                                <p className="font-mono text-slate-500">
                                  {formatNairaFromKobo(rm.yearlyRentKobo)}
                                </p>
                              </div>
                              <select
                                aria-label={`Status for ${rm.roomNumber}`}
                                value={rm.status}
                                onChange={(e) =>
                                  addOrUpdateRoomUnit(p.propertyId, {
                                    roomId: rm.roomId,
                                    roomNumber: rm.roomNumber,
                                    roomType: rm.roomType,
                                    floorLabel: rm.floorLabel,
                                    yearlyRentNaira: Math.round(rm.yearlyRentKobo / 100),
                                    status: e.target.value as RoomStatus,
                                  })
                                }
                                className="px-2 py-1 text-[11px] font-semibold border border-slate-200 rounded-lg bg-slate-50"
                              >
                                <option value="Available">Available</option>
                                <option value="Reserved">Reserved</option>
                                <option value="Occupied">Occupied</option>
                                <option value="Maintenance">Maintenance</option>
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {p.lodgeStatus === 'Rejected' && p.rejectionReason && (
                      <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900">
                        <strong>SUG Rejection Reason:</strong> {p.rejectionReason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ADD OR EDIT LODGE FORM */}
        {tab === 'lodges' && showAddForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitLodgeForm(false);
            }}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  {editingPropertyId
                    ? 'Edit Lodge, Photos & Verification Documents'
                    : 'Add New Lodge'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Annual rent goes directly to the verified landlord bank account. Agent Fee is fixed automatically at {settings.agentCommissionPct}%.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetLodgeForm();
                  setShowAddForm(false);
                }}
                className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
              >
                Back to My Lodges
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lodge Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Campus Villa Lodge — Self Contain"
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Room Type</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PropertyCategory)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  {ROOM_TYPE_OPTIONS.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Number of Room Units to Create (Room 101+)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  required
                  value={availableRooms}
                  onChange={(e) => setAvailableRooms(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Annual Rent Direct to Landlord (₦)
                </label>
                <input
                  type="number"
                  min={10000}
                  required
                  value={yearlyRentNaira}
                  onChange={(e) => setYearlyRentNaira(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2 bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs flex flex-col justify-center">
                <p className="font-semibold text-[#15803D]">
                  Auto {settings.agentCommissionPct}% Agent Fee Preview
                </p>
                <p className="font-mono font-bold text-[#111827] mt-0.5">
                  Agent Fee: {formatNairaFromKobo(livePricingPreview.agentCommissionKobo)} · Your 40% Net:{' '}
                  {formatNairaFromKobo(livePricingPreview.agentEarningsKobo)}
                </p>
              </div>
            </div>

            {/* Section 1: WHERE IS THIS LODGE LOCATED? + Section 2: FIND THE LODGE ENTRANCE */}
            <div className="border-t border-slate-200 pt-5 space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs sm:text-sm font-display font-bold text-[#111827]">
                  WHERE IS THIS LODGE LOCATED?
                </h3>
                <div>
                  <label htmlFor="agent-lodge-street-address" className="block text-xs font-medium text-slate-700 mb-1">
                    Lodge Street Address
                  </label>
                  <input
                    id="agent-lodge-street-address"
                    required
                    value={preciseAddress}
                    onChange={(e) => setPreciseAddress(e.target.value)}
                    placeholder="e.g. No. 12 Miracle Avenue, Uturu"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Only shared with students after their booking payment clears online.
                  </p>
                </div>
              </div>

              {/* Interactive Google Maps Entrance Selector (saves exact coordinates automatically) */}
              <AgentLocationMapPicker
                lat={mapCoords.lat}
                lng={mapCoords.lng}
                hasSelectedPin={coordsSelected}
                pinConfirmed={entranceConfirmed}
                onConfirmChange={setEntranceConfirmed}
                gateOrigin={activeGateOrigin}
                onChange={(c) => {
                  setMapCoords({ lat: c.lat, lng: c.lng });
                  setCoordsSelected(true);
                  setLocationArea(inferUturuLocationArea({ lat: c.lat, lng: c.lng }, c.addressSuggestion || preciseAddress));
                  if (c.addressSuggestion && !preciseAddress.trim()) {
                    setPreciseAddress(c.addressSuggestion);
                  }
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Lodge Description (Do NOT include payment links, bank account numbers, or rent collection requests)
              </label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
              {descriptionWarning.flagged && (
                <div className="mt-2 bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Warning: {descriptionWarning.reason}. Remove links/account numbers before submitting.
                  </span>
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Electricity</label>
                <input
                  value={electricityInfo}
                  onChange={(e) => setElectricityInfo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Water Supply</label>
                <input
                  value={waterInfo}
                  onChange={(e) => setWaterInfo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Security</label>
                <input
                  value={securityInfo}
                  onChange={(e) => setSecurityInfo(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Amenities (comma-separated)
              </label>
              <input
                value={amenitiesText}
                onChange={(e) => setAmenitiesText(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
              />
            </div>

            {/* Verified Landlord Linking & Caretaker Details */}
            <div className="border-t border-slate-200 pt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#15803D] mb-1">
                  Link Registered Landlord (Unlocks Verified Bank Details After Student Platform Fee Payment)
                </label>
                <select
                  value={selectedLandlordId}
                  onChange={(e) => handleSelectRegisteredLandlord(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">-- Select Registered Landlord or Enter Manually Below --</option>
                  {myLandlords.map((l) => (
                    <option key={l.landlordId} value={l.landlordId}>
                      {l.fullName} — {l.bankName} ({l.accountNumber})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Landlord Full Name (Mandatory)
                  </label>
                  <input
                    required
                    value={landlordName}
                    onChange={(e) => setLandlordName(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Landlord Phone (Mandatory)
                  </label>
                  <input
                    required
                    value={landlordPhone}
                    onChange={(e) => setLandlordPhone(e.target.value)}
                    placeholder="+234 80..."
                    className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Caretaker Full Name (Mandatory)
                  </label>
                  <input
                    required
                    value={caretakerName}
                    onChange={(e) => setCaretakerName(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Caretaker Phone (Mandatory)
                  </label>
                  <input
                    required
                    value={caretakerPhone}
                    onChange={(e) => setCaretakerPhone(e.target.value)}
                    placeholder="+234 80..."
                    className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Landlord Authorization Document Reference
                  </label>
                  <input
                    required
                    value={landlordDoc}
                    onChange={(e) => setLandlordDoc(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
            </div>

            {/* Supabase Storage Multi-Bucket Media & Private Documents Upload */}
            <div className="border border-slate-200 rounded-2xl p-5 space-y-5 bg-slate-50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-display font-bold text-[#111827]">
                    Supabase Storage Media &amp; Verification Uploads (min 3 photos total, incl. ≥1 Approach Road photo)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {supabaseStorageLive
                      ? 'Connected to live ABSU-LodgeSafe Supabase Storage buckets (lodge-images, room-images, lodge-videos, road-media, property-documents).'
                      : 'Preview & validation mode active against exact ABSU-LodgeSafe bucket structure (configure Supabase auth session for live bucket persistence).'}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-[#16A34A]">
                  Photos: {images.length}/18 (Road: {roadImagesCount}) · Videos: {videos.length}/4 · Docs: {uploadedDocs.length}
                </span>
              </div>

              {/* 4 Public Media Bucket Controls */}
              <div className="grid md:grid-cols-2 gap-3">
                {/* Bucket 1: lodge-images */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111827]">
                      1. Lodge Photographs (Exterior)
                    </span>
                    <span className="text-[11px] font-mono text-[#15803D]">lodge-images · ≤5MB</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Building front, compound gate, tank/borehole, generator house.
                  </p>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-[#111827] hover:border-[#16A34A] cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#16A34A]" />
                    <span>Upload Lodge Photos</span>
                    <input
                      type="file"
                      multiple
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={(e) => handleBucketImagesUpload(e, 'lodge_photo', 'exterior')}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Bucket 2: room-images */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111827]">
                      2. Room Photographs
                    </span>
                    <span className="text-[11px] font-mono text-[#15803D]">room-images · ≤5MB</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Room photo area"
                      value={roomPhotoSubCategory}
                      onChange={(e) =>
                        setRoomPhotoSubCategory(e.target.value as 'room' | 'bathroom' | 'kitchen')
                      }
                      className="px-2.5 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="room">Room Interior</option>
                      <option value="bathroom">Bathroom / Toilet</option>
                      <option value="kitchen">Kitchenette</option>
                    </select>
                    <select
                      aria-label="Assign room unit"
                      value={selectedRoomNumberTag}
                      onChange={(e) => setSelectedRoomNumberTag(e.target.value)}
                      className="px-2.5 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">All / Shared Room</option>
                      {Array.from({ length: Math.max(1, Math.min(20, Number(availableRooms) || 3)) }).map(
                        (_, i) => {
                          const rn = `Room ${101 + i}`;
                          return (
                            <option key={rn} value={rn}>
                              Assign to {rn}
                            </option>
                          );
                        }
                      )}
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-[#111827] hover:border-[#16A34A] cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#16A34A]" />
                    <span>Upload Room Photos</span>
                    <input
                      type="file"
                      multiple
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={(e) =>
                        handleBucketImagesUpload(
                          e,
                          'room_photo',
                          roomPhotoSubCategory,
                          selectedRoomNumberTag || undefined
                        )
                      }
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Bucket 3: lodge-videos */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111827]">
                      3. Lodge Walkthrough Video
                    </span>
                    <span className="text-[11px] font-mono text-[#15803D]">lodge-videos · ≤50MB</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Continuous unedited walkthrough showing room, bath, and compound entrance.
                  </p>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-[#111827] hover:border-[#16A34A] cursor-pointer">
                    <Film className="w-4 h-4 text-[#16A34A]" />
                    <span>Upload Walkthrough Video</span>
                    <input
                      type="file"
                      accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
                      onChange={(e) => handleBucketVideoUpload(e, 'walkthrough_video', 'room')}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Bucket 4: road-media */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111827]">
                      4. Approach Road Photos &amp; Video
                    </span>
                    <span className="text-[11px] font-mono text-[#15803D]">road-media</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Required so students can inspect Uturu access lane conditions online.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-[#111827] hover:border-[#16A34A] cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Road Photos (≤5MB)</span>
                      <input
                        type="file"
                        multiple
                        accept=".jpg,.jpeg,.png,.webp"
                        onChange={(e) => handleBucketImagesUpload(e, 'road_photo', 'road')}
                        className="hidden"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-[#111827] hover:border-[#16A34A] cursor-pointer">
                      <Film className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Road Video (≤50MB)</span>
                      <input
                        type="file"
                        accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
                        onChange={(e) => handleBucketVideoUpload(e, 'road_video', 'road')}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Image Previews with Per-File Bucket Tag, Progress, Retry, and Remove */}
              {images.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {images.map((img) => (
                    <div
                      key={img.id}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                    >
                      <div className="relative aspect-[4/3] bg-slate-100">
                        <img
                          src={img.previewUrl}
                          alt={img.name}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 bg-black/75 text-white text-[10px] font-mono rounded">
                          {img.storageBucket} · {img.category}
                          {img.roomNumber ? ` (${img.roomNumber})` : ''}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${img.name}`}
                          onClick={() => void removeMediaById(img)}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-rose-700"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="px-2.5 py-2 text-[11px] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">{img.name}</span>
                          <span className="font-mono text-slate-400 shrink-0">
                            {formatStorageBytes(img.sizeBytes)}
                          </span>
                        </div>
                        {img.status === 'uploading' && (
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-[#16A34A] h-full transition-all"
                              style={{ width: `${img.progress}%` }}
                            />
                          </div>
                        )}
                        {img.status === 'failed' && (
                          <div className="flex items-center justify-between gap-2 text-rose-700">
                            <span className="truncate">{img.error || 'Upload error'}</span>
                            <button
                              type="button"
                              onClick={() => retryFailedMedia(img)}
                              className="inline-flex items-center gap-1 font-bold shrink-0"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Video Previews with Progress, Retry, and Remove */}
              {videos.map((vid) => (
                <div key={vid.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <video controls playsInline src={vid.previewUrl} className="w-full max-h-56 bg-black" />
                  <div className="px-3.5 py-2.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">
                        {vid.name} · <span className="font-mono text-[#15803D]">{vid.storageBucket}</span> ({vid.category}) · {formatStorageBytes(vid.sizeBytes)}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        {vid.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => retryFailedMedia(vid)}
                            className="inline-flex items-center gap-1 text-amber-800 font-bold"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void removeMediaById(vid)}
                          className="text-rose-700 font-semibold"
                        >
                          Remove Video
                        </button>
                      </div>
                    </div>
                    {vid.status === 'uploading' && (
                      <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-[#16A34A] h-full transition-all"
                          style={{ width: `${vid.progress}%` }}
                        />
                      </div>
                    )}
                    {vid.status === 'failed' && (
                      <p className="text-[11px] text-rose-700">{vid.error || 'Video upload failed.'}</p>
                    )}
                  </div>
                </div>
              ))}

              {/* Bucket 5: Private property-documents */}
              <div className="bg-white border border-emerald-300 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>5. Private Property Verification Documents (property-documents)</span>
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Strictly private bucket ({BUCKET_LIMITS['property-documents'].allowedExtensions.join(', ').toUpperCase()}, ≤10MB). Visible only to you and authorized SUG / Super Admins via signed URLs.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Private document type"
                    value={selectedDocType}
                    onChange={(e) => setSelectedDocType(e.target.value as PropertyDocumentType)}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="landlord_authorization">Landlord Authorization Letter</option>
                    <option value="property_ownership_proof">Ownership / Consent Document</option>
                    <option value="agent_verification_doc">Agent Caretaker Delegation Doc</option>
                    <option value="tenancy_agreement">Standard Tenancy Sample</option>
                  </select>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-50 border border-emerald-300 rounded-xl text-xs font-bold text-[#15803D] hover:bg-emerald-100 cursor-pointer">
                    <FileText className="w-4 h-4" />
                    <span>Upload Private Verification Doc</span>
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf"
                      onChange={handlePrivateDocUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {uploadedDocs.length > 0 && (
                  <div className="space-y-2">
                    {uploadedDocs.map((docItem) => (
                      <div
                        key={docItem.id}
                        className="border border-slate-200 rounded-xl p-3 text-xs space-y-1.5 bg-slate-50"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#111827] truncate flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-[#16A34A] shrink-0" />
                              <span>{docItem.fileName}</span>
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {docItem.documentType} · {formatStorageBytes(docItem.fileSizeBytes)} · private
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {docItem.status === 'ready' && (
                              <button
                                type="button"
                                onClick={() => void handlePreviewPrivateDoc(docItem)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-semibold text-[#111827] hover:border-[#16A34A]"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Preview</span>
                              </button>
                            )}
                            {docItem.status === 'failed' && (
                              <button
                                type="button"
                                onClick={() => retryFailedDoc(docItem)}
                                className="inline-flex items-center gap-1 text-amber-800 font-bold"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Retry</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void removeDocById(docItem)}
                              className="text-rose-700 font-semibold"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                        {docItem.status === 'uploading' && (
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-[#16A34A] h-full transition-all"
                              style={{ width: `${docItem.progress}%` }}
                            />
                          </div>
                        )}
                        {docItem.status === 'failed' && (
                          <p className="text-[11px] text-rose-700">
                            {docItem.error || 'Private document upload failed.'}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {signedDocPreview && (
                  <div className="border border-emerald-200 bg-emerald-50/70 rounded-xl p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#15803D]">
                        Private Preview: {signedDocPreview.fileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSignedDocPreview(null)}
                        className="text-slate-600 font-semibold hover:text-[#111827]"
                      >
                        Close Preview
                      </button>
                    </div>
                    {signedDocPreview.url.toLowerCase().includes('.pdf') ? (
                      <a
                        href={signedDocPreview.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-[#15803D] underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Signed PDF Document (Expires in 120s)</span>
                      </a>
                    ) : (
                      <img
                        src={signedDocPreview.url}
                        alt={signedDocPreview.fileName}
                        className="max-h-48 rounded-lg border border-slate-200 bg-white"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="submit"
                disabled={submittingLodge}
                className="min-h-[48px] flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                <span>
                  {submittingLodge
                    ? 'Saving to Supabase...'
                    : editingPropertyId
                    ? 'Save Lodge & Media Changes'
                    : 'Submit Lodge for SUG Approval'}
                </span>
              </button>
              <button
                type="button"
                disabled={submittingLodge}
                onClick={() => void submitLodgeForm(true)}
                className="min-h-[48px] px-5 py-3 border border-slate-300 text-slate-800 text-sm font-semibold rounded-xl hover:bg-slate-50 disabled:opacity-60"
              >
                {editingPropertyId ? 'Save Changes as Draft' : 'Save as Draft'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: LANDLORDS (NO LOGIN ACCOUNT REQUIRED) */}
        {tab === 'landlords' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Registered Landlords (Bank Details Locked After Registration)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Landlords do NOT need website accounts. Direct bank overwrites are blocked; use Request Bank Change for Admin review.
                </p>
              </div>
              {myLandlords.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No landlords registered yet. Add a verified landlord using the form to lock their 10-digit NUBAN bank account.
                </p>
              ) : (
                <div className="space-y-3">
                  {myLandlords.map((l) => {
                    const pendingReq = bankChangeRequests.find(
                      (r) => r.landlordId === l.landlordId && r.status === 'pending'
                    );
                    return (
                      <div
                        key={l.landlordId}
                        className="border border-slate-200 rounded-2xl p-4 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-[#111827]">{l.fullName}</p>
                            <p className="font-mono text-slate-500">
                              {l.phone} · Status: {l.verificationStatus}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                            <Lock className="w-3.5 h-3.5" />
                            <span>{l.bankLocked ? 'Bank NUBAN Locked' : 'Unlocked'}</span>
                          </span>
                        </div>
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#111827]">
                              {l.bankName} · <span className="font-mono">{l.accountNumber}</span>
                            </p>
                            <p className="text-slate-600">{l.accountName}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setBankChangeTarget(l);
                              setBcBankName(l.bankName);
                              setBcAcctNum('');
                              setBcAcctName(l.accountName);
                              setBcReason('');
                            }}
                            className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold text-[#111827] hover:border-[#16A34A]"
                          >
                            Request Bank Change
                          </button>
                        </div>
                        {pendingReq && (
                          <p className="text-amber-800 font-semibold">
                            Pending Admin Approval: {pendingReq.newBank.bankName} ({pendingReq.newBank.accountNumber})
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              onSubmit={handleRegisterLandlord}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-3"
            >
              <h2 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#16A34A]" />
                <span>Register New Landlord</span>
              </h2>
              <p className="text-xs text-slate-500">
                No website account or password is created for the landlord.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={lldName}
                  onChange={(e) => setLldName(e.target.value)}
                  placeholder="e.g. Landlord Full Name"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    required
                    value={lldPhone}
                    onChange={(e) => setLldPhone(e.target.value)}
                    placeholder="+234 80..."
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">WhatsApp</label>
                  <input
                    value={lldWhatsapp}
                    onChange={(e) => setLldWhatsapp(e.target.value)}
                    placeholder="+234 80..."
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bank Name</label>
                <input
                  required
                  value={lldBankName}
                  onChange={(e) => setLldBankName(e.target.value)}
                  placeholder="e.g. Commercial Bank Name"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    NUBAN (10 Digits)
                  </label>
                  <input
                    required
                    maxLength={10}
                    value={lldAcctNum}
                    onChange={(e) => setLldAcctNum(e.target.value)}
                    placeholder="10-digit NUBAN"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Account Name</label>
                  <input
                    required
                    value={lldAcctName}
                    onChange={(e) => setLldAcctName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Consent Document Ref
                </label>
                <input
                  required
                  value={lldConsentDoc}
                  onChange={(e) => setLldConsentDoc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[48px] py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl"
              >
                Register Landlord (Lock Bank Details)
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: BOOKING ALERTS */}
        {tab === 'alerts' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-display font-bold text-[#111827]">
              Direct Booking &amp; Move-In Alerts
            </h2>
            {myBookings.length === 0 ? (
              <p className="text-sm text-slate-500">No student bookings yet.</p>
            ) : (
              <div className="space-y-4">
                {myBookings.map((bk) => {
                  const studentPhone = bk.inspectionContact?.phoneNumber || bk.studentPhone || '';
                  const studentWa = bk.inspectionContact?.whatsappOrAltPhone || studentPhone;
                  const timeWindow =
                    bk.inspectionContact?.preferredTimeSlot || bk.inspectionTimeSlot || 'Flexible Move-In';

                  return (
                    <div
                      key={bk.bookingId}
                      className="border border-slate-200 rounded-2xl p-5 space-y-3 text-xs"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-slate-500">
                            {bk.bookingReference} · {bk.roomNumber || 'Room Unit'} · {timeWindow}
                          </p>
                          <h3 className="text-base font-bold text-[#111827]">{bk.propertyTitle}</h3>
                        </div>
                        <span className="font-bold text-[#16A34A]">{bk.status}</span>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid sm:grid-cols-2 gap-2">
                        <p>
                          Student: <strong>{bk.inspectionContact?.fullName || bk.studentName}</strong>
                        </p>
                        <p>
                          Phone: <strong className="font-mono">{studentPhone || 'Not provided'}</strong>
                        </p>
                        <p>
                          Direct Rent Transfer:{' '}
                          <strong className="uppercase">
                            {bk.landlordPaymentReport?.verificationStatus.replace(/_/g, ' ') || 'Awaiting Transfer'}
                          </strong>
                        </p>
                        <p>
                          Your 40% Share:{' '}
                          <strong className="font-mono text-[#16A34A]">
                            {formatNairaFromKobo(bk.breakdown.agentEarningsKobo)}
                          </strong>
                        </p>
                      </div>

                      {(studentPhone || studentWa) && (
                        <div className="flex flex-wrap gap-2.5">
                          {studentPhone && (
                            <a
                              href={`tel:${studentPhone}`}
                              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                            >
                              <PhoneCall className="w-4 h-4" />
                              <span>Call Student</span>
                            </a>
                          )}
                          {studentWa && (
                            <a
                              href={buildAgentWhatsAppLink({
                                phone: studentWa,
                                studentName: bk.inspectionContact?.fullName || bk.studentName,
                                lodgeTitle: bk.propertyTitle,
                                bookingReference: bk.bookingReference,
                                inspectionDate: bk.inspectionDate,
                                inspectionTime: timeWindow,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 bg-white border border-green-300 text-[#15803D] hover:bg-green-50 font-bold rounded-xl"
                            >
                              <MessageCircle className="w-4 h-4" />
                              <span>WhatsApp Student</span>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: MY EARNINGS */}
        {tab === 'earnings' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  My Earnings (40% of {settings.agentCommissionPct}% Agent Fee · Released After 48h Hold)
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Pending 48-hour hold balances clear into Available Balance once confirmed or 48 hours pass without a refund claim.
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div className="border border-amber-200 bg-amber-50/50 rounded-2xl p-4">
                  <p className="text-xs font-semibold text-amber-900">
                    Pending (48-Hour Hold)
                  </p>
                  <p className="text-xl font-mono font-bold text-amber-900 tabular-nums mt-1">
                    {formatNairaFromKobo(earningsStats.pending48hHoldKobo)}
                  </p>
                </div>
                <div className="border border-green-200 bg-green-50/60 rounded-2xl p-4">
                  <p className="text-xs font-semibold text-[#15803D]">
                    Available Balance (Settled 40%)
                  </p>
                  <p className="text-xl font-mono font-bold text-[#16A34A] tabular-nums mt-1">
                    {formatNairaFromKobo(earningsStats.availableBalanceKobo)}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Total Earned (Excl. Refunds)</p>
                  <p className="text-xl font-mono font-bold text-[#111827] tabular-nums mt-1">
                    {formatNairaFromKobo(earningsStats.totalEarnedKobo)}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  <span>Successful Transfers</span>
                </h3>
                {myAgentTransfers.filter((s) => s.status === 'successful').length === 0 ? (
                  <p className="text-xs text-slate-500">No completed transfers yet.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {myAgentTransfers
                      .filter((s) => s.status === 'successful')
                      .map((s) => (
                        <div
                          key={s.settlementId}
                          className="border border-slate-200 rounded-xl p-3 flex items-center justify-between"
                        >
                          <div>
                            <p className="font-mono font-semibold text-[#111827]">
                              {s.bookingReference}
                            </p>
                            <p className="text-slate-500">
                              Ref: {s.transferCode || s.settlementId} · {s.updatedAt.slice(0, 10)}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-[#16A34A]">
                            {formatNairaFromKobo(s.amountKobo)}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <span>Frozen / Failed Transfers</span>
                </h3>
                {myAgentTransfers.filter((s) => s.status === 'failed').length === 0 &&
                earningsStats.refundFrozenKobo === 0 ? (
                  <p className="text-xs text-slate-500">No failed or dispute-frozen payouts.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {earningsStats.refundFrozenKobo > 0 && (
                      <div className="border border-amber-200 bg-amber-50 rounded-xl p-3">
                        Dispute Frozen Amount: {formatNairaFromKobo(earningsStats.refundFrozenKobo)}
                      </div>
                    )}
                    {myAgentTransfers
                      .filter((s) => s.status === 'failed')
                      .map((s) => (
                        <div
                          key={s.settlementId}
                          className="border border-rose-200 bg-rose-50 rounded-xl p-3 flex items-center justify-between"
                        >
                          <span>{s.bookingReference}</span>
                          <span className="font-mono font-bold text-rose-900">
                            {formatNairaFromKobo(s.amountKobo)}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: PROFILE */}
        {tab === 'profile' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                {agentProfile.profilePhotoUrl && (
                  <img
                    src={agentProfile.profilePhotoUrl}
                    alt={agentProfile.fullName}
                    className="w-12 h-12 rounded-full object-cover border border-slate-200"
                  />
                )}
                <div>
                  <h2 className="text-lg font-display font-bold text-[#111827]">
                    Agent KYC &amp; Payout Profile
                  </h2>
                  <p className="text-xs text-slate-500">
                    Status: {agentProfile.status} · Operating Area: {agentProfile.operatingArea}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={logoutUser}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>
            </div>
            <dl className="grid sm:grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Full Name</dt>
                <dd className="font-semibold text-[#111827]">{agentProfile.fullName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">NIN Verification Ref</dt>
                <dd className="font-mono text-[#111827]">••••••{agentProfile.ninLast4 || '0000'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Phone &amp; WhatsApp</dt>
                <dd className="font-mono text-slate-800">
                  {agentProfile.phone} / {agentProfile.whatsappNumber || agentProfile.phone}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Email</dt>
                <dd className="text-slate-800">{agentProfile.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Settlement Bank Account</dt>
                <dd className="font-mono text-[#111827]">
                  {agentProfile.bankName} · {agentProfile.accountNumber} ({agentProfile.accountName})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Emergency Contact</dt>
                <dd className="text-slate-800">{agentProfile.emergencyContact}</dd>
              </div>
            </dl>
          </div>
        )}

        {tab === 'support' && (
          <MySupportRequestsPanel
            title="Agent Support & Operations Requests"
            subtitle="Get help with lodge KYC, 5-bucket media uploads, SUG approval review, or locked landlord bank changes."
          />
        )}
      </div>

      {/* Add Room Unit Modal */}
      {roomDraftPropId && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddRoomUnit}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200"
          >
            <h3 className="text-lg font-display font-bold text-[#111827]">Add Room Unit</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Room Number</label>
                <input
                  required
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Floor</label>
                <input
                  required
                  value={roomFloor}
                  onChange={(e) => setRoomFloor(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Room Type</label>
                <select
                  value={roomType}
                  onChange={(e) => setRoomType(e.target.value as PropertyCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  {ROOM_TYPE_OPTIONS.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Annual Rent (₦)
                </label>
                <input
                  type="number"
                  required
                  min={10000}
                  value={roomRentNaira}
                  onChange={(e) => setRoomRentNaira(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRoomDraftPropId(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#16A34A] rounded-xl"
              >
                Save Room Unit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Request Landlord Bank Change Modal */}
      {bankChangeTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleBankChangeSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200"
          >
            <h3 className="text-lg font-display font-bold text-[#111827]">
              Request Bank Change — {bankChangeTarget.fullName}
            </h3>
            <p className="text-xs text-slate-600">
              Current locked account: {bankChangeTarget.bankName} ({bankChangeTarget.accountNumber}). Direct overwrite is disabled; Super Admin must approve this change.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">New Bank Name</label>
              <input
                required
                value={bcBankName}
                onChange={(e) => setBcBankName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New NUBAN (10 Digits)
                </label>
                <input
                  required
                  maxLength={10}
                  value={bcAcctNum}
                  onChange={(e) => setBcAcctNum(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Account Name
                </label>
                <input
                  required
                  value={bcAcctName}
                  onChange={(e) => setBcAcctName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reason for Change
              </label>
              <textarea
                required
                rows={2}
                value={bcReason}
                onChange={(e) => setBcReason(e.target.value)}
                placeholder="Explain why landlord requested a bank update..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBankChangeTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#16A34A] rounded-xl"
              >
                Submit for Admin Approval
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
