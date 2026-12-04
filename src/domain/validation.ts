import { ALLOWED_AGENT_FEES_NAIRA } from './types.ts';
import type {
  InspectionTimeSlot,
  LandlordConfirmationTokenRecord,
  PaymentEventLog,
} from './types.ts';

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
export const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VIDEO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export const INSPECTION_TIME_SLOTS: InspectionTimeSlot[] = [
  'Morning: 9am–12pm',
  'Afternoon: 12pm–4pm',
  'Evening: 4pm–6pm',
];

export const MANDATORY_BOOKING_POLICY_TEXT =
  'Step 1: Pay ONLY Platform Charges (10% Agent Fee + ₦3,000 Inspection Fee) online to lock your selected room for 30 minutes. Step 2: Verified Landlord Bank Details unlock immediately so you transfer your Annual Rent DIRECTLY to the landlord’s verified bank account and submit your transfer reference. Never pay rent to an agent.';

export const RENT_PROTECTION_BANNER_TEXT =
  'Direct Online Booking: Pay platform charges online, unlock verified landlord bank details, and pay annual rent directly to the landlord.';

export function validateMediaUpload(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; kind?: 'image' | 'video'; error?: string } {
  const mime = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ALLOWED_IMAGE_MIME_TYPES.includes(mime) || ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      return { valid: false, error: `${file.name} exceeds 5 MB image limit.` };
    }
    return { valid: true, kind: 'image' };
  }

  if (ALLOWED_VIDEO_MIME_TYPES.includes(mime) || ['mp4', 'mov', 'webm'].includes(ext)) {
    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      return { valid: false, error: `${file.name} exceeds 25 MB video limit.` };
    }
    return { valid: true, kind: 'video' };
  }

  return {
    valid: false,
    error: `Unsupported file type for ${file.name}. Allowed formats: JPG, JPEG, PNG, WebP, MP4, MOV, WebM.`,
  };
}

export function validateAllowedAgentFeeNaira(agentFeeNaira: number): {
  valid: boolean;
  error?: string;
} {
  if (!ALLOWED_AGENT_FEES_NAIRA.includes(agentFeeNaira as (typeof ALLOWED_AGENT_FEES_NAIRA)[number])) {
    return {
      valid: false,
      error: 'Agent fee must be a valid tier (₦5,000 – ₦40,000) or 10% of annual rent.',
    };
  }
  return { valid: true };
}

export function validateNubanAccountNumber(accountNumber: string): {
  valid: boolean;
  error?: string;
} {
  const digits = accountNumber.replace(/\s+/g, '');
  if (!/^\d{10}$/.test(digits)) {
    return { valid: false, error: 'Nigerian bank NUBAN account number must be exactly 10 digits.' };
  }
  return { valid: true };
}

export function normalizeNigerianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234') && digits.length >= 13) return `+${digits}`;
  if (digits.startsWith('0') && digits.length >= 11) return `+234${digits.slice(1)}`;
  if (digits.length === 10) return `+234${digits}`;
  return `+${digits}`;
}

export function validateAgentCommissionWithinLimit(
  yearlyRentKobo: number,
  agentCommissionKobo: number,
  maxCommissionPctOfRent: number
): { valid: boolean; maxAllowedKobo: number; error?: string } {
  const maxAllowedKobo = Math.round((yearlyRentKobo * maxCommissionPctOfRent) / 100);
  if (agentCommissionKobo < 0) {
    return { valid: false, maxAllowedKobo, error: 'Agent fee cannot be negative.' };
  }
  if (agentCommissionKobo > maxAllowedKobo && maxCommissionPctOfRent > 0) {
    return {
      valid: false,
      maxAllowedKobo,
      error: `Agent Fee cannot exceed ${maxCommissionPctOfRent}% of annual rent.`,
    };
  }
  return { valid: true, maxAllowedKobo };
}

/**
 * Detects suspicious external payment links or rent-collection wording inside lodge descriptions.
 */
