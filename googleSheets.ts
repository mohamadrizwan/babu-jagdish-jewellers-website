import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { RegistrationEntry } from '../types';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

export const ADMIN_EMAILS = new Set([
  'babujagdishjewller@gmail.com',
  'babujagdishjewellers@gmail.com',
]);

export function isAuthorizedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.has(email.trim().toLowerCase());
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SHEETS_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// In-memory only OAuth access token (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export const initGoogleAuth = (
  onAuthChange?: (user: User | null, token: string | null) => void
) => {
  // Capture redirect result if browser fell back to redirect sign-in
  getRedirectResult(auth)
    .then((result) => {
      if (result) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          cachedAccessToken = credential.accessToken;
        }
        onAuthChange?.(result.user, cachedAccessToken);
      }
    })
    .catch(() => {
      // Ignore redirect probe errors when no redirect is pending
    });

  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      cachedAccessToken = null;
    }
    onAuthChange?.(user, cachedAccessToken);
  });
};

export const getFirebaseIdToken = async (): Promise<string | null> => {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
};

export const signInWithGoogleForSheets = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Sheets access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked') {
      if (window.self === window.top) {
        await signInWithRedirect(auth, provider);
        return null;
      }
      throw new Error(
        'Browser blocked the Google Sign-In popup. Please allow popups for this site or open the app in a full browser tab.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `This domain (${window.location.hostname}) is not authorized in Firebase Auth yet. Open the app from your authorized Preview/Shared URL.`
      );
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
};

export const signOutGoogle = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};

export const getSheetsAccessToken = (): string | null => cachedAccessToken;

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  return trimmed;
}

export async function getSpreadsheetInfo(
  accessToken: string,
  spreadsheetId: string
): Promise<{ spreadsheetId: string; title: string; firstTabName: string; tabs: string[] }> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties(title,sheetId)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Unable to read Google Sheet (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const tabs: string[] = (data.sheets || []).map(
    (s: { properties?: { title?: string } }) => s.properties?.title || 'Registrations'
  );
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Vivah Utsav Registrations',
    firstTabName: tabs[0] || 'Registrations',
    tabs,
  };
}

export async function createVivahSpreadsheet(
  accessToken: string
): Promise<{ spreadsheetId: string; title: string; firstTabName: string; url: string }> {
  const tabName = 'Vivah Utsav Leads';
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: 'Babu Jagdish Jewellers — Vivah Utsav Diamond Ring Leads',
      },
      sheets: [
        {
          properties: {
            title: tabName,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Failed to create spreadsheet (${createRes.status}): ${errText}`);
  }

  const created = await createRes.json();
  const spreadsheetId: string = created.spreadsheetId;
  const sheetId: number = created.sheets?.[0]?.properties?.sheetId ?? 0;

  // Populate header row
  const headers = [
    'Ticket ID',
    'Registered At',
    'Customer Name',
    'Mobile Number',
    'Address',
    'Favorite Jewellery',
    'Wedding Month',
    'QR Source',
    'Draw Status',
  ];

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(tabName)}!A1:I1?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [headers],
      }),
    }
  );

  // Format header row in Babu Jagdish Emerald & Champagne Gold
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 0,
                endRowIndex: 1,
                startColumnIndex: 0,
                endColumnIndex: 9,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.043, green: 0.184, blue: 0.125 },
                  textFormat: {
                    foregroundColor: { red: 0.98, green: 0.94, blue: 0.84 },
                    bold: true,
                    fontSize: 10,
                  },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
          {
            autoResizeDimensions: {
              dimensions: {
                sheetId,
                dimension: 'COLUMNS',
                startIndex: 0,
                endIndex: 9,
              },
            },
          },
        ],
      }),
    }
  );

  return {
    spreadsheetId,
    title: created.properties?.title || 'Babu Jagdish Jewellers — Vivah Utsav Diamond Ring Leads',
    firstTabName: tabName,
    url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
  };
}

export async function appendLeadsToSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  entries: RegistrationEntry[]
): Promise<void> {
  if (entries.length === 0) return;
  const rows = entries.map((e) => [
    e.ticketCode,
    new Date(e.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    e.name,
    e.contact,
    e.address,
    e.favoriteJewellery,
    e.weddingMonth || 'Not specified',
    e.source || 'qr-direct',
    e.isWinner ? 'WINNER - DIAMOND RING' : 'ELIGIBLE',
  ]);

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(tabName)}!A:I:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: rows }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to append rows to Google Sheets (${res.status}): ${errText}`);
  }
}

export async function markWinnerInSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  ticketCode: string
): Promise<boolean> {
  const getRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(tabName)}!A:I`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!getRes.ok) return false;
  const data = await getRes.json();
  const rows: string[][] = data.values || [];
  const rowIndex = rows.findIndex((r) => r[0] === ticketCode);
  if (rowIndex === -1) return false;

  const sheetRowNumber = rowIndex + 1;
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(tabName)}!I${sheetRowNumber}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [['WINNER - DIAMOND RING']],
      }),
    }
  );

  return updateRes.ok;
}
