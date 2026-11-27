import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { User } from 'firebase/auth';
import {
  Award,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Gem,
  Instagram,
  LogOut,
  Phone,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import {
  JEWELLERY_OPTIONS,
  SHOWROOM_BANNER_IMAGE,
  VIVAH_GROWTH_PLAYBOOK,
} from '../data/jewelleryCatalog';
import { apiUrl } from '../lib/api';
import {
  appendLeadsToSheet,
  createVivahSpreadsheet,
  extractSpreadsheetId,
  getFirebaseIdToken,
  getSheetsAccessToken,
  getSpreadsheetInfo,
  initGoogleAuth,
  markWinnerInSheet,
  signInWithGoogleForSheets,
  signOutGoogle,
} from '../lib/googleSheets';
import type { CampaignSettings, RegistrationEntry } from '../types';

type StudioTab = 'qr' | 'sheets' | 'draw' | 'growth';

interface MerchantStudioProps {
  settings: CampaignSettings;
  onSettingsUpdated: (next: CampaignSettings) => void;
  onSwitchToCustomerView: (previewSource?: string) => void;
}

const QR_SOURCES = [
  { id: 'showroom-counter', label: 'Showroom Counter Standee' },
  { id: 'bridal-boutique', label: 'Bridal Boutique Partner' },
  { id: 'wedding-card', label: 'Wedding Invitation Insert' },
  { id: 'newspaper-hoarding', label: 'Newspaper & Hoarding Ad' },
  { id: 'instagram-reel', label: 'Instagram & WhatsApp Bio' },
];

export default function MerchantStudio({
  settings,
  onSettingsUpdated,
  onSwitchToCustomerView,
}: MerchantStudioProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('qr');
  const [registrations, setRegistrations] = useState<RegistrationEntry[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(true);

  // Google Sheets auth & state
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetMessage, setSheetMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [sheetIdInput, setSheetIdInput] = useState(settings.spreadsheetId || '');
  const [drawDateInput, setDrawDateInput] = useState(settings.drawDate || '2027-01-01');
  const [webhookInput, setWebhookInput] = useState(settings.webhookUrl || '');

  // QR studio state
  const [qrSource, setQrSource] = useState('showroom-counter');
  const [publicBaseUrl, setPublicBaseUrl] = useState(() => {
    if (typeof window === 'undefined') return '';
    return window.location.origin.replace('://ais-dev-', '://ais-pre-');
  });
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrSvg, setQrSvg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [posterNote, setPosterNote] = useState('Scan to Win a Certified Solitaire Diamond Ring');

  // Leads & Lucky Draw state
  const [searchQuery, setSearchQuery] = useState('');
  const [jewelleryFilter, setJewelleryFilter] = useState<string>('ALL');
  const [isDrawing, setIsDrawing] = useState(false);
  const [rollingCandidate, setRollingCandidate] = useState<RegistrationEntry | null>(null);
  const [copiedWaId, setCopiedWaId] = useState<string | null>(null);

  // Explicit confirmation modal state (per workspace-integration destructive/mutation policy, never window.confirm)
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const syncingRef = useRef(false);

  const adminFetch = useCallback(async (url: string, init?: RequestInit) => {
    const idToken = await getFirebaseIdToken();
    const headers = new Headers(init?.headers || {});
    if (idToken) {
      headers.set('Authorization', `Bearer ${idToken}`);
    }
    return fetch(apiUrl(url), { ...init, headers });
  }, []);

  const fetchAdminData = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/registrations');
      if (res.ok) {
        const data = await res.json();
        setRegistrations(data.registrations || []);
        if (data.settings) {
          onSettingsUpdated(data.settings);
          setSheetIdInput((prev) => prev || data.settings.spreadsheetId || '');
          setDrawDateInput(data.settings.drawDate || '2027-01-01');
          setWebhookInput(data.settings.webhookUrl || '');
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setSheetMessage({
          type: 'error',
          text: errData.error || `Admin API returned status ${res.status}. Please sign in again.`,
        });
      }
    } catch {
      setSheetMessage({
        type: 'error',
        text: 'Unable to reach Merchant Studio server. Please refresh and try again.',
      });
    } finally {
      setLoadingLeads(false);
    }
  }, [adminFetch, onSettingsUpdated]);

  useEffect(() => {
    fetchAdminData();
    const timer = setInterval(fetchAdminData, 12000);
    return () => clearInterval(timer);
  }, [fetchAdminData]);

  useEffect(() => {
    const unsub = initGoogleAuth((user, token) => {
      setGoogleUser(user);
      setHasToken(Boolean(token));
    });
    return () => unsub();
  }, []);

  // Auto-sync any pending registrations whenever token + sheet are active
  const syncPendingRows = useCallback(
    async (silent = false) => {
      const token = getSheetsAccessToken();
      if (!token || !settings.spreadsheetId || !settings.sheetTabName || syncingRef.current) {
        return;
      }
      const pending = registrations.filter((r) => !r.sheetSynced);
      if (pending.length === 0) {
        if (!silent) {
          setSheetMessage({
            type: 'success',
            text: 'All customer registrations are already synced with Google Sheets.',
          });
        }
        return;
      }

      syncingRef.current = true;
      if (!silent) setSheetBusy(true);
      try {
        // Append oldest-first so spreadsheet chronological order stays clean
        const ordered = [...pending].reverse();
        await appendLeadsToSheet(
          token,
          settings.spreadsheetId,
          settings.sheetTabName,
          ordered
        );
        await adminFetch('/api/admin/mark-synced', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: ordered.map((r) => r.id) }),
        });
        await fetchAdminData();
        setSheetMessage({
          type: 'success',
          text: `Synced ${ordered.length} registration(s) to "${settings.spreadsheetName || 'Google Sheet'}".`,
        });
      } catch (err) {
        setSheetMessage({
          type: 'error',
          text: err instanceof Error ? err.message : 'Google Sheets sync failed.',
        });
      } finally {
        syncingRef.current = false;
        if (!silent) setSheetBusy(false);
      }
    },
    [registrations, settings.spreadsheetId, settings.sheetTabName, settings.spreadsheetName, fetchAdminData]
  );

  useEffect(() => {
    if (hasToken && settings.spreadsheetId && settings.sheetTabName) {
      const hasPending = registrations.some((r) => !r.sheetSynced);
      if (hasPending) {
        syncPendingRows(true);
      }
    }
  }, [hasToken, settings.spreadsheetId, settings.sheetTabName, registrations, syncPendingRows]);

  // Generate QR code live whenever source or published base URL changes
  const scanUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const candidate = (publicBaseUrl || window.location.origin).trim();
    try {
      const normalized = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
      const url = new URL(normalized);
      url.searchParams.set('src', qrSource);
      return url.toString();
    } catch {
      const url = new URL(window.location.origin);
      url.searchParams.set('src', qrSource);
      return url.toString();
    }
  }, [qrSource, publicBaseUrl]);

  const isPreviewOnlyUrl =
    /ais-dev-|localhost|127\.0\.0\.1/i.test(scanUrl);

  useEffect(() => {
    if (!scanUrl) return;
    QRCode.toDataURL(scanUrl, {
      width: 640,
      margin: 4,
      color: {
        dark: '#061d14',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then(setQrDataUrl)
      .catch(() => {});

    QRCode.toString(scanUrl, {
      type: 'svg',
      margin: 4,
      color: {
        dark: '#061d14',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then(setQrSvg)
      .catch(() => {});
  }, [scanUrl]);

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setSheetMessage(null);
    try {
      const res = await signInWithGoogleForSheets();
      if (res) {
        setGoogleUser(res.user);
        setHasToken(true);
        setSheetMessage({
          type: 'success',
          text: `Connected Google account (${res.user.email}).`,
        });
      }
    } catch (err) {
      setSheetMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.',
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    await signOutGoogle();
    setGoogleUser(null);
    setHasToken(false);
    setSheetMessage(null);
  };

  const handleCreateNewSheet = async () => {
    const token = getSheetsAccessToken();
    if (!token) {
      setSheetMessage({ type: 'error', text: 'Please sign in with Google first.' });
      return;
    }
    setSheetBusy(true);
    setSheetMessage(null);
    try {
      const created = await createVivahSpreadsheet(token);
      const res = await adminFetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spreadsheetId: created.spreadsheetId,
          spreadsheetName: created.title,
          sheetTabName: created.firstTabName,
        }),
      });
      const data = await res.json();
      if (data.settings) onSettingsUpdated(data.settings);
      setSheetIdInput(created.spreadsheetId);
      setSheetMessage({
        type: 'success',
        text: `Created Google Sheet "${created.title}"!`,
      });
    } catch (err) {
      setSheetMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to create Google Sheet.',
      });
    } finally {
      setSheetBusy(false);
    }
  };

  const handleLinkExistingSheet = async () => {
    const token = getSheetsAccessToken();
    if (!token) {
      setSheetMessage({ type: 'error', text: 'Please sign in with Google first.' });
      return;
    }
    const parsedId = extractSpreadsheetId(sheetIdInput);
    if (!parsedId) {
      setSheetMessage({ type: 'error', text: 'Paste a valid Google Sheet URL or ID.' });
      return;
    }

    setSheetBusy(true);
    setSheetMessage(null);
    try {
      const info = await getSpreadsheetInfo(token, parsedId);
      const res = await adminFetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spreadsheetId: info.spreadsheetId,
          spreadsheetName: info.title,
          sheetTabName: info.firstTabName,
        }),
      });
      const data = await res.json();
      if (data.settings) onSettingsUpdated(data.settings);
      setSheetMessage({
        type: 'success',
        text: `Linked "${info.title}" (Tab: ${info.firstTabName}).`,
      });
    } catch (err) {
      setSheetMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not access that Google Sheet.',
      });
    } finally {
      setSheetBusy(false);
    }
  };

  const handleSaveCampaignSettings = async () => {
    setSheetBusy(true);
    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drawDate: drawDateInput,
          webhookUrl: webhookInput.trim(),
        }),
      });
      const data = await res.json();
      if (data.settings) onSettingsUpdated(data.settings);
      setSheetMessage({
        type: 'success',
        text: 'Campaign draw date and settings saved.',
      });
    } finally {
      setSheetBusy(false);
    }
  };

  const handleDownloadPosterPng = async () => {
    if (!qrDataUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1600;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Emerald Luxury Background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 1600);
    bgGrad.addColorStop(0, '#061d14');
    bgGrad.addColorStop(0.5, '#0b2f20');
    bgGrad.addColorStop(1, '#11402c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1200, 1600);

    // Champagne Gold Border Frame
    ctx.strokeStyle = '#c89d47';
    ctx.lineWidth = 6;
    ctx.strokeRect(48, 48, 1104, 1504);
    ctx.strokeStyle = 'rgba(229, 197, 121, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(68, 68, 1064, 1464);

    // Brand Header
    ctx.fillStyle = '#e5c579';
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VIVAH UTSAV GRAND PRIVILEGE · 2027', 600, 150);

    ctx.fillStyle = '#fbf8f3';
    ctx.font = '700 72px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('BABU JAGDISH JEWELLERS', 600, 240);

    ctx.fillStyle = '#e5c579';
    ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(posterNote, 600, 320);

    // Ivory QR Card
    ctx.fillStyle = '#fbf8f3';
    ctx.beginPath();
    ctx.roundRect(220, 400, 760, 820, 28);
    ctx.fill();

    const qrImg = new Image();
    qrImg.src = qrDataUrl;
    await new Promise<void>((resolve) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => resolve();
    });
    ctx.drawImage(qrImg, 290, 460, 620, 620);

    ctx.fillStyle = '#0b2f20';
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('SCAN TO REGISTER ONCE', 600, 1145);

    ctx.fillStyle = '#4a5750';
    ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('1 Entry Per Customer · Instant Ticket Generation', 600, 1185);

    // Footer instruction
    ctx.fillStyle = '#cfeee0';
    ctx.font = '500 25px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Show your Pass ID at the showroom for Vivah Utsav Bridal Privileges', 600, 1325);

    ctx.fillStyle = '#fbf8f3';
    ctx.font = '600 25px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Call: 73073-39339   ·   Instagram: @babujagdishjewellers', 600, 1385);

    ctx.fillStyle = '#e5c579';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(`SOURCE: ${qrSource.toUpperCase()}`, 600, 1445);

    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `babu-jagdish-vivah-utsav-qr-${qrSource}.png`;
    a.click();
  };

  const handleDownloadQrSvg = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `babu-jagdish-qr-${qrSource}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyScanUrl = () => {
    navigator.clipboard?.writeText(scanUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const executeLuckyDraw = async () => {
    setConfirmModal(null);
    const eligible = registrations.filter((r) => !r.isWinner);
    if (eligible.length === 0) return;

    setIsDrawing(true);
    let step = 0;
    const interval = setInterval(() => {
      const idx = step % eligible.length;
      setRollingCandidate(eligible[idx]);
      step += 1;
    }, 90);

    setTimeout(async () => {
      clearInterval(interval);
      try {
        const res = await adminFetch('/api/admin/draw-winner', { method: 'POST' });
        const data = await res.json();
        if (res.ok && data.winner) {
          setRollingCandidate(data.winner);
          await fetchAdminData();
        }
      } finally {
        setIsDrawing(false);
      }
    }, 2200);
  };

  const handleRequestDraw = () => {
    const eligibleCount = registrations.filter((r) => !r.isWinner).length;
    if (eligibleCount === 0) return;
    setConfirmModal({
      title: 'Run Solitaire Diamond Ring Lucky Draw?',
      description: `A verified random winner will be drawn from ${eligibleCount} eligible Vivah Utsav entry(ies) and locked on the ledger.`,
      confirmLabel: 'Draw Winner Now',
      onConfirm: executeLuckyDraw,
    });
  };

  const handleRequestSyncWinnerToSheet = (winner: RegistrationEntry) => {
    const token = getSheetsAccessToken();
    if (!token || !settings.spreadsheetId || !settings.sheetTabName) {
      setSheetMessage({
        type: 'error',
        text: 'Connect Google Sheets in the Google Sheets tab first to update the winner row.',
      });
      setActiveTab('sheets');
      return;
    }
    setConfirmModal({
      title: 'Update Winner Status in Google Sheets?',
      description: `This will update row ${winner.ticketCode} (${winner.name}) in "${settings.spreadsheetName}" to "WINNER - DIAMOND RING".`,
      confirmLabel: 'Confirm Sheet Update',
      onConfirm: async () => {
        setConfirmModal(null);
        setSheetBusy(true);
        try {
          const ok = await markWinnerInSheet(
            token,
            settings.spreadsheetId,
            settings.sheetTabName,
            winner.ticketCode
          );
          setSheetMessage({
            type: ok ? 'success' : 'error',
            text: ok
              ? `Updated ${winner.ticketCode} as WINNER in Google Sheets.`
              : 'Could not find that Ticket ID in the linked Google Sheet. Sync pending rows first.',
          });
        } finally {
          setSheetBusy(false);
        }
      },
    });
  };

  const handleRequestResetDraw = () => {
    setConfirmModal({
      title: 'Reset Lucky Draw Winner?',
      description:
        'This clears the current winner flag locally so you can run a fresh draw. Registered customer entries will not be deleted.',
      confirmLabel: 'Reset Winner Flag',
      onConfirm: async () => {
        setConfirmModal(null);
        await adminFetch('/api/admin/reset-draw', { method: 'POST' });
        setRollingCandidate(null);
        await fetchAdminData();
      },
    });
  };

  const handleRequestDeleteEntry = (entry: RegistrationEntry) => {
    setConfirmModal({
      title: `Remove Entry ${entry.ticketCode}?`,
      description: `Delete ${entry.name} (+91 ${entry.contact}) from the local campaign register. Useful for cleaning up test entries before publishing.`,
      confirmLabel: 'Delete Entry',
      onConfirm: async () => {
        setConfirmModal(null);
        await adminFetch(`/api/admin/registrations/${encodeURIComponent(entry.id)}`, {
          method: 'DELETE',
        });
        await fetchAdminData();
      },
    });
  };

  const handleRequestClearEntries = () => {
    setConfirmModal({
      title: 'Clear All Registrations?',
      description:
        'This deletes all current entries from the local register so you can start with 0 entries after testing. Export CSV or sync to Google Sheets first if you want to keep any records.',
      confirmLabel: 'Clear All Entries',
      onConfirm: async () => {
        setConfirmModal(null);
        await adminFetch('/api/admin/clear-entries', { method: 'POST' });
        setRollingCandidate(null);
        await fetchAdminData();
      },
    });
  };

  const handleDownloadCsv = () => {
    if (registrations.length === 0) return;
    const header = [
      'Ticket ID',
      'Registered At',
      'Name',
      'Mobile',
      'Address',
      'Favorite Jewellery',
      'Wedding Month',
      'QR Source',
      'Winner',
    ];
    const rows = registrations.map((r) => [
      r.ticketCode,
      r.createdAt,
      `"${r.name.replace(/"/g, '""')}"`,
      r.contact,
      `"${r.address.replace(/"/g, '""')}"`,
      `"${r.favoriteJewellery}"`,
      `"${r.weddingMonth}"`,
      r.source,
      r.isWinner ? 'YES' : 'NO',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `babu-jagdish-vivah-utsav-leads.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyWhatsappPitch = (entry: RegistrationEntry) => {
    const match = JEWELLERY_OPTIONS.find((j) => j.id === entry.favoriteJewellery);
    const template =
      match?.whatsappPitch ||
      'Namaste {name} ji! Babu Jagdish Jewellers Vivah Utsav mein aapka Ticket {ticket} confirm hai.';
    const message = template
      .replace(/\{name\}/g, entry.name)
      .replace(/\{ticket\}/g, entry.ticketCode);
    navigator.clipboard?.writeText(message);
    setCopiedWaId(entry.id);
    setTimeout(() => setCopiedWaId(null), 2000);
  };

  const currentWinner = registrations.find((r) => r.isWinner) || null;
  const syncedCount = registrations.filter((r) => r.sheetSynced).length;
  const pendingCount = registrations.length - syncedCount;

  const filteredLeads = useMemo(() => {
    return registrations.filter((r) => {
      const matchesCategory =
        jewelleryFilter === 'ALL' || r.favoriteJewellery === jewelleryFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.contact.includes(q) ||
        r.ticketCode.toLowerCase().includes(q) ||
        r.address.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [registrations, jewelleryFilter, searchQuery]);

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const opt of JEWELLERY_OPTIONS) counts.set(opt.id, 0);
    for (const reg of registrations) {
      counts.set(reg.favoriteJewellery, (counts.get(reg.favoriteJewellery) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [registrations]);

  return (
    <div className="min-h-screen bg-[#061d14] text-[#fbf8f3] pt-24 pb-20 px-4 sm:px-8">
      <div className="max-w-7xl mx-auto">
        {/* Studio Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#e5c579]/20 pb-8">
          <div>
            <p className="text-xs font-medium text-[#e5c579] tracking-wide">
              Babu Jagdish Jewellers · Vivah Utsav Command Studio
            </p>
            <h1 className="mt-2 font-display text-4xl sm:text-5xl font-semibold text-[#fbf8f3] text-balance">
              QR Generator, Google Sheets & Lucky Draw
            </h1>
            <p className="mt-2 text-sm text-[#cfeee0]/80 max-w-2xl">
              Generate showroom QR standees, sync every single-entry lead automatically into Google
              Sheets, draw your Diamond Ring winner, and grow bridal footfall.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#cfeee0]/90">
              <a
                href="tel:+917307339339"
                className="inline-flex items-center gap-1.5 hover:text-[#e5c579] transition-colors font-mono-num"
              >
                <Phone className="w-3.5 h-3.5 text-[#e5c579]" />
                <span>Admin Contact: 73073-39339</span>
              </a>
              <a
                href="https://instagram.com/babujagdishjewellers"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-[#e5c579] transition-colors"
              >
                <Instagram className="w-3.5 h-3.5 text-[#e5c579]" />
                <span>@babujagdishjewellers</span>
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center gap-5 px-4 py-2.5 rounded-lg bg-[#0b2f20] border border-[#e5c579]/25 text-xs">
              <div>
                <span className="text-[#cfeee0]/70">Total Leads</span>
                <p className="font-mono-num text-base font-semibold text-[#fbf8f3]">
                  {registrations.length}
                </p>
              </div>
              <div className="h-7 w-px bg-[#e5c579]/20" />
              <div>
                <span className="text-[#cfeee0]/70">Sheet Synced</span>
                <p className="font-mono-num text-base font-semibold text-[#e5c579]">
                  {syncedCount}/{registrations.length}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                setSheetMessage(null);
                try {
                  const res = await adminFetch('/api/admin/project-zip');
                  if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    throw new Error(err.error || 'Could not download project ZIP.');
                  }
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'babu-jagdish-jewellers-vivah-utsav.zip';
                  a.click();
                  URL.revokeObjectURL(url);
                } catch (err) {
                  setSheetMessage({
                    type: 'error',
                    text: err instanceof Error ? err.message : 'ZIP download failed.',
                  });
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#fbf8f3] bg-[#0b2f20] hover:bg-[#11402c] border border-[#e5c579]/35 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#e5c579]" />
              <span>Download Project ZIP</span>
            </button>

            <button
              type="button"
              onClick={() => onSwitchToCustomerView(qrSource)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#061d14] bg-[#e5c579] hover:bg-[#f0d693] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Preview QR Scan Page</span>
            </button>
          </div>
        </div>

        {/* Studio Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Merchant studio sections"
          className="mt-6 flex flex-wrap items-center gap-1.5 p-1.5 bg-[#0b2f20] rounded-xl border border-[#e5c579]/20 w-fit"
        >
          {[
            { id: 'qr' as StudioTab, label: 'QR Code & Poster', icon: QrCode },
            { id: 'sheets' as StudioTab, label: 'Google Sheets Sync', icon: FileSpreadsheet },
            { id: 'draw' as StudioTab, label: 'Leads & Lucky Draw', icon: Trophy },
            { id: 'growth' as StudioTab, label: 'Sales Growth Playbook', icon: TrendingUp },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#fbf8f3] text-[#061d14] shadow-sm'
                    : 'text-[#cfeee0]/80 hover:text-[#fbf8f3]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {sheetMessage && (
          <div
            className={`mt-6 rounded-lg border px-4 py-3 text-sm flex items-center justify-between gap-4 ${
              sheetMessage.type === 'success'
                ? 'border-[#e5c579]/40 bg-[#0b2f20] text-[#cfeee0]'
                : 'border-red-400/50 bg-red-950/50 text-red-200'
            }`}
          >
            <span>{sheetMessage.text}</span>
            <button
              type="button"
              onClick={() => setSheetMessage(null)}
              className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: QR CODE GENERATOR & STANDEE POSTER */}
        {activeTab === 'qr' && (
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 bg-[#0b2f20] border border-[#e5c579]/25 rounded-xl p-6 space-y-6">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#fbf8f3]">
                  Campaign QR Studio
                </h2>
                <p className="mt-1 text-xs text-[#cfeee0]/80">
                  Generate placement-tagged QR codes so you know exactly which showroom counter,
                  wedding card, or boutique brings the most bridal leads.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#e5c579] mb-2">
                  QR Placement Source
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {QR_SOURCES.map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setQrSource(src.id)}
                      className={`text-left px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer flex items-center justify-between ${
                        qrSource === src.id
                          ? 'border-[#e5c579] bg-[#11402c] text-[#fbf8f3] font-medium'
                          : 'border-[#e5c579]/15 bg-[#061d14]/50 text-[#cfeee0]/80 hover:border-[#e5c579]/40'
                      }`}
                    >
                      <span>{src.label}</span>
                      <span className="font-mono-num text-[11px] text-[#e5c579]">{src.id}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="poster-headline"
                  className="block text-xs font-semibold text-[#e5c579] mb-1.5"
                >
                  Standee Offer Line
                </label>
                <input
                  id="poster-headline"
                  type="text"
                  value={posterNote}
                  onChange={(e) => setPosterNote(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#061d14] border border-[#e5c579]/25 text-sm text-[#fbf8f3] focus:outline-none focus:border-[#e5c579]"
                />
              </div>

              <div>
                <label
                  htmlFor="qr-base-url"
                  className="block text-xs font-semibold text-[#e5c579] mb-1.5"
                >
                  Published App URL (for Printed QR)
                </label>
                <input
                  id="qr-base-url"
                  type="url"
                  value={publicBaseUrl}
                  onChange={(e) => setPublicBaseUrl(e.target.value)}
                  placeholder="https://your-published-app-url"
                  className="w-full h-10 px-3 rounded-lg bg-[#061d14] border border-[#e5c579]/25 font-mono-num text-xs text-[#fbf8f3] focus:outline-none focus:border-[#e5c579]"
                />
                <p className="mt-1 text-[11px] text-[#cfeee0]/65">
                  Publish karne ke baad apna final public URL yahan verify karke QR PNG/SVG
                  download karein.
                </p>
              </div>

              <div className="rounded-lg bg-[#061d14] border border-[#e5c579]/20 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-[#cfeee0]/70">Active Scan Destination URL</p>
                  <a
                    href={scanUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#e5c579] hover:underline"
                  >
                    <span>Test Link</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono-num text-xs text-[#e5c579] truncate">{scanUrl}</code>
                  <button
                    type="button"
                    onClick={handleCopyScanUrl}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#0b2f20] hover:bg-[#11402c] border border-[#e5c579]/30 rounded text-[#fbf8f3] shrink-0 cursor-pointer"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                {isPreviewOnlyUrl && (
                  <p className="text-[11px] text-amber-200 bg-amber-950/50 border border-amber-400/35 rounded px-2.5 py-1.5">
                    Preview URL (`ais-dev`) phone par login mangta hai. Publish/Deploy karne ke
                    baad final public URL upar paste karke QR download karein.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleDownloadPosterPng}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold text-[#061d14] bg-gradient-to-r from-[#e5c579] to-[#c89d47] hover:from-[#f0d693] hover:to-[#d7ab52] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Standee PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrSvg}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold text-[#fbf8f3] bg-[#11402c] hover:bg-[#1a5a40] border border-[#e5c579]/30 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <QrCode className="w-4 h-4 text-[#e5c579]" />
                  <span>Download Vector SVG</span>
                </button>
              </div>
            </div>

            {/* Print-Ready Standee Preview */}
            <div className="lg:col-span-7 flex justify-center">
              <div className="w-full max-w-md bg-gradient-to-b from-[#061d14] via-[#0b2f20] to-[#11402c] border-2 border-[#c89d47] rounded-2xl p-6 sm:p-8 shadow-[0_28px_70px_rgba(0,0,0,0.55)] text-center">
                <p className="text-[11px] font-semibold tracking-widest text-[#e5c579] uppercase">
                  Vivah Utsav Grand Privilege · 2027
                </p>
                <h3 className="mt-2 font-display text-3xl font-bold text-[#fbf8f3]">
                  BABU JAGDISH JEWELLERS
                </h3>
                <p className="mt-1.5 font-display text-xl italic text-[#e5c579]">{posterNote}</p>

                <div className="mt-6 bg-[#fbf8f3] rounded-xl p-5 shadow-inner border border-[#e5c579]/60">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Babu Jagdish Jewellers Vivah Utsav QR Code"
                      className="w-56 h-56 mx-auto rounded"
                    />
                  ) : (
                    <div className="w-56 h-56 mx-auto flex items-center justify-center text-xs text-[#0b2f20]">
                      Generating QR...
                    </div>
                  )}
                  <p className="mt-3 text-sm font-bold text-[#0b2f20] tracking-tight">
                    SCAN TO REGISTER ONCE
                  </p>
                  <p className="mt-0.5 text-xs text-[#4a5750]">
                    1 Entry Per Mobile & Device · Instant Ticket ID
                  </p>
                </div>

                <div className="mt-5 flex flex-col gap-2 text-[11px] text-[#cfeee0]/85 border-t border-[#e5c579]/20 pt-4">
                  <div className="flex items-center justify-center gap-4 text-xs text-[#fbf8f3]">
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Phone className="w-3 h-3 text-[#e5c579]" />
                      73073-39339
                    </span>
                    <span className="text-[#e5c579]/50">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Instagram className="w-3 h-3 text-[#e5c579]" />
                      @babujagdishjewellers
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#cfeee0]/75">
                    <span>Source: {qrSource}</span>
                    <span className="font-mono-num text-[#e5c579]">Draw: {settings.drawDate}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: GOOGLE SHEETS AUTO-SYNC */}
        {activeTab === 'sheets' && (
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 bg-[#0b2f20] border border-[#e5c579]/25 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e5c579]/15 pb-5">
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#fbf8f3]">
                    Google Sheets Connection
                  </h2>
                  <p className="mt-1 text-xs text-[#cfeee0]/80">
                    Connect your Google account to create and auto-sync customer registrations
                    directly into your spreadsheet.
                  </p>
                </div>

                {hasToken && googleUser ? (
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-xs font-medium text-[#e5c579]">Connected</p>
                      <p className="text-xs text-[#cfeee0] truncate max-w-[180px]">
                        {googleUser.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogleLogout}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#fbf8f3] bg-[#061d14] hover:bg-[#11402c] border border-[#e5c579]/30 rounded-lg cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={handleGoogleLogin}
                    className="gsi-material-button shrink-0"
                  >
                    <div className="gsi-material-button-state" />
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          style={{ display: 'block' }}
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                      </div>
                      <span className="gsi-material-button-contents">
                        {authLoading ? 'Connecting...' : 'Sign in with Google'}
                      </span>
                    </div>
                  </button>
                )}
              </div>

              {/* Step 1: Create or Link Spreadsheet */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#fbf8f3]">
                      1. Destination Spreadsheet
                    </p>
                    <p className="text-xs text-[#cfeee0]/75">
                      Create a new formatted sheet with one click or link an existing Google Sheet.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!hasToken || sheetBusy}
                    onClick={handleCreateNewSheet}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#061d14] bg-[#e5c579] hover:bg-[#f0d693] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Create New Vivah Sheet</span>
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={sheetIdInput}
                    onChange={(e) => setSheetIdInput(e.target.value)}
                    placeholder="Or paste existing Google Sheet URL / Spreadsheet ID"
                    className="flex-1 h-11 px-3.5 rounded-lg bg-[#061d14] border border-[#e5c579]/25 text-sm text-[#fbf8f3] placeholder:text-[#cfeee0]/40 focus:outline-none focus:border-[#e5c579]"
                  />
                  <button
                    type="button"
                    disabled={!hasToken || sheetBusy}
                    onClick={handleLinkExistingSheet}
                    className="px-4 h-11 text-xs font-semibold text-[#fbf8f3] bg-[#11402c] hover:bg-[#1a5a40] disabled:opacity-45 border border-[#e5c579]/30 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Link Sheet
                  </button>
                </div>

                {settings.spreadsheetId && (
                  <div className="rounded-lg bg-[#061d14] border border-[#e5c579]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[#e5c579] font-medium">
                        Linked Sheet · Tab: {settings.sheetTabName}
                      </p>
                      <p className="text-sm font-semibold text-[#fbf8f3] truncate">
                        {settings.spreadsheetName || settings.spreadsheetId}
                      </p>
                      <p className="font-mono-num text-[11px] text-[#cfeee0]/70 mt-0.5">
                        {syncedCount} Synced · {pendingCount} Pending
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!hasToken || sheetBusy}
                        onClick={() => syncPendingRows(false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#061d14] bg-[#e5c579] hover:bg-[#f0d693] disabled:opacity-45 rounded-lg cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${sheetBusy ? 'animate-spin' : ''}`} />
                        <span>Sync Pending ({pendingCount})</span>
                      </button>
                      <a
                        href={`https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#fbf8f3] bg-[#0b2f20] hover:bg-[#11402c] border border-[#e5c579]/30 rounded-lg"
                      >
                        <span>Open Sheet</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Campaign Draw Date & Optional Apps Script Relay */}
              <div className="border-t border-[#e5c579]/15 pt-5 space-y-4">
                <p className="text-sm font-semibold text-[#fbf8f3]">
                  2. Draw Schedule & Optional 24/7 Background Webhook
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[#cfeee0]/80 mb-1.5">
                      Grand Draw Date
                    </label>
                    <input
                      type="date"
                      value={drawDateInput}
                      onChange={(e) => setDrawDateInput(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-[#061d14] border border-[#e5c579]/25 font-mono-num text-sm text-[#fbf8f3] focus:outline-none focus:border-[#e5c579]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#cfeee0]/80 mb-1.5">
                      Apps Script Webhook URL (Optional)
                    </label>
                    <input
                      type="url"
                      value={webhookInput}
                      onChange={(e) => setWebhookInput(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="w-full h-10 px-3 rounded-lg bg-[#061d14] border border-[#e5c579]/25 text-sm text-[#fbf8f3] placeholder:text-[#cfeee0]/35 focus:outline-none focus:border-[#e5c579]"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSaveCampaignSettings}
                  className="px-4 py-2 text-xs font-semibold text-[#fbf8f3] bg-[#11402c] hover:bg-[#1a5a40] border border-[#e5c579]/30 rounded-lg cursor-pointer"
                >
                  Save Schedule & Webhook
                </button>
              </div>
            </div>

            {/* Right Column: How Auto-Sync Works */}
            <div className="lg:col-span-5 bg-[#0b2f20] border border-[#e5c579]/25 rounded-xl p-6 space-y-5">
              <div className="aspect-[16/9] rounded-lg overflow-hidden bg-[#061d14]">
                <img
                  src={SHOWROOM_BANNER_IMAGE}
                  alt="Babu Jagdish Jewellers Showroom"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <h3 className="font-display text-2xl font-semibold text-[#fbf8f3]">
                How Real-Time Sync Works
              </h3>
              <ul className="space-y-3 text-xs sm:text-sm text-[#cfeee0]/85 leading-relaxed">
                <li>
                  <strong className="text-[#e5c579]">1. Customer Scans QR:</strong> Any visitor
                  scans from their own phone and submits Name, Mobile, Address, and Favorite
                  Jewellery.
                </li>
                <li>
                  <strong className="text-[#e5c579]">2. Instant Duplicate Lock:</strong> Our
                  server blocks repeat mobile numbers and repeat browsers immediately—1 entry per
                  person.
                </li>
                <li>
                  <strong className="text-[#e5c579]">3. Automatic Google Sheets Push:</strong>{' '}
                  Keeping this Studio open (or signing in when checking leads) automatically appends
                  every new lead row to your Google Sheet with zero duplicates.
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* TAB 3: LEADS & DIAMOND RING LUCKY DRAW */}
        {activeTab === 'draw' && (
          <div className="mt-8 space-y-8">
            {/* Lucky Draw Console */}
            <div className="bg-gradient-to-br from-[#0b2f20] to-[#11402c] border border-[#c89d47]/50 rounded-xl p-6 sm:p-8">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div>
                  <p className="text-xs font-semibold text-[#e5c579] tracking-wide">
                    Vivah Utsav Grand Finale
                  </p>
                  <h2 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-[#fbf8f3]">
                    Solitaire Diamond Ring Lucky Draw
                  </h2>
                  <p className="mt-1.5 text-sm text-[#cfeee0]/85 max-w-xl">
                    Select one verified winner fairly from all unique registrations. You can update
                    the winner status directly in your connected Google Sheet.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    disabled={isDrawing || registrations.filter((r) => !r.isWinner).length === 0}
                    onClick={handleRequestDraw}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-[#061d14] bg-gradient-to-r from-[#e5c579] to-[#c89d47] hover:from-[#f0d693] hover:to-[#d7ab52] disabled:opacity-45 rounded-lg shadow-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Gem className="w-4 h-4" />
                    <span>{isDrawing ? 'Drawing Winner...' : 'Draw Diamond Ring Winner'}</span>
                  </button>

                  {currentWinner && (
                    <button
                      type="button"
                      onClick={handleRequestResetDraw}
                      className="px-4 py-3 text-xs font-medium text-[#cfeee0] bg-[#061d14]/70 hover:bg-[#061d14] border border-[#e5c579]/25 rounded-lg cursor-pointer"
                    >
                      Reset Draw
                    </button>
                  )}
                </div>
              </div>

              {(isDrawing || currentWinner) && (
                <div className="mt-6 rounded-xl bg-[#fbf8f3] text-[#0d1511] p-6 border border-[#e5c579]">
                  {isDrawing && rollingCandidate ? (
                    <div className="text-center py-4">
                      <p className="text-xs font-semibold text-[#8c671c] uppercase tracking-wider">
                        Selecting Verified Entry...
                      </p>
                      <p className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-[#0b2f20]">
                        {rollingCandidate.ticketCode}
                      </p>
                      <p className="mt-1 font-display text-2xl font-semibold text-[#0d1511]">
                        {rollingCandidate.name}
                      </p>
                    </div>
                  ) : (
                    currentWinner && (
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div className="flex items-start gap-4">
                          <div className="w-12 h-12 rounded-lg bg-[#0b2f20] text-[#e5c579] flex items-center justify-center shrink-0">
                            <Award className="w-6 h-6" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[#1a5a40]">
                              Official Diamond Ring Winner · {currentWinner.ticketCode}
                            </p>
                            <h3 className="mt-0.5 font-display text-3xl font-bold text-[#0b2f20]">
                              {currentWinner.name}
                            </h3>
                            <p className="mt-1 text-sm text-[#4a5750]">
                              <span className="font-mono-num font-semibold text-[#0d1511]">
                                +91 {currentWinner.contact}
                              </span>{' '}
                              · {currentWinner.address} · Favorite:{' '}
                              <strong className="text-[#0b2f20]">
                                {currentWinner.favoriteJewellery}
                              </strong>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRequestSyncWinnerToSheet(currentWinner)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#fbf8f3] bg-[#0b2f20] hover:bg-[#11402c] rounded-lg cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-[#e5c579]" />
                            <span>Mark Winner in Sheet</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const msg = `Badhai ho ${currentWinner.name} ji! Babu Jagdish Jewellers Vivah Utsav Lucky Draw mein aapka Ticket ID ${currentWinner.ticketCode} SOLITAIRE DIAMOND RING ka winner chuna gaya hai! Kripya apni ID ke saath hamare showroom par apna grand prize claim karein. Contact: 73073-39339 | Instagram: @babujagdishjewellers`;
                              navigator.clipboard?.writeText(msg);
                              setCopiedWaId('winner');
                              setTimeout(() => setCopiedWaId(null), 2000);
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#0b2f20] bg-[#f3ede2] hover:bg-[#e7decb] border border-[#0d1511]/15 rounded-lg cursor-pointer"
                          >
                            {copiedWaId === 'winner' ? (
                              <Check className="w-3.5 h-3.5 text-[#1a5a40]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {copiedWaId === 'winner'
                                ? 'Winner SMS Copied'
                                : 'Copy Winner WhatsApp'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Registered Leads Table */}
            <div className="bg-[#0b2f20] border border-[#e5c579]/25 rounded-xl p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-3">
                  <Users className="w-5 h-5 text-[#e5c579]" />
                  <div>
                    <h3 className="font-display text-2xl font-semibold text-[#fbf8f3]">
                      Registered Participants ({filteredLeads.length})
                    </h3>
                    <p className="text-xs text-[#cfeee0]/75">
                      Every entry below is unique by mobile number and browser lock.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#cfeee0]/50 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, phone, ticket..."
                      className="h-9 pl-9 pr-3 rounded-lg bg-[#061d14] border border-[#e5c579]/25 text-xs text-[#fbf8f3] placeholder:text-[#cfeee0]/40 focus:outline-none focus:border-[#e5c579]"
                    />
                  </div>
                  <select
                    value={jewelleryFilter}
                    onChange={(e) => setJewelleryFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg bg-[#061d14] border border-[#e5c579]/25 text-xs text-[#fbf8f3] focus:outline-none focus:border-[#e5c579]"
                  >
                    <option value="ALL">All Jewellery Categories</option>
                    {JEWELLERY_OPTIONS.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.id}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={registrations.length === 0}
                    onClick={handleDownloadCsv}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[#fbf8f3] bg-[#11402c] hover:bg-[#1a5a40] disabled:opacity-45 border border-[#e5c579]/30 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#e5c579]" />
                    <span>Download CSV</span>
                  </button>
                  <button
                    type="button"
                    disabled={registrations.length === 0}
                    onClick={handleRequestClearEntries}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-red-200 bg-red-950/40 hover:bg-red-900/50 disabled:opacity-45 border border-red-400/30 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Test Entries</span>
                  </button>
                </div>
              </div>

              {loadingLeads ? (
                <p className="py-10 text-center text-sm text-[#cfeee0]/70">
                  Loading registrations...
                </p>
              ) : filteredLeads.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-[#e5c579]/25 rounded-lg">
                  <p className="text-sm text-[#fbf8f3] font-medium">
                    No customer registrations yet
                  </p>
                  <p className="mt-1 text-xs text-[#cfeee0]/70">
                    Share or scan your QR code from the QR Studio tab to capture your first Vivah
                    Utsav lead.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#e5c579]/20 text-[11px] font-semibold text-[#e5c579]">
                        <th className="py-3 pr-4">Ticket ID</th>
                        <th className="py-3 pr-4">Customer</th>
                        <th className="py-3 pr-4">Mobile</th>
                        <th className="py-3 pr-4">Favorite Jewellery</th>
                        <th className="py-3 pr-4">Address</th>
                        <th className="py-3 pr-4">Sheet Status</th>
                        <th className="py-3 text-right">Follow-Up</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5c579]/10 text-xs">
                      {filteredLeads.map((lead) => (
                        <tr key={lead.id} className="hover:bg-[#11402c]/40 transition-colors">
                          <td className="py-3.5 pr-4 font-mono-num font-medium text-[#fbf8f3] whitespace-nowrap">
                            {lead.ticketCode}
                            {lead.isWinner && (
                              <span className="ml-2 text-[#e5c579] font-semibold">· WINNER</span>
                            )}
                          </td>
                          <td className="py-3.5 pr-4">
                            <p className="font-semibold text-[#fbf8f3]">{lead.name}</p>
                            <p className="text-[11px] text-[#cfeee0]/65">
                              {lead.weddingMonth} · {lead.source}
                            </p>
                          </td>
                          <td className="py-3.5 pr-4 font-mono-num text-[#cfeee0] whitespace-nowrap">
                            +91 {lead.contact}
                          </td>
                          <td className="py-3.5 pr-4 text-[#fbf8f3]">{lead.favoriteJewellery}</td>
                          <td className="py-3.5 pr-4 text-[#cfeee0]/80 max-w-[200px] truncate">
                            {lead.address}
                          </td>
                          <td className="py-3.5 pr-4 whitespace-nowrap">
                            <span
                              className={
                                lead.sheetSynced ? 'text-[#e5c579] font-medium' : 'text-[#cfeee0]/60'
                              }
                            >
                              {lead.sheetSynced ? 'Synced to Sheet' : 'Pending Sync'}
                            </span>
                          </td>
                          <td className="py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyWhatsappPitch(lead)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#fbf8f3] bg-[#061d14] hover:bg-[#1a5a40] border border-[#e5c579]/25 rounded cursor-pointer"
                              >
                                {copiedWaId === lead.id ? (
                                  <Check className="w-3 h-3 text-[#e5c579]" />
                                ) : (
                                  <Copy className="w-3 h-3 text-[#e5c579]" />
                                )}
                                <span>
                                  {copiedWaId === lead.id ? 'Copied Pitch' : 'WhatsApp Pitch'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestDeleteEntry(lead)}
                                title="Delete entry"
                                aria-label={`Delete entry ${lead.ticketCode}`}
                                className="inline-flex items-center justify-center p-1.5 text-red-200/80 hover:text-red-100 bg-[#061d14] hover:bg-red-950/60 border border-red-400/25 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: VIVAH UTSAV SALES & LEAD GROWTH PLAYBOOK */}
        {activeTab === 'growth' && (
          <div className="mt-8 space-y-8">
            {/* Live Demand Intelligence from Registered Customers */}
            <div className="bg-[#0b2f20] border border-[#e5c579]/25 rounded-xl p-6 sm:p-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e5c579]/15 pb-5">
                <div>
                  <p className="text-xs font-medium text-[#e5c579]">Live Customer Demand</p>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#fbf8f3]">
                    Which Bridal Jewellery Is Getting Most Leads?
                  </h2>
                </div>
                <span className="font-mono-num text-xs text-[#cfeee0]/80">
                  Based on {registrations.length} verified entries
                </span>
              </div>

              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {categoryBreakdown.map(([cat, count]) => {
                  const pct =
                    registrations.length > 0
                      ? Math.round((count / registrations.length) * 100)
                      : 0;
                  return (
                    <div
                      key={cat}
                      className="rounded-lg bg-[#061d14] border border-[#e5c579]/20 p-4"
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-[#fbf8f3] truncate">{cat}</span>
                        <span className="font-mono-num font-semibold text-[#e5c579] shrink-0">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#0b2f20] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#c89d47] to-[#e5c579] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4 Proven Hinglish Sales & Lead Multiplier Strategies */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {VIVAH_GROWTH_PLAYBOOK.map((tactic) => (
                <article
                  key={tactic.index}
                  className="bg-[#fbf8f3] text-[#0d1511] rounded-xl p-6 sm:p-7 border border-[#e5c579]/60 shadow-lg flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-[#8c671c] font-semibold">
                      <span>{tactic.index}. Vivah Utsav Growth Tactic</span>
                      <span>{tactic.impactMetric}</span>
                    </div>
                    <h3 className="mt-2 font-display text-2xl font-bold text-[#0b2f20]">
                      {tactic.title}
                    </h3>
                    <p className="mt-2.5 text-sm text-[#2f3b35] leading-relaxed">
                      {tactic.hinglishSummary}
                    </p>
                    <ul className="mt-4 space-y-2 text-xs text-[#4a5750] border-t border-[#0d1511]/10 pt-4">
                      {tactic.executionSteps.map((step, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-[#8c671c] mt-0.5 shrink-0" />
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Custom Confirmation Modal (no window.confirm) */}
      {confirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#fbf8f3] text-[#0d1511] rounded-xl border border-[#c89d47] p-6 shadow-2xl">
            <h3 className="font-display text-2xl font-bold text-[#0b2f20]">
              {confirmModal.title}
            </h3>
            <p className="mt-2 text-sm text-[#4a5750] leading-relaxed">
              {confirmModal.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 text-xs font-medium text-[#0d1511] bg-[#f3ede2] hover:bg-[#e5dccb] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => confirmModal.onConfirm()}
                className="px-4 py-2 text-xs font-semibold text-[#fbf8f3] bg-[#0b2f20] hover:bg-[#11402c] rounded-lg cursor-pointer"
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