export function detectSuspiciousListingDescription(description: string): {
  flagged: boolean;
  reason?: string;
} {
  const text = description.toLowerCase();
  const patterns: { regex: RegExp; label: string }[] = [
    { regex: /https?:\/\/|www\./i, label: 'Contains external URL or payment link' },
    { regex: /paystack\.com|flutterwave|monnify|opayweb|bit\.ly|tinyurl/i, label: 'Contains third-party payment or shortened link' },
    { regex: /\b(pay\s+(your\s+)?rent\s+(to|via|through)\s+(me|agent)|send\s+rent\s+to\s+agent|transfer\s+rent\s+to\s+my\s+account|collect\s+rent\s+directly)\b/i, label: 'Instructs student to pay rent to agent' },
    { regex: /\b(account\s*number|acct\s*no|pay\s+into\s+account)\b/i, label: 'Includes direct bank account payment instruction' },
  ];

  for (const p of patterns) {
    if (p.regex.test(text)) {
      return { flagged: true, reason: p.label };
    }
  }
  return { flagged: false };
}

export function generateBookingReference(sequenceNumber: number, date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const seq = String(sequenceNumber).padStart(4, '0');
  return `ABSU-LS-${y}${m}${d}-${seq}`;
}

export function validateSingleUseLandlordToken(
  tokenRecord: LandlordConfirmationTokenRecord | undefined,
  now: Date = new Date()
): { valid: boolean; reason?: string } {
  if (!tokenRecord) {
    return { valid: false, reason: 'Confirmation token does not exist.' };
  }
  if (tokenRecord.usedAt) {
    return { valid: false, reason: 'This single-use landlord confirmation link has already been consumed.' };
  }
  if (new Date(tokenRecord.expiresAt).getTime() <= now.getTime()) {
    return { valid: false, reason: 'This landlord confirmation link has expired.' };
  }
  return { valid: true };
}

export function processIdempotentWebhook(
  existingEvents: PaymentEventLog[],
  incomingWebhook: {
    webhookId: string;
    bookingReference: string;
    eventType: PaymentEventLog['eventType'];
    amountKobo: number;
    signatureHeader: string;
    expectedSignature: string;
  }
): { accepted: boolean; duplicate: boolean; logEntry: PaymentEventLog } {
  const now = new Date().toISOString();
  const signatureValid =
    Boolean(incomingWebhook.signatureHeader) &&
    incomingWebhook.signatureHeader === incomingWebhook.expectedSignature;

  if (!signatureValid) {
    return {
      accepted: false,
      duplicate: false,
      logEntry: {
        eventId: `evt_${Date.now()}`,
        webhookId: incomingWebhook.webhookId,
        bookingReference: incomingWebhook.bookingReference,
        eventType: incomingWebhook.eventType,
        amountKobo: incomingWebhook.amountKobo,
        signatureValid: false,
        duplicateIgnored: false,
        status: 'rejected_signature',
        createdAt: now,
      },
    };
  }

  const alreadyProcessed = existingEvents.some(
    (evt) => evt.webhookId === incomingWebhook.webhookId && evt.status === 'processed'
  );

  if (alreadyProcessed) {
    return {
      accepted: true,
      duplicate: true,
      logEntry: {
        eventId: `evt_${Date.now()}_dup`,
        webhookId: incomingWebhook.webhookId,
        bookingReference: incomingWebhook.bookingReference,
        eventType: incomingWebhook.eventType,
        amountKobo: incomingWebhook.amountKobo,
        signatureValid: true,
        duplicateIgnored: true,
        status: 'ignored_duplicate',
        createdAt: now,
      },
    };
  }

  return {
    accepted: true,
    duplicate: false,
    logEntry: {
      eventId: `evt_${Date.now()}`,
      webhookId: incomingWebhook.webhookId,
      bookingReference: incomingWebhook.bookingReference,
      eventType: incomingWebhook.eventType,
      amountKobo: incomingWebhook.amountKobo,
      signatureValid: true,
      duplicateIgnored: false,
      status: 'processed',
      createdAt: now,
    },
  };
}

