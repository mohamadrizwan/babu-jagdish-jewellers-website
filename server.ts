import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface RegistrationRecord {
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

interface CampaignSettingsRecord {
  spreadsheetId: string;
  spreadsheetName: string;
  sheetTabName: string;
  webhookUrl: string;
  drawDate: string;
  campaignTitle: string;
}

interface StoreData {
  registrations: RegistrationRecord[];
  settings: CampaignSettingsRecord;
}

const DATA_DIR = path.resolve(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'vivah-utsav.json');
const FIREBASE_CONFIG_FILE = path.resolve(__dirname, 'firebase-applet-config.json');

const ADMIN_EMAILS = new Set(['babujagdishjewellers@gmail.com']);

function getFirebaseApiKey(): string {
  try {
    const raw = fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as { apiKey?: string };
    return parsed.apiKey || '';
  } catch {
    return '';
  }
}

async function verifyAdminToken(authHeader?: string): Promise<string | null> {
  const match = String(authHeader || '').match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) return null;

  const apiKey = getFirebaseApiKey();
  if (!apiKey) return null;

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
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

async function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    res.status(401).json({ error: 'Authentication required for Merchant Studio.' });
    return;
  }

  const apiKey = getFirebaseApiKey();
  if (!apiKey) {
    res.status(500).json({ error: 'Authentication service is not configured.' });
    return;
  }

  const email = await verifyAdminToken(authHeader);
  if (!email) {
    res.status(403).json({
      error: 'Access denied. Only the authorized Babu Jagdish Jewellers admin can access Merchant Studio.',
    });
    return;
  }

  next();
}

const DEFAULT_STORE: StoreData = {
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

function readStore(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_STORE, null, 2), 'utf-8');
      return structuredClone(DEFAULT_STORE);
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      registrations: Array.isArray(parsed.registrations) ? parsed.registrations : [],
      settings: {
        ...DEFAULT_STORE.settings,
        ...(parsed.settings || {}),
      },
    };
  } catch (err) {
    console.error('Failed to read store:', err);
    return structuredClone(DEFAULT_STORE);
  }
}

function writeStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DATA_FILE);
}

function normalizeIndianMobile(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) {
    return null;
  }
  return ten;
}

function maskMobile(mobile: string): string {
  if (mobile.length !== 10) return '**********';
  return `${mobile.slice(0, 2)}••••${mobile.slice(-4)}`;
}

