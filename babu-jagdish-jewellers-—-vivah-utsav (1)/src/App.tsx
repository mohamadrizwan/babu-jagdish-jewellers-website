import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { Award, Instagram, Lock, LogOut, Phone, ShieldAlert, ShieldCheck } from 'lucide-react';
import MerchantStudio from './components/MerchantStudio';
import RegistrationTicket from './components/RegistrationTicket';
import ScrollRingStage from './components/ScrollRingStage';
import { JEWELLERY_OPTIONS } from './data/jewelleryCatalog';
import { apiUrl } from './lib/api';
import {
  initGoogleAuth,
  isAuthorizedAdminEmail,
  signInWithGoogleForSheets,
  signOutGoogle,
} from './lib/googleSheets';
import type { CampaignSettings, PublicCampaignSummary, RegistrationEntry } from './types';

class StudioErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-8 text-center">
          <div className="max-w-md bg-[#0b2f20] border border-[#e5c579]/40 rounded-xl p-6">
            <h2 className="font-display text-2xl font-bold text-[#fbf8f3]">
              Unable to load section
            </h2>
            <p className="mt-2 text-xs text-red-200">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 text-xs font-semibold text-[#061d14] bg-[#e5c579] rounded-lg cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type AppView = 'customer' | 'studio';

const DEFAULT_SETTINGS: CampaignSettings = {
  spreadsheetId: '',
  spreadsheetName: '',
  sheetTabName: '',
  webhookUrl: '',
  drawDate: '2027-01-01',
  campaignTitle: 'Vivah Utsav Solitaire Diamond Ring Draw',
};

function isStudioUrlRequested(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'studio' || window.location.hash === '#studio';
}

export default function App() {
  const [view, setView] = useState<AppView>(() =>
    isStudioUrlRequested() ? 'studio' : 'customer'
  );

  const [qrSource, setQrSource] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('src') || 'qr-direct';
  });

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [settings, setSettings] = useState<CampaignSettings>(DEFAULT_SETTINGS);
  const [campaign, setCampaign] = useState<PublicCampaignSummary>({
    totalEntries: 0,
    drawDate: DEFAULT_SETTINGS.drawDate,
    campaignTitle: DEFAULT_SETTINGS.campaignTitle,
    winner: null,
  });

  const isAdmin = isAuthorizedAdminEmail(authUser?.email);

  useEffect(() => {
    const unsub = initGoogleAuth((user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Support browser back/forward, #studio navigation, and owner keyboard shortcut (Ctrl/Cmd + Shift + M)
  useEffect(() => {
    const syncFromUrl = () => {
      setView(isStudioUrlRequested() ? 'studio' : 'customer');
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setView('studio');
        const url = new URL(window.location.href);
        url.searchParams.set('mode', 'studio');
        window.history.replaceState({}, '', url.toString());
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const loadCampaign = useCallback(async () => {
    try {
      const pubRes = await fetch(apiUrl('/api/campaign'));
      if (pubRes.ok) {
        const pub = (await pubRes.json()) as PublicCampaignSummary;
        setCampaign(pub);
        setSettings((prev) => ({
          ...prev,
          drawDate: pub.drawDate || prev.drawDate,
          campaignTitle: pub.campaignTitle || prev.campaignTitle,
        }));
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    loadCampaign();
  }, [loadCampaign]);

  const scrollToSection = (id: string) => {
    if (view !== 'customer') {
      setView('customer');
      const url = new URL(window.location.href);
      url.searchParams.delete('mode');
      url.hash = id;
      window.history.replaceState({}, '', url.toString());
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleRegistered = (_entry: RegistrationEntry, totalEntries: number) => {
    setCampaign((prev) => ({
      ...prev,
      totalEntries,
    }));
  };

  const handleOpenCustomerPreview = (previewSrc?: string) => {
    if (previewSrc) setQrSource(previewSrc);
    loadCampaign();
    setView('customer');
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    url.hash = 'register';
    window.history.replaceState({}, '', url.toString());
    setTimeout(() => {
      document.getElementById('register')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleAdminSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await signInWithGoogleForSheets();
      if (res?.user && !isAuthorizedAdminEmail(res.user.email)) {
        setAuthError(
          `Signed in as ${res.user.email}. Only the authorized Babu Jagdish Jewellers admin account is allowed.`
        );
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed or was cancelled.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    await signOutGoogle();
    setAuthUser(null);
    setAuthError(null);
  };

  return (
    <div className="min-h-screen bg-[#061d14] text-[#fbf8f3] flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar: Customers see ONLY Campaign, Collections, Register */}
      <header className="fixed top-0 inset-x-0 z-40 bg-[#061d14]/85 backdrop-blur-md border-b border-[#e5c579]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('customer');
              const url = new URL(window.location.href);
              url.searchParams.delete('mode');
              url.hash = '';
              window.history.replaceState({}, '', url.toString());
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="mr-auto font-display text-xl sm:text-2xl font-bold tracking-tight text-[#fbf8f3] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Babu Jagdish Jewellers
          </button>

          {/* Zone 2: Right-aligned public customer links ONLY: Campaign, Collections, Register */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#cfeee0]/85 ml-auto"
          >
            <button
              type="button"
              onClick={() => {
                setView('customer');
                const url = new URL(window.location.href);
                url.searchParams.delete('mode');
                url.hash = '';
                window.history.replaceState({}, '', url.toString());
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-[#e5c579] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Campaign
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('collections')}
              className="hover:text-[#e5c579] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Collections
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('register')}
              className="hover:text-[#e5c579] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Register
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {view === 'customer' ? (
              <button
                type="button"
                onClick={() => scrollToSection('register')}
                className="px-4 py-2 text-xs font-semibold text-[#061d14] bg-[#e5c579] hover:bg-[#f0d693] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Enter Draw
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenCustomerPreview()}
                className="px-4 py-2 text-xs font-semibold text-[#fbf8f3] bg-[#11402c] hover:bg-[#1a5a40] border border-[#e5c579]/35 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Customer View
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {view === 'studio' ? (
          !authReady ? (
            <div className="min-h-[80vh] flex items-center justify-center pt-20 px-4">
              <p className="text-sm text-[#cfeee0]/80">Verifying Merchant Studio session...</p>
            </div>
          ) : isAdmin ? (
            <StudioErrorBoundary>
              <MerchantStudio
                settings={settings}
                onSettingsUpdated={setSettings}
                onSwitchToCustomerView={handleOpenCustomerPreview}
              />
            </StudioErrorBoundary>
          ) : (
            /* Private Merchant Studio Authentication Gate */
            <section className="min-h-[85vh] flex items-center justify-center pt-24 pb-16 px-4">
              <div className="w-full max-w-md bg-[#0b2f20] border border-[#e5c579]/40 rounded-2xl p-8 shadow-[0_28px_70px_rgba(0,0,0,0.55)] text-center">
                <div className="w-12 h-12 rounded-xl bg-[#061d14] border border-[#e5c579]/35 text-[#e5c579] flex items-center justify-center mx-auto">
                  {authUser ? <ShieldAlert className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
                </div>
                <p className="mt-4 text-xs font-semibold tracking-wide text-[#e5c579]">
                  Private Admin Access · Babu Jagdish Jewellers
                </p>
                <h1 className="mt-2 font-display text-3xl font-bold text-[#fbf8f3]">
                  Merchant Studio
                </h1>

                {authUser ? (
                  <div className="mt-4 space-y-4">
                    <p className="text-sm text-red-200 bg-red-950/50 border border-red-400/40 rounded-lg p-3.5 leading-relaxed">
                      Signed in as <strong>{authUser.email}</strong>. Access is restricted to the
                      authorized store admin (<span className="font-mono-num">babujagdishjewller@gmail.com</span>).
                    </p>
                    <button
                      type="button"
                      onClick={handleAdminSignOut}
                      className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-xs font-semibold text-[#fbf8f3] bg-[#061d14] hover:bg-[#11402c] border border-[#e5c579]/35 rounded-lg cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sign Out & Switch Admin Account</span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 space-y-5">
                    <p className="text-sm text-[#cfeee0]/85 leading-relaxed">
                      Sign in with the authorized Google admin account to manage QR standees,
                      Google Sheets sync, and the Solitaire Diamond Ring Lucky Draw.
                    </p>
                    {authError && (
                      <p className="text-xs text-red-200 bg-red-950/50 border border-red-400/40 rounded-lg p-3">
                        {authError}
                      </p>
                    )}
                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={handleAdminSignIn}
                        className="gsi-material-button"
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
                            {authBusy ? 'Verifying...' : 'Sign in with Google'}
                          </span>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )
        ) : (
          <>
            {/* 1. Scroll-Driven Ring Dive Showcase */}
            <ScrollRingStage
              totalEntries={campaign.totalEntries}
              drawDate={settings.drawDate}
              onJumpToRegister={() => scrollToSection('register')}
            />

            {/* Winner Announcement Strip (only visible after draw winner is selected) */}
            {campaign.winner && (
              <section
                aria-label="Official Vivah Utsav Winner"
                className="bg-[#f3ede2] text-[#0d1511] border-y border-[#c89d47] py-6 px-4 sm:px-8"
              >
                <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-[#0b2f20] text-[#e5c579] flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#8c671c]">
                        Vivah Utsav Solitaire Diamond Ring Winner Announced
                      </p>
                      <p className="font-display text-2xl font-bold text-[#0b2f20]">
                        {campaign.winner.name} ·{' '}
                        <span className="font-mono-num text-base">{campaign.winner.ticketCode}</span>
                      </p>
                    </div>
                  </div>
                  <p className="font-mono-num text-xs text-[#4a5750]">
                    Verified Mobile: +91 {campaign.winner.maskedContact}
                  </p>
                </div>
              </section>
            )}

            {/* 2. Punched Privilege Ticket Registration (Strict 1-Time Entry) */}
            <RegistrationTicket
              settings={settings}
              qrSource={qrSource}
              isAdmin={isAdmin}
              onRegistered={handleRegistered}
            />

            {/* 3. Vivah Utsav Signature Jewellery Showcase */}
            <section
              id="collections"
              className="bg-[#fbf8f3] text-[#0d1511] py-16 sm:py-24 px-4 sm:px-8 border-t border-[#0d1511]/10"
            >
              <div className="max-w-6xl mx-auto">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10 sm:mb-14">
                  <div>
                    <p className="text-xs font-semibold text-[#8c671c] tracking-wide">
                      Babu Jagdish Jewellers · Bridal Craftsmanship
                    </p>
                    <h2 className="mt-1.5 font-display text-3xl sm:text-5xl font-semibold text-[#0b2f20] text-balance">
                      Vivah Utsav Curated Highlights
                    </h2>
                  </div>
                  <p className="text-sm text-[#4a5750] max-w-md">
                    BIS 916 HUID Hallmarked Gold & IGI Certified Natural Diamonds crafted for Indian
                    bridal heritage.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
                  {JEWELLERY_OPTIONS.slice(0, 3).map((item) => (
                    <article
                      key={item.id}
                      className="group bg-white rounded-xl border border-[#0d1511]/10 overflow-hidden shadow-sm hover:-translate-y-0.5 hover:shadow-md transition-all"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-[#0b2f20]">
                        <img
                          src={item.image}
                          alt={item.id}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      </div>
                      <div className="p-5">
                        <p className="text-xs font-medium text-[#8c671c]">{item.hindiTag}</p>
                        <h3 className="mt-1 font-display text-2xl font-bold text-[#0b2f20]">
                          {item.id}
                        </h3>
                        <p className="mt-1 text-xs text-[#59665f]">{item.subtitle}</p>
                        <p className="mt-3 text-sm text-[#2f3b35] leading-relaxed">
                          {item.craftNote}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Quiet Luxury Footer — Viewers see only Campaign, Collections, Register */}
      <footer className="bg-[#061d14] border-t border-[#e5c579]/20 py-10 px-4 sm:px-8 text-xs text-[#cfeee0]/75">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <p className="font-display text-xl font-semibold text-[#fbf8f3]">
              Babu Jagdish Jewellers
            </p>
            <p className="mt-1 flex items-center gap-2 text-[#cfeee0]/70">
              <ShieldCheck className="w-3.5 h-3.5 text-[#e5c579]" />
              <span>BIS 916 HUID Hallmarked · IGI Certified Solitaires · Vivah Utsav 2027</span>
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#cfeee0]/85">
              <a
                href="tel:+917307339339"
                className="inline-flex items-center gap-1.5 hover:text-[#e5c579] transition-colors font-mono-num"
              >
                <Phone className="w-3.5 h-3.5 text-[#e5c579]" />
                <span>73073-39339</span>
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
          <div className="flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={() => scrollToSection('collections')}
              className="hover:text-[#e5c579] transition-colors cursor-pointer"
            >
              Collections
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('register')}
              className="hover:text-[#e5c579] transition-colors cursor-pointer"
            >
              Register
            </button>
            <span
              onClick={(e) => {
                if (e.detail >= 3) {
                  setView('studio');
                  const url = new URL(window.location.href);
                  url.searchParams.set('mode', 'studio');
                  window.history.replaceState({}, '', url.toString());
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="select-none"
            >
              © 2027 Babu Jagdish Jewellers
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