export function validateInspectionContact(input: {
  fullName: string;
  phoneNumber: string;
  whatsappOrAltPhone?: string;
  preferredDate?: string;
  preferredTimeSlot: string;
  campusMeetupPoint?: string;
}): { valid: boolean; error?: string } {
  if (!input.fullName.trim() || input.fullName.trim().length < 2) {
    return { valid: false, error: 'Please provide your full contact name for the inspection.' };
  }
  const digits = input.phoneNumber.replace(/\D/g, '');
  if (digits.length < 7) {
    return { valid: false, error: 'Please provide a valid phone number so the agent can call you.' };
  }
  const waDigits = (input.whatsappOrAltPhone || '').replace(/\D/g, '');
  if (waDigits.length < 7) {
    return { valid: false, error: 'Please provide a valid WhatsApp number for inspection coordination.' };
  }
  if (input.preferredDate) {
    const today = new Date().toISOString().slice(0, 10);
    if (input.preferredDate < today) {
      return { valid: false, error: 'Inspection date cannot be earlier than today.' };
    }
  }
  if (!input.preferredTimeSlot.trim()) {
    return { valid: false, error: 'Please select a preferred inspection time window.' };
  }
  return { valid: true };
}

export function validateLodgeMediaRequirements(
  media: { type: 'image' | 'video'; category?: string }[]
): { valid: boolean; imageCount: number; videoCount: number; error?: string } {
  const imageCount = media.filter((m) => m.type === 'image').length;
  const videoCount = media.filter((m) => m.type === 'video').length;

  if (imageCount < 3 || imageCount > 12) {
    return {
      valid: false,
      imageCount,
      videoCount,
      error: `Please upload at least 3 lodge/room photos (max 12; currently ${imageCount} uploaded).`,
    };
  }
  if (videoCount > 2) {
    return {
      valid: false,
      imageCount,
      videoCount,
      error: `Maximum 2 walkthrough/road videos allowed (currently ${videoCount} uploaded).`,
    };
  }
  return { valid: true, imageCount, videoCount };
}

export function isInspectionConfirmationEligible(
  inspectionDate: string,
  inspectionTimeSlot?: string,
  now: Date = new Date()
): { eligible: boolean; unlocksAtLabel: string } {
  if (!inspectionDate) return { eligible: true, unlocksAtLabel: 'Now' };

  let startHour = 9;
  if (inspectionTimeSlot?.includes('12pm') || inspectionTimeSlot?.includes('Afternoon')) {
    startHour = 12;
  } else if (inspectionTimeSlot?.includes('4pm') || inspectionTimeSlot?.includes('Evening')) {
    startHour = 16;
  }

  const [y, m, d] = inspectionDate.split('-').map(Number);
  if (!y || !m || !d) return { eligible: true, unlocksAtLabel: inspectionDate };
  const unlockLocal = new Date(y, m - 1, d, startHour, 0, 0, 0);
  const eligible = now.getTime() >= unlockLocal.getTime();
  return {
    eligible,
    unlocksAtLabel: `${inspectionDate} at ${startHour > 12 ? `${startHour - 12}:00 PM` : `${startHour}:00 AM`}`,
  };
}

