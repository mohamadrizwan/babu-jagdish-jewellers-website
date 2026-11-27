import crypto from 'crypto';

export interface RegistrationRecord {
  id: string;
  ticketCode: string;
  name: string;
  contact: string;
  address: string;
  favoriteJewellery: string;
  weddingMonth: string;
  source: string;
  deviceToken: string;
  createdAt: string;
  sheetSynced: boolean;
  isWinner: boolean;
  drawnAt: string | null;
}

export interface CampaignSettingsRecord {
  spreadsheetId: string;
  spreadsheetName: string;
  sheetTabName: string;
  webhookUrl: string;
  drawDate: string;
  campaignTitle: string;
}

export interface StoreData {
  registrations: RegistrationRecord[];
  settings: CampaignSettingsRecord;
}

export interface StoreAdapter {
  read: () => Promise<StoreData>;
  write: (data: StoreData) => Promise<void>;
}

export const ADMIN_EMAILS = new Set([
  'babujagdishjewller@gmail.com',
  'babujagdishjewellers@gmail.com',
]);

export const DEFAULT_STORE: StoreData = {
  registrations: [],
  settings: {
    spreadsheetId: '',
    spreadsheetName: '',
    sheetTabName: '',
    webhookUrl: '',
    drawDate: '2027-01-01',
    campaignTitle: 'Vivah Utsav Solitaire Diamond Ring Draw',
  },
};

export function normalizeStoreData(parsed: Partial<StoreData> | null | undefined): StoreData {
  if (!parsed || typeof parsed !== 'object') {
    return structuredClone(DEFAULT_STORE);
  }
  return {
    registrations: Array.isArray(parsed.registrations) ? parsed.registrations : [],
    settings: {
      ...DEFAULT_STORE.settings,
      ...(parsed.settings || {}),
    },
  };
}

export function normalizeIndianMobile(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) {
    return null;
  }
  return ten;
}

export function maskMobile(mobile: string): string {
  if (mobile.length !== 10) return '**********';
  return `${mobile.slice(0, 2)}••••${mobile.slice(-4)}`;
}

export function generateTicketCode(existingCount: number): string {
  const seq = String(existingCount + 101).padStart(4, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `BJJ-VU-${seq}-${suffix}`;
}

export async function verifyAdminToken(
  authHeader: string | null | undefined,
  firebaseApiKey: string
): Promise<string | null> {
  const match = String(authHeader || '').match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1] || !firebaseApiKey) return null;

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: match[1] }),
      }
    );

    if (!verifyRes.ok) return null;

    const data = (await verifyRes.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const email = (data.users?.[0]?.email || '').trim().toLowerCase();
    if (!email || !ADMIN_EMAILS.has(email)) return null;
    return email;
  } catch {
    return null;
  }
}

export interface ApiRequestInput {
  method: string;
  routePath: string;
  query: URLSearchParams;
  authorizationHeader?: string | null;
  body: Record<string, unknown>;
  storeAdapter: StoreAdapter;
  firebaseApiKey: string;
  buildProjectZip?: () => Buffer;
}

export interface ApiResponseOutput {
  status: number;
  json?: unknown;
  rawBuffer?: Buffer;
  headers?: Record<string, string>;
}

async function authorizeAdmin(
  authHeader: string | null | undefined,
  firebaseApiKey: string
): Promise<ApiResponseOutput | null> {
  const match = String(authHeader || '').match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return {
      status: 401,
      json: { error: 'Authentication required for Merchant Studio.' },
    };
  }
  if (!firebaseApiKey) {
    return {
      status: 500,
      json: { error: 'Authentication service is not configured.' },
    };
  }
  const email = await verifyAdminToken(authHeader, firebaseApiKey);
  if (!email) {
    return {
      status: 403,
      json: {
        error:
          'Access denied. Only the authorized Babu Jagdish Jewellers admin can access Merchant Studio.',
      },
    };
  }
  return null;
}

