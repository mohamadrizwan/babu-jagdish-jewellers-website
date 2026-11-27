import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Gem,
  Instagram,
  Lock,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { JEWELLERY_OPTIONS } from '../data/jewelleryCatalog';
import { apiUrl } from '../lib/api';
import { appendLeadsToSheet, getFirebaseIdToken, getSheetsAccessToken } from '../lib/googleSheets';
import type { CampaignSettings, JewelleryOption, RegistrationEntry } from '../types';

interface RegistrationTicketProps {
  settings: CampaignSettings;
  qrSource: string;
  isAdmin: boolean;
  onRegistered: (entry: RegistrationEntry, totalEntries: number) => void;
}

const DEVICE_TOKEN_KEY = 'bjj_device_token_v1';
const SAVED_PASS_KEY = 'bjj_vivah_registered_pass_v1';

function getOrCreateDeviceToken(): string {
  try {
    const existing = localStorage.getItem(DEVICE_TOKEN_KEY);
    if (existing && existing.length >= 12) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev-${crypto.randomUUID()}`
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_TOKEN_KEY, created);
    return created;
  } catch {
    return `dev-ephemeral-${Date.now()}`;
  }
}

export default function RegistrationTicket({
  settings,
  qrSource,
  isAdmin,
  onRegistered,
}: RegistrationTicketProps) {
  const [deviceToken] = useState<string>(() => getOrCreateDeviceToken());
  const [lockedPass, setLockedPass] = useState<RegistrationEntry | null>(null);
  const [checkingLock, setCheckingLock] = useState(true);
  const [ownerTestMode, setOwnerTestMode] = useState(false);

  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [address, setAddress] = useState('');
  const [favoriteJewellery, setFavoriteJewellery] = useState<JewelleryOption>(
    'Solitaire Diamond Ring'
  );
  const [weddingMonth, setWeddingMonth] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sheetSyncNote, setSheetSyncNote] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!isAdmin) {
      setOwnerTestMode(false);
    }
  }, [isAdmin]);

  // Verify on load whether this device already registered (one-time registration guarantee)
  useEffect(() => {
    let active = true;
    const verifyDevice = async () => {
      try {
        const res = await fetch(
          apiUrl(`/api/registrations/check?deviceToken=${encodeURIComponent(deviceToken)}`)
        );
        if (res.ok) {
          const data = await res.json();
          if (active && data.registered && data.entry) {
            setLockedPass(data.entry);
            try {
              localStorage.setItem(SAVED_PASS_KEY, JSON.stringify(data.entry));
            } catch {
              // ignore storage quota errors
            }
            setCheckingLock(false);
            return;
          }
        }
      } catch {
        // Fallback to local saved pass if offline
      }

      if (active) {
        try {
          const cached = localStorage.getItem(SAVED_PASS_KEY);
          if (cached) {
            const parsed = JSON.parse(cached) as RegistrationEntry;
            if (parsed?.ticketCode) {
              setLockedPass(parsed);
            }
          }
        } catch {
          // ignore
        }
        setCheckingLock(false);
      }
    };

    verifyDevice();
    return () => {
      active = false;
    };
  }, [deviceToken]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSheetSyncNote(null);

    const cleanedDigits = contact.replace(/\D/g, '');
    const tenDigits = cleanedDigits.length >= 10 ? cleanedDigits.slice(-10) : cleanedDigits;
    if (name.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(tenDigits)) {
      setErrorMsg('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (address.trim().length < 4) {
      setErrorMsg('Please enter your city or full address.');
      return;
    }

    setSubmitting(true);
    try {
      const useOwnerBypass = isAdmin && ownerTestMode;
      const adminToken = useOwnerBypass ? await getFirebaseIdToken() : null;

      const res = await fetch(apiUrl('/api/registrations'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(useOwnerBypass && adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
        },
        body: JSON.stringify({
          name: name.trim(),
          contact: tenDigits,
          address: address.trim(),
          favoriteJewellery,
          weddingMonth,
          source: qrSource || 'qr-direct',
          deviceToken,
          ownerTestBypass: Boolean(useOwnerBypass && adminToken),
        }),
      });

      const data = await res.json();

      if (res.status === 409 && data.existingEntry) {
        setLockedPass(data.existingEntry);
        try {
          localStorage.setItem(SAVED_PASS_KEY, JSON.stringify(data.existingEntry));
        } catch {
          // ignore
        }
        setErrorMsg(
          data.error ||
            'Aapka registration pehle se darj hai. Ek vyakti / number se sirf ek hi entry valid hai.'
        );
        return;
      }

      if (!res.ok) {
        setErrorMsg(data.error || 'Could not complete registration. Please check your details.');
        return;
      }

      const entry = data.entry as RegistrationEntry;
      setLockedPass(entry);
      if (!useOwnerBypass) {
        try {
          localStorage.setItem(SAVED_PASS_KEY, JSON.stringify(entry));
        } catch {
          // ignore
        }
      }

      // If Google Sheets is currently connected in this session, sync immediately
      const accessToken = getSheetsAccessToken();
      if (accessToken && settings.spreadsheetId && settings.sheetTabName) {
        try {
          await appendLeadsToSheet(
            accessToken,
            settings.spreadsheetId,
            settings.sheetTabName,
            [entry]
          );
          const idToken = await getFirebaseIdToken();
          await fetch(apiUrl('/api/admin/mark-synced'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({ ids: [entry.id] }),
          });
          entry.sheetSynced = true;
          setSheetSyncNote('Saved automatically to Babu Jagdish Jewellers Google Sheet.');
        } catch {
          setSheetSyncNote('Pass locked & queued for Google Sheets sync.');
        }
      }

      onRegistered(entry, data.totalEntries || 1);
    } catch {
      setErrorMsg('Network issue while saving your entry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyTicket = () => {
    if (!lockedPass) return;
    navigator.clipboard?.writeText(lockedPass.ticketCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const formattedDrawDate = (() => {
    try {
      return new Date(settings.drawDate).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return settings.drawDate;
    }
  })();

  return (
    <section
      id="register"
      className="relative bg-[#0b2f20] py-16 sm:py-24 px-4 sm:px-8 border-t border-[#e5c579]/20"
    >
      <div className="max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
          <p className="text-xs sm:text-sm font-medium text-[#e5c579] tracking-wide">
            Vivah Utsav Official Entry · 1 Registration Per Person
          </p>
          <h2 className="mt-2 font-display text-3xl sm:text-5xl font-semibold text-[#fbf8f3] text-balance">
            Register for the Solitaire Diamond Ring Draw
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#cfeee0]/85 leading-relaxed">
            Apni details ek baar bharein aur apna official Vivah Utsav Ticket paayein. Ek mobile
            number aur device se sirf ek hi registration valid hogi.
          </p>
        </div>

        {/* Punched Paper / Ivory Ticket Card (nodding to reference punched ticket) */}
        <div className="relative bg-[#fbf8f3] text-[#0d1511] rounded-xl shadow-[0_30px_80px_rgba(0,0,0,0.45)] border border-[#e5c579]/60 p-6 sm:p-10 md:p-12 overflow-hidden">
          {/* Four corner punch holes in deep emerald */}
          <span
            aria-hidden="true"
            className="hidden sm:block absolute top-4 left-4 w-5 h-5 rounded-full bg-[#0b2f20] shadow-inner"
          />
          <span
            aria-hidden="true"
            className="hidden sm:block absolute top-4 right-4 w-5 h-5 rounded-full bg-[#0b2f20] shadow-inner"
          />
          <span
            aria-hidden="true"
            className="hidden sm:block absolute bottom-4 left-4 w-5 h-5 rounded-full bg-[#0b2f20] shadow-inner"
          />
          <span
            aria-hidden="true"
            className="hidden sm:block absolute bottom-4 right-4 w-5 h-5 rounded-full bg-[#0b2f20] shadow-inner"
          />

          {isAdmin && (
            <div className="mb-6 rounded-lg border border-[#c89d47]/60 bg-[#f3ede2] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#0b2f20]">
                  Owner Testing Mode · Signed in as Store Admin
                </p>
                <p className="text-[11px] text-[#4a5750] mt-0.5">
                  Customers ko publish hone ke baad sirf 1 entry allowed hogi. Owner test mode on
                  karke aap jitni chahein test entries kar sakte hain.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOwnerTestMode((prev) => !prev);
                    setErrorMsg(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                    ownerTestMode
                      ? 'bg-[#0b2f20] text-[#e5c579] border-[#0b2f20]'
                      : 'bg-white text-[#0b2f20] border-[#0d1511]/20 hover:border-[#c89d47]'
                  }`}
                >
                  {ownerTestMode ? 'Multi-Entry Test: ON' : 'Enable Multi-Entry Test'}
                </button>
                {lockedPass && (
                  <button
                    type="button"
                    onClick={() => {
                      setOwnerTestMode(true);
                      setLockedPass(null);
                      setErrorMsg(null);
                      setSheetSyncNote(null);
                      setName('');
                      setContact('');
                      setAddress('');
                      try {
                        localStorage.removeItem(SAVED_PASS_KEY);
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#e5c579] hover:bg-[#f0d693] text-[#061d14] rounded-md cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Test Another Entry</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {checkingLock ? (
            <div className="py-14 text-center text-sm text-[#4a5750]">
              Verifying registration eligibility...
            </div>
          ) : lockedPass ? (
            /* LOCKED / CONFIRMED ONE-TIME PASS VIEW */
            <div className="max-w-2xl mx-auto py-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#0d1511]/15 pb-6">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#1a5a40]">
                    <CheckCircle2 className="w-4 h-4 text-[#1a5a40]" />
                    <span>Single Entry Verified · Locked for Fair Draw</span>
                  </div>
                  <h3 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-[#0b2f20]">
                    Vivah Utsav Golden Pass
                  </h3>
                </div>
                <div className="bg-[#0b2f20] text-[#fbf8f3] px-4 py-3 rounded-lg border border-[#c89d47]/60 text-left sm:text-right">
                  <p className="text-[11px] text-[#e5c579] tracking-wide">OFFICIAL TICKET ID</p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="font-mono-num text-lg font-semibold tracking-tight">
                      {lockedPass.ticketCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyTicket}
                      aria-label="Copy ticket code"
                      className="text-[#e5c579] hover:text-white transition-colors cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div className="mt-5 flex items-start gap-3 rounded-lg border border-[#c89d47] bg-[#f3ede2] px-4 py-3 text-sm text-[#5e420b]">
                  <Lock className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="border-b border-dotted border-[#0d1511]/25 pb-3">
                  <p className="text-xs text-[#59665f]">Registered Customer</p>
                  <p className="mt-1 font-semibold text-[#0d1511]">{lockedPass.name}</p>
                </div>
                <div className="border-b border-dotted border-[#0d1511]/25 pb-3">
                  <p className="text-xs text-[#59665f]">Mobile Number</p>
                  <p className="mt-1 font-mono-num font-semibold text-[#0d1511]">
                    +91 {lockedPass.contact}
                  </p>
                </div>
                <div className="border-b border-dotted border-[#0d1511]/25 pb-3">
                  <p className="text-xs text-[#59665f]">Favorite Jewellery Choice</p>
                  <p className="mt-1 font-semibold text-[#0b2f20]">
                    {lockedPass.favoriteJewellery}
                  </p>
                </div>
                <div className="border-b border-dotted border-[#0d1511]/25 pb-3">
                  <p className="text-xs text-[#59665f]">Grand Draw Date</p>
                  <p className="mt-1 font-mono-num font-semibold text-[#0d1511]">
                    {formattedDrawDate}
                  </p>
                </div>
                <div className="sm:col-span-2 border-b border-dotted border-[#0d1511]/25 pb-3">
                  <p className="text-xs text-[#59665f]">Address</p>
                  <p className="mt-1 font-medium text-[#0d1511]">{lockedPass.address}</p>
                </div>
              </div>

              {sheetSyncNote && (
                <p className="mt-4 text-xs text-[#1a5a40] font-medium">{sheetSyncNote}</p>
              )}

              <div className="mt-6 rounded-lg bg-[#f3ede2] border border-[#0d1511]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#0b2f20]">
                    Showroom Walk-In Privilege
                  </p>
                  <p className="mt-0.5 text-xs text-[#4a5750]">
                    Babu Jagdish Jewellers showroom par apna Ticket ID{' '}
                    <span className="font-mono-num font-semibold text-[#0d1511]">
                      {lockedPass.ticketCode}
                    </span>{' '}
                    dikhakar free jewellery cleaning & Vivah Utsav bridal privilege paayein.
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[#0b2f20]">
                    <a
                      href="tel:+917307339339"
                      className="inline-flex items-center gap-1.5 hover:text-[#8c671c] transition-colors font-mono-num"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#8c671c]" />
                      <span>73073-39339</span>
                    </a>
                    <a
                      href="https://instagram.com/babujagdishjewellers"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 hover:text-[#8c671c] transition-colors"
                    >
                      <Instagram className="w-3.5 h-3.5 text-[#8c671c]" />
                      <span>@babujagdishjewellers</span>
                    </a>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#1a5a40] shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Entry Locked</span>
                </div>
              </div>
            </div>
          ) : (
            /* ONE-TIME REGISTRATION FORM */
            <form onSubmit={handleSubmit} className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#0d1511]/15 pb-5">
                <div>
                  <p className="text-xs font-semibold text-[#8c671c]">
                    Babu Jagdish Jewellers · Grand Draw Pass
                  </p>
                  <h3 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#0b2f20]">
                    Single-Entry Registration Form
                  </h3>
                </div>
                <div className="flex items-center gap-2 text-xs text-[#4a5750]">
                  <Lock className="w-3.5 h-3.5 text-[#1a5a40]" />
                  <span>Strict 1 entry per mobile & device</span>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-xs font-semibold text-[#0b2f20] mb-1.5"
                  >
                    Full Name *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#59665f] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g., Priya Sharma"
                      className="w-full h-11 pl-10 pr-4 rounded-lg border border-[#0d1511]/20 bg-white text-sm text-[#0d1511] placeholder:text-[#86918b] focus:outline-none focus:border-[#1a5a40] focus:ring-2 focus:ring-[#1a5a40]/20"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-contact"
                    className="block text-xs font-semibold text-[#0b2f20] mb-1.5"
                  >
                    Mobile Number (WhatsApp) *
                  </label>
                  <div className="relative flex">
                    <span className="inline-flex items-center px-3 rounded-l-lg border border-r-0 border-[#0d1511]/20 bg-[#f3ede2] font-mono-num text-xs font-semibold text-[#0b2f20]">
                      +91
                    </span>
                    <div className="relative flex-1">
                      <Phone className="w-4 h-4 text-[#59665f] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="reg-contact"
                        type="tel"
                        inputMode="numeric"
                        required
                        maxLength={14}
                        value={contact}
                        onChange={(e) => setContact(e.target.value)}
                        placeholder="98765 43210"
                        className="w-full h-11 pl-9 pr-4 rounded-r-lg border border-[#0d1511]/20 bg-white font-mono-num text-sm text-[#0d1511] placeholder:text-[#86918b] focus:outline-none focus:border-[#1a5a40] focus:ring-2 focus:ring-[#1a5a40]/20"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-address"
                    className="block text-xs font-semibold text-[#0b2f20] mb-1.5"
                  >
                    Address / City *
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-[#59665f] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-address"
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="House/Area, Locality, City"
                      className="w-full h-11 pl-10 pr-4 rounded-lg border border-[#0d1511]/20 bg-white text-sm text-[#0d1511] placeholder:text-[#86918b] focus:outline-none focus:border-[#1a5a40] focus:ring-2 focus:ring-[#1a5a40]/20"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-wedding"
                    className="block text-xs font-semibold text-[#0b2f20] mb-1.5"
                  >
                    Upcoming Wedding / Occasion (Optional)
                  </label>
                  <select
                    id="reg-wedding"
                    value={weddingMonth}
                    onChange={(e) => setWeddingMonth(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-[#0d1511]/20 bg-white text-sm text-[#0d1511] focus:outline-none focus:border-[#1a5a40] focus:ring-2 focus:ring-[#1a5a40]/20"
                  >
                    <option value="">Select if applicable (Optional)</option>
                    <option value="This Month">This Month</option>
                    <option value="Next 1–3 Months">Next 1–3 Months</option>
                    <option value="3–6 Months">3–6 Months</option>
                    <option value="Anniversary / Gifting">Anniversary / Gifting</option>
                    <option value="Just Exploring">Just Exploring</option>
                  </select>
                </div>
              </div>

              {/* Favorite Jewellery Selector */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#0b2f20]">
                    Select Your Favorite Jewellery *
                  </span>
                  <span className="text-xs text-[#59665f]">
                    Selected: <strong className="text-[#0b2f20]">{favoriteJewellery}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {JEWELLERY_OPTIONS.map((item) => {
                    const selected = favoriteJewellery === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setFavoriteJewellery(item.id)}
                        className={`group text-left rounded-lg border p-3 transition-all flex items-center gap-3 cursor-pointer ${
                          selected
                            ? 'border-[#0b2f20] bg-[#f3ede2] ring-2 ring-[#c89d47]/60'
                            : 'border-[#0d1511]/15 bg-white hover:border-[#c89d47]'
                        }`}
                      >
                        <div className="w-14 h-14 rounded overflow-hidden bg-[#0b2f20] shrink-0">
                          <img
                            src={item.image}
                            alt={item.id}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium text-[#8c671c] truncate">
                            {item.hindiTag}
                          </p>
                          <p className="text-sm font-semibold text-[#0d1511] leading-snug line-clamp-2">
                            {item.id}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[#0d1511]/10">
                <div className="text-xs text-[#4a5750] space-y-1">
                  <p>
                    Draw scheduled for{' '}
                    <span className="font-mono-num font-semibold text-[#0d1511]">
                      {formattedDrawDate}
                    </span>{' '}
                    · Entry automatically saved to Babu Jagdish Jewellers register.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#0b2f20] font-medium">
                    <a
                      href="tel:+917307339339"
                      className="inline-flex items-center gap-1 hover:text-[#8c671c] transition-colors font-mono-num"
                    >
                      <Phone className="w-3 h-3 text-[#8c671c]" />
                      <span>73073-39339</span>
                    </a>
                    <a
                      href="https://instagram.com/babujagdishjewellers"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 hover:text-[#8c671c] transition-colors"
                    >
                      <Instagram className="w-3 h-3 text-[#8c671c]" />
                      <span>@babujagdishjewellers</span>
                    </a>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 text-sm font-semibold text-[#fbf8f3] bg-[#0b2f20] hover:bg-[#11402c] disabled:opacity-60 rounded-lg shadow-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Gem className="w-4 h-4 text-[#e5c579]" />
                  <span>{submitting ? 'Locking Entry...' : 'Confirm & Enter Diamond Draw'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
