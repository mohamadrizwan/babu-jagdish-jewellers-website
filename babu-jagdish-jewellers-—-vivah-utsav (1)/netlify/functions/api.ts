import fs from 'fs';
import type { Context } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_STORE,
  handleCampaignApi,
  normalizeStoreData,
  type StoreAdapter,
  type StoreData,
} from '../../shared/campaignApi.ts';

const BLOB_STORE_NAME = 'vivah-utsav';
const BLOB_KEY = 'campaign-data';
const TMP_FALLBACK_FILE = '/tmp/vivah-utsav-netlify-fallback.json';

function readTmpFallback(): StoreData {
  try {
    if (!fs.existsSync(TMP_FALLBACK_FILE)) {
      return structuredClone(DEFAULT_STORE);
    }
    const raw = fs.readFileSync(TMP_FALLBACK_FILE, 'utf-8');
    return normalizeStoreData(JSON.parse(raw) as Partial<StoreData>);
  } catch {
    return structuredClone(DEFAULT_STORE);
  }
}

function writeTmpFallback(data: StoreData): void {
  try {
    fs.writeFileSync(TMP_FALLBACK_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // ignore ephemeral filesystem errors
  }
}

const netlifyStoreAdapter: StoreAdapter = {
  async read(): Promise<StoreData> {
    try {
      const store = getStore(BLOB_STORE_NAME);
      const existing = await store.get(BLOB_KEY, { type: 'json' });
      if (!existing) {
        const initial = structuredClone(DEFAULT_STORE);
        await store.setJSON(BLOB_KEY, initial);
        return initial;
      }
      return normalizeStoreData(existing as Partial<StoreData>);
    } catch {
      return readTmpFallback();
    }
  },
  async write(data: StoreData): Promise<void> {
    try {
      const store = getStore(BLOB_STORE_NAME);
      await store.setJSON(BLOB_KEY, data);
    } catch {
      writeTmpFallback(data);
    }
  },
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
};

export default async function handler(req: Request, _context: Context): Promise<Response> {
  if (req.method.toUpperCase() === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const routePath =
    url.pathname.replace(/^(?:\/\.netlify\/functions\/api|\/api)/, '') || '/';

  let body: Record<string, unknown> = {};
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === 'object') {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
  }

  const firebaseApiKey =
    process.env.FIREBASE_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    firebaseConfig.apiKey ||
    '';

  const result = await handleCampaignApi({
    method: req.method,
    routePath,
    query: url.searchParams,
    authorizationHeader: req.headers.get('authorization'),
    body,
    storeAdapter: netlifyStoreAdapter,
    firebaseApiKey,
  });

  if (result.rawBuffer) {
    return new Response(new Uint8Array(result.rawBuffer), {
      status: result.status,
      headers: {
        ...CORS_HEADERS,
        ...(result.headers || {}),
      },
    });
  }

  return new Response(JSON.stringify(result.json ?? {}), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
      ...(result.headers || {}),
    },
  });
}