export function buildAgentWhatsAppLink(params: {
  phone: string;
  studentName: string;
  lodgeTitle: string;
  bookingReference: string;
  inspectionDate: string;
  inspectionTime: string;
}): string {
  const cleaned = params.phone.replace(/\D/g, '');
  const intl = cleaned.startsWith('0') ? `234${cleaned.slice(1)}` : cleaned.startsWith('234') ? cleaned : `234${cleaned}`;
  const text = `Hello ${params.studentName}, this is your verified ABSU LodgeSafe agent regarding your booking (${params.bookingReference}) for ${params.lodgeTitle} on ${params.inspectionDate} (${params.inspectionTime}).`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function buildStudentToAgentWhatsAppLink(params: {
  agentPhone: string;
  agentName: string;
  lodgeTitle: string;
  bookingReference: string;
  inspectionDate: string;
}): string {
  const cleaned = params.agentPhone.replace(/\D/g, '');
  const intl = cleaned.startsWith('0') ? `234${cleaned.slice(1)}` : cleaned.startsWith('234') ? cleaned : `234${cleaned}`;
  const text = `Hello ${params.agentName}, I booked via ABSU LodgeSafe (${params.bookingReference}) for ${params.lodgeTitle} (${params.inspectionDate}).`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function buildGoogleMapsDirectionsUrl(params: {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode?: 'walking' | 'driving';
}): string {
  const mode = params.travelMode === 'walking' ? 'walking' : 'driving';
  return `https://www.google.com/maps/dir/?api=1&origin=${params.originLat},${params.originLng}&destination=${params.destLat},${params.destLng}&travelmode=${mode}`;
}

export function validateEmailAddress(email: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Email address is required.' };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(normalized)) {
    return { valid: false, normalized, error: 'Please enter a valid email address.' };
  }
  return { valid: true, normalized };
}

export function validateNigerianWhatsApp(input: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'WhatsApp number is required.' };
  }
  const digits = trimmed.replace(/\D/g, '');

  // Local Nigerian format: 070..., 080..., 081..., 090..., 091... (11 digits)
  if (/^0[789][01]\d{8}$/.test(digits)) {
    return { valid: true, normalized: `+234${digits.slice(1)}` };
  }
  // International Nigerian format: 23470..., 23480..., 23481..., 23490..., 23491... (13 digits)
  if (/^234[789][01]\d{8}$/.test(digits)) {
    return { valid: true, normalized: `+${digits}` };
  }
  // 10-digit without leading zero: 70..., 80..., 81..., 90..., 91...
  if (/^[789][01]\d{8}$/.test(digits)) {
    return { valid: true, normalized: `+234${digits}` };
  }

  return {
    valid: false,
    normalized: '',
    error: 'Enter a valid Nigerian WhatsApp number (e.g. 0803 123 4567 or +234 803 123 4567).',
  };
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  score: 'weak' | 'fair' | 'strong';
  error?: string;
} {
  if (!password || password.length < 8) {
    return {
      valid: false,
      score: 'weak',
      error: 'Password must be at least 8 characters long.',
    };
  }
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigit = /\d/.test(password);
  if (!hasLetter || !hasDigit) {
    return {
      valid: false,
      score: 'weak',
      error: 'Password must include both letters and at least one number.',
    };
  }
  const hasUpperAndLower = /[A-Z]/.test(password) && /[a-z]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const score = password.length >= 10 && (hasUpperAndLower || hasSymbol) ? 'strong' : 'fair';
  return { valid: true, score };
}

export function validatePasswordsMatch(password: string, confirmPassword: string): {
  valid: boolean;
  error?: string;
} {
  if (!confirmPassword) {
    return { valid: false, error: 'Please confirm your password.' };
  }
  if (password !== confirmPassword) {
    return { valid: false, error: 'Passwords do not match.' };
  }
  return { valid: true };
}

export function validateStudentRegistrationInput(input: {
  fullName: string;
  email: string;
  whatsappNumber: string;
  password: string;
  confirmPassword: string;
}): {
  valid: boolean;
  normalizedEmail?: string;
  normalizedWhatsapp?: string;
  error?: string;
} {
  if (!input.fullName.trim() || input.fullName.trim().length < 2) {
    return { valid: false, error: 'Full Name is required (minimum 2 characters).' };
  }
  const emailCheck = validateEmailAddress(input.email);
  if (!emailCheck.valid) return { valid: false, error: emailCheck.error };

  const waCheck = validateNigerianWhatsApp(input.whatsappNumber);
  if (!waCheck.valid) return { valid: false, error: waCheck.error };

  const pwCheck = validatePasswordStrength(input.password);
  if (!pwCheck.valid) return { valid: false, error: pwCheck.error };

  const matchCheck = validatePasswordsMatch(input.password, input.confirmPassword);
  if (!matchCheck.valid) return { valid: false, error: matchCheck.error };

  return {
    valid: true,
    normalizedEmail: emailCheck.normalized,
    normalizedWhatsapp: waCheck.normalized,
  };
}

export function canRoleInviteAgents(role?: string | null): boolean {
  return (
    role === 'sug_admin' ||
    role === 'sug_president' ||
    role === 'super_admin' ||
    role === 'tech_admin' ||
    role === 'tech_manager'
  );
}