function generateTicketCode(existingCount: number): string {
  const seq = String(existingCount + 101).padStart(4, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `BJJ-VU-${seq}-${suffix}`;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const ZIP_IGNORED_NAMES = new Set(['node_modules', 'dist', '.aistudio', '.git', '.env']);

function collectProjectFiles(rootDir: string, currentDir = rootDir): string[] {
  const results: string[] = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (ZIP_IGNORED_NAMES.has(entry.name)) continue;
    if (entry.name.endsWith('.zip') || entry.name.endsWith('.tmp')) continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectProjectFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function createProjectZipBuffer(rootDir: string): Buffer {
  const files = collectProjectFiles(rootDir);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const fullPath of files) {
    const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
    const nameBuf = Buffer.from(relPath, 'utf8');
    const rawData = fs.readFileSync(fullPath);
    const compressed = zlib.deflateRawSync(rawData, { level: 6 });
    const crc = crc32Buffer(rawData);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5421, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, compressed);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Public campaign summary for QR landing view
  app.get('/api/campaign', (_req, res) => {
    const store = readStore();
    const winner = store.registrations.find((r) => r.isWinner) || null;
    res.json({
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
    });
  });

  // Check if a device or phone number is already registered (one-time lock check)
  app.get('/api/registrations/check', (req, res) => {
    const store = readStore();
    const deviceToken = String(req.query.deviceToken || '').trim();
    const rawContact = String(req.query.contact || '').trim();
    const normalized = rawContact ? normalizeIndianMobile(rawContact) : null;

    const match = store.registrations.find(
      (r) =>
        (deviceToken && r.deviceToken === deviceToken) ||
        (normalized && r.contact === normalized)
    );

    if (!match) {
      res.json({ registered: false, entry: null });
      return;
    }

    res.json({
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
    });
  });

  // Register a new customer (strictly 1 registration per mobile & per device)
  app.post('/api/registrations', async (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const rawContact = String(body.contact || '').trim();
    const address = String(body.address || '').trim();
    const favoriteJewellery = String(body.favoriteJewellery || '').trim();
    const weddingMonth = String(body.weddingMonth || '').trim() || 'Not specified';
    const source = String(body.source || 'qr-direct').trim().slice(0, 60);
    const deviceToken = String(body.deviceToken || '').trim().slice(0, 128);

    if (name.length < 2 || name.length > 100) {
      res.status(400).json({ error: 'Please enter a valid full name (at least 2 characters).' });
      return;
    }

    const contact = normalizeIndianMobile(rawContact);
    if (!contact) {
      res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }

    if (address.length < 4 || address.length > 260) {
      res.status(400).json({ error: 'Please enter your complete address or city/locality.' });
      return;
    }

    if (!favoriteJewellery) {
      res.status(400).json({ error: 'Please select your favorite jewellery category.' });
      return;
    }

    const store = readStore();
    const wantsOwnerBypass = body.ownerTestBypass === true;
    const verifiedOwnerEmail = wantsOwnerBypass
      ? await verifyAdminToken(req.headers.authorization)
      : null;
    const isVerifiedOwnerTest = Boolean(wantsOwnerBypass && verifiedOwnerEmail);

    if (!isVerifiedOwnerTest) {
      const duplicateByContact = store.registrations.find((r) => r.contact === contact);
      const duplicateByDevice = deviceToken
        ? store.registrations.find((r) => r.deviceToken === deviceToken)
        : undefined;

      const existing = duplicateByContact || duplicateByDevice;
      if (existing) {
        res.status(409).json({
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
        });
        return;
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
    writeStore(store);

    // Optional unattended Google Apps Script webhook relay if configured by merchant
    if (store.settings.webhookUrl && store.settings.webhookUrl.startsWith('https://')) {
      try {
        const hookRes = await fetch(store.settings.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newEntry),
        });
        if (hookRes.ok) {
          const updated = readStore();
          const idx = updated.registrations.findIndex((r) => r.id === newEntry.id);
          if (idx !== -1) {
            updated.registrations[idx].sheetSynced = true;
            writeStore(updated);
            newEntry.sheetSynced = true;
          }
        }
      } catch (err) {
        console.warn('Webhook relay skipped:', err);
      }
    }

    res.status(201).json({
      entry: newEntry,
      totalEntries: store.registrations.length,
    });
  });

  // Merchant admin endpoints (strictly protected by verified admin auth)
  app.get('/api/admin/registrations', requireAdmin, (_req, res) => {
    const store = readStore();
    res.json({
      registrations: store.registrations,
      settings: store.settings,
    });
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const body = req.body || {};
    const store = readStore();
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
    writeStore(store);
    res.json({ settings: store.settings });
  });

  app.post('/api/admin/mark-synced', requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    if (ids.length === 0) {
      res.json({ updated: 0 });
      return;
    }
    const idSet = new Set(ids);
    const store = readStore();
    let updated = 0;
    for (const reg of store.registrations) {
      if (idSet.has(reg.id) && !reg.sheetSynced) {
        reg.sheetSynced = true;
        updated += 1;
      }
    }
    writeStore(store);
    res.json({ updated });
  });

  app.post('/api/admin/draw-winner', requireAdmin, (_req, res) => {
    const store = readStore();
    const eligible = store.registrations.filter((r) => !r.isWinner);
    if (eligible.length === 0) {
      res.status(400).json({ error: 'No eligible entries available for the lucky draw.' });
      return;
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

    writeStore(store);
    res.json({
      winner: {
        ...chosen,
        isWinner: true,
        drawnAt: now,
      },
    });
  });

  app.post('/api/admin/reset-draw', requireAdmin, (_req, res) => {
    const store = readStore();
    for (const reg of store.registrations) {
      reg.isWinner = false;
      reg.drawnAt = null;
    }
    writeStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/admin/registrations/:id', requireAdmin, (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const store = readStore();
    const before = store.registrations.length;
    store.registrations = store.registrations.filter((r) => r.id !== targetId);
    if (store.registrations.length === before) {
      res.status(404).json({ error: 'Registration entry not found.' });
      return;
    }
    writeStore(store);
    res.json({ ok: true, totalEntries: store.registrations.length });
  });

  app.post('/api/admin/clear-entries', requireAdmin, (_req, res) => {
    const store = readStore();
    store.registrations = [];
    writeStore(store);
    res.json({ ok: true, totalEntries: 0 });
  });

  app.get('/api/admin/project-zip', requireAdmin, (_req, res) => {
    try {
      const zipBuffer = createProjectZipBuffer(__dirname);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="babu-jagdish-jewellers-vivah-utsav.zip"'
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      console.error('Failed to build project zip:', err);
      res.status(500).json({ error: 'Unable to create project zip archive.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Babu Jagdish Jewellers Vivah Utsav server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