export async function handleCampaignApi(input: ApiRequestInput): Promise<ApiResponseOutput> {
  const method = input.method.toUpperCase();
  const route = input.routePath === '/' ? '/' : input.routePath.replace(/\/+$/, '');

  if (method === 'GET' && route === '/health') {
    return {
      status: 200,
      json: { ok: true, timestamp: new Date().toISOString() },
    };
  }

  if (method === 'GET' && route === '/campaign') {
    const store = await input.storeAdapter.read();
    const winner = store.registrations.find((r) => r.isWinner) || null;
    return {
      status: 200,
      json: {
        totalEntries: store.registrations.length,
        drawDate: store.settings.drawDate,
        campaignTitle: store.settings.campaignTitle,
        winner: winner
          ? {
              ticketCode: winner.ticketCode,
              name: winner.name,
              maskedContact: maskMobile(winner.contact),
              favoriteJewellery: winner.favoriteJewellery,
              drawnAt: winner.drawnAt,
            }
          : null,
      },
    };
  }

  if (method === 'GET' && route === '/registrations/check') {
    const store = await input.storeAdapter.read();
    const deviceToken = String(input.query.get('deviceToken') || '').trim();
    const rawContact = String(input.query.get('contact') || '').trim();
    const normalized = rawContact ? normalizeIndianMobile(rawContact) : null;

    const match = store.registrations.find(
      (r) =>
        (deviceToken && r.deviceToken === deviceToken) ||
        (normalized && r.contact === normalized)
    );

    if (!match) {
      return { status: 200, json: { registered: false, entry: null } };
    }

    return {
      status: 200,
      json: {
        registered: true,
        entry: {
          id: match.id,
          ticketCode: match.ticketCode,
          name: match.name,
          contact: match.contact,
          address: match.address,
          favoriteJewellery: match.favoriteJewellery,
          weddingMonth: match.weddingMonth,
          createdAt: match.createdAt,
          isWinner: match.isWinner,
        },
      },
    };
  }

  if (method === 'POST' && route === '/registrations') {
    const body = input.body || {};
    const name = String(body.name || '').trim();
    const rawContact = String(body.contact || '').trim();
    const address = String(body.address || '').trim();
    const favoriteJewellery = String(body.favoriteJewellery || '').trim();
    const weddingMonth = String(body.weddingMonth || '').trim() || 'Not specified';
    const source = String(body.source || 'qr-direct').trim().slice(0, 60);
    const deviceToken = String(body.deviceToken || '').trim().slice(0, 128);

    if (name.length < 2 || name.length > 100) {
      return {
        status: 400,
        json: { error: 'Please enter a valid full name (at least 2 characters).' },
      };
    }

    const contact = normalizeIndianMobile(rawContact);
    if (!contact) {
      return {
        status: 400,
        json: { error: 'Please enter a valid 10-digit Indian mobile number.' },
      };
    }

    if (address.length < 4 || address.length > 260) {
      return {
        status: 400,
        json: { error: 'Please enter your complete address or city/locality.' },
      };
    }

    if (!favoriteJewellery) {
      return {
        status: 400,
        json: { error: 'Please select your favorite jewellery category.' },
      };
    }

    const store = await input.storeAdapter.read();
    const wantsOwnerBypass = body.ownerTestBypass === true;
    const verifiedOwnerEmail = wantsOwnerBypass
      ? await verifyAdminToken(input.authorizationHeader, input.firebaseApiKey)
      : null;
    const isVerifiedOwnerTest = Boolean(wantsOwnerBypass && verifiedOwnerEmail);

    if (!isVerifiedOwnerTest) {
      const duplicateByContact = store.registrations.find((r) => r.contact === contact);
      const duplicateByDevice = deviceToken
        ? store.registrations.find((r) => r.deviceToken === deviceToken)
        : undefined;

      const existing = duplicateByContact || duplicateByDevice;
      if (existing) {
        return {
          status: 409,
          json: {
            error: duplicateByContact
              ? 'This mobile number is already registered. Only one registration per customer is permitted.'
              : 'This device has already completed a registration. Only one registration per person is permitted.',
            existingEntry: {
              id: existing.id,
              ticketCode: existing.ticketCode,
              name: existing.name,
              contact: existing.contact,
              address: existing.address,
              favoriteJewellery: existing.favoriteJewellery,
              weddingMonth: existing.weddingMonth,
              createdAt: existing.createdAt,
              isWinner: existing.isWinner,
            },
          },
        };
      }
    }

    const newEntry: RegistrationRecord = {
      id: crypto.randomUUID(),
      ticketCode: generateTicketCode(store.registrations.length),
      name,
      contact,
      address,
      favoriteJewellery,
      weddingMonth,
      source: isVerifiedOwnerTest ? `${source} (owner-test)` : source,
      deviceToken: isVerifiedOwnerTest
        ? `owner-test-${crypto.randomUUID()}`
        : deviceToken || `srv-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
      sheetSynced: false,
      isWinner: false,
      drawnAt: null,
    };

    store.registrations.unshift(newEntry);
    await input.storeAdapter.write(store);

    if (store.settings.webhookUrl && store.settings.webhookUrl.startsWith('https://')) {
      try {
        const hookRes = await fetch(store.settings.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newEntry),
        });
        if (hookRes.ok) {
          const updated = await input.storeAdapter.read();
          const idx = updated.registrations.findIndex((r) => r.id === newEntry.id);
          if (idx !== -1) {
            updated.registrations[idx].sheetSynced = true;
            await input.storeAdapter.write(updated);
            newEntry.sheetSynced = true;
          }
        }
      } catch {
        // Ignore transient webhook failure
      }
    }

    return {
      status: 201,
      json: {
        entry: newEntry,
        totalEntries: store.registrations.length,
      },
    };
  }

  // Admin-protected routes below
  if (route.startsWith('/admin/')) {
    const authFail = await authorizeAdmin(input.authorizationHeader, input.firebaseApiKey);
    if (authFail) return authFail;

    if (method === 'GET' && route === '/admin/registrations') {
      const store = await input.storeAdapter.read();
      return {
        status: 200,
        json: {
          registrations: store.registrations,
          settings: store.settings,
        },
      };
    }

    if (method === 'POST' && route === '/admin/settings') {
      const body = input.body || {};
      const store = await input.storeAdapter.read();
      store.settings = {
        spreadsheetId:
          typeof body.spreadsheetId === 'string'
            ? body.spreadsheetId.trim()
            : store.settings.spreadsheetId,
        spreadsheetName:
          typeof body.spreadsheetName === 'string'
            ? body.spreadsheetName.trim()
            : store.settings.spreadsheetName,
        sheetTabName:
          typeof body.sheetTabName === 'string'
            ? body.sheetTabName.trim()
            : store.settings.sheetTabName,
        webhookUrl:
          typeof body.webhookUrl === 'string'
            ? body.webhookUrl.trim()
            : store.settings.webhookUrl,
        drawDate:
          typeof body.drawDate === 'string'
            ? body.drawDate.trim()
            : store.settings.drawDate,
        campaignTitle:
          typeof body.campaignTitle === 'string'
            ? body.campaignTitle.trim()
            : store.settings.campaignTitle,
      };
      await input.storeAdapter.write(store);
      return { status: 200, json: { settings: store.settings } };
    }

    if (method === 'POST' && route === '/admin/mark-synced') {
      const ids = Array.isArray(input.body?.ids) ? (input.body.ids as string[]) : [];
      if (ids.length === 0) {
        return { status: 200, json: { updated: 0 } };
      }
      const idSet = new Set(ids);
      const store = await input.storeAdapter.read();
      let updated = 0;
      for (const reg of store.registrations) {
        if (idSet.has(reg.id) && !reg.sheetSynced) {
          reg.sheetSynced = true;
          updated += 1;
        }
      }
      await input.storeAdapter.write(store);
      return { status: 200, json: { updated } };
    }

    if (method === 'POST' && route === '/admin/draw-winner') {
      const store = await input.storeAdapter.read();
      const eligible = store.registrations.filter((r) => !r.isWinner);
      if (eligible.length === 0) {
        return {
          status: 400,
          json: { error: 'No eligible entries available for the lucky draw.' },
        };
      }

      const randomIndex = crypto.randomInt(0, eligible.length);
      const chosen = eligible[randomIndex];
      const now = new Date().toISOString();

      for (const reg of store.registrations) {
        if (reg.id === chosen.id) {
          reg.isWinner = true;
          reg.drawnAt = now;
        }
      }

      await input.storeAdapter.write(store);
      return {
        status: 200,
        json: {
          winner: {
            ...chosen,
            isWinner: true,
            drawnAt: now,
          },
        },
      };
    }

    if (method === 'POST' && route === '/admin/reset-draw') {
      const store = await input.storeAdapter.read();
      for (const reg of store.registrations) {
        reg.isWinner = false;
        reg.drawnAt = null;
      }
      await input.storeAdapter.write(store);
      return { status: 200, json: { ok: true } };
    }

    if (method === 'DELETE' && route.startsWith('/admin/registrations/')) {
      const targetId = decodeURIComponent(route.slice('/admin/registrations/'.length)).trim();
      const store = await input.storeAdapter.read();
      const before = store.registrations.length;
      store.registrations = store.registrations.filter((r) => r.id !== targetId);
      if (store.registrations.length === before) {
        return { status: 404, json: { error: 'Registration entry not found.' } };
      }
      await input.storeAdapter.write(store);
      return { status: 200, json: { ok: true, totalEntries: store.registrations.length } };
    }

    if (method === 'POST' && route === '/admin/clear-entries') {
      const store = await input.storeAdapter.read();
      store.registrations = [];
      await input.storeAdapter.write(store);
      return { status: 200, json: { ok: true, totalEntries: 0 } };
    }

    if (method === 'GET' && route === '/admin/project-zip') {
      if (!input.buildProjectZip) {
        return {
          status: 400,
          json: {
            error:
              'Project source ZIP download is available when running on the local or AI Studio server.',
          },
        };
      }
      const zipBuffer = input.buildProjectZip();
      return {
        status: 200,
        rawBuffer: zipBuffer,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="babu-jagdish-jewellers-vivah-utsav.zip"',
          'Content-Length': String(zipBuffer.length),
        },
      };
    }
  }

  return {
    status: 404,
    json: { error: `API route not found: ${method} ${route}` },
  };
}