export function findDuplicateActiveInvitation(
  invitations: { email: string; status: string }[],
  candidateEmail: string
): { duplicate: boolean; existingStatus?: string } {
  const normalized = candidateEmail.trim().toLowerCase();
  const match = invitations.find(
    (inv) =>
      inv.email.trim().toLowerCase() === normalized &&
      (inv.status === 'pending' || inv.status === 'accepted' || inv.status === 'suspended')
  );
  if (match) {
    return { duplicate: true, existingStatus: match.status };
  }
  return { duplicate: false };
}

export function canRoleInviteSugAdmins(role?: string | null, isActive = true): boolean {
  if (!isActive) return false;
  return role === 'super_admin' || role === 'tech_admin' || role === 'tech_manager';
}

export function canRoleInviteTechAdmins(role?: string | null, isActive = true): boolean {
  if (!isActive) return false;
  return role === 'super_admin' || role === 'tech_admin' || role === 'tech_manager';
}

export function canRoleManageAdminAccount(params: {
  actorRole?: string | null;
  actorUid?: string | null;
  actorActive?: boolean;
  targetUid?: string | null;
}): { allowed: boolean; reason?: string } {
  if (params.actorActive === false) {
    return { allowed: false, reason: 'Disabled accounts cannot manage administrative access.' };
  }
  if (!canRoleInviteSugAdmins(params.actorRole, true)) {
    return {
      allowed: false,
      reason: 'Only an active Technician / Super Admin can manage SUG or Technician accounts.',
    };
  }
  if (params.actorUid && params.targetUid && params.actorUid === params.targetUid) {
    return { allowed: false, reason: 'You cannot disable or revoke your own active Technician account.' };
  }
  return { allowed: true };
}

export function validateAdminInvitationInput(input: {
  fullName: string;
  email: string;
  whatsappNumber: string;
  officeTitle: string;
  targetRole: string;
  allowedRoles: ('sug_admin' | 'sug_president' | 'tech_admin')[];
}): {
  valid: boolean;
  normalizedEmail?: string;
  normalizedWhatsapp?: string;
  error?: string;
} {
  if (!input.fullName.trim() || input.fullName.trim().length < 2) {
    return { valid: false, error: 'Full Name is required (minimum 2 characters).' };
  }
  const emailCheck = validateEmailAddress(input.email);
  if (!emailCheck.valid) return { valid: false, error: emailCheck.error };

  const waCheck = validateNigerianWhatsApp(input.whatsappNumber);
  if (!waCheck.valid) return { valid: false, error: waCheck.error };

  if (!input.officeTitle.trim() || input.officeTitle.trim().length < 2) {
    return { valid: false, error: 'Office Title is required.' };
  }
  if (
    !input.allowedRoles.includes(
      input.targetRole as 'sug_admin' | 'sug_president' | 'tech_admin'
    )
  ) {
    return { valid: false, error: 'Selected role is not permitted for this invitation flow.' };
  }
  return {
    valid: true,
    normalizedEmail: emailCheck.normalized,
    normalizedWhatsapp: waCheck.normalized,
  };
}

export function findDuplicateActiveAdminInvitation(
  invitations: { email: string; status: string; targetRole: string; accountActive?: boolean }[],
  candidateEmail: string,
  targetRole: 'sug_admin' | 'sug_president' | 'tech_admin'
): { duplicate: boolean; reason?: string } {
  const emailDup = findDuplicateActiveInvitation(invitations, candidateEmail);
  if (emailDup.duplicate) {
    return {
      duplicate: true,
      reason: `An active or ${emailDup.existingStatus} invitation already exists for ${candidateEmail.trim().toLowerCase()}.`,
    };
  }
  if (targetRole === 'sug_president') {
    const activePresident = invitations.find(
      (i) =>
        i.targetRole === 'sug_president' &&
        (i.status === 'pending' || i.status === 'accepted') &&
        i.accountActive !== false
    );
    if (activePresident) {
      return {
        duplicate: true,
        reason: `An active or pending SUG President already exists (${activePresident.email}). Disable or revoke the current SUG President before inviting a replacement.`,
      };
    }
  }
  return { duplicate: false };
}

export function isInvitationExpired(expiresAtIso: string, nowMs = Date.now()): boolean {
  const ts = new Date(expiresAtIso).getTime();
  return Number.isFinite(ts) && ts <= nowMs;
}


