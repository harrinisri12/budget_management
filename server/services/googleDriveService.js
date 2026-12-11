import { supabaseAdmin } from '../supabaseClient.js';
import { decryptSecret } from '../utils/crypto.js';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_DRIVE_API = 'https://www.googleapis.com/drive/v3';
const GOOGLE_DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

const DEFAULT_ROOT_FOLDER_NAME = 'KEC CSE Budget Management';
const DEFAULT_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.file'
].join(' ');

// In-process folder creation locks to prevent duplicate folder creation during concurrent uploads
const folderLocks = new Map();

function withFolderLock(lockKey, fn) {
  const prev = folderLocks.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  folderLocks.set(lockKey, next);
  next.finally(() => {
    if (folderLocks.get(lockKey) === next) {
      folderLocks.delete(lockKey);
    }
  });
  return next;
}

export function getGoogleOAuthConfig() {
  const clientId = String(process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  const redirectUri = String(
    process.env.GOOGLE_OAUTH_REDIRECT_URI ||
      `http://localhost:${process.env.PORT || 5000}/api/google-drive/oauth/callback`
  ).trim();
  const rootFolderName = String(
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || DEFAULT_ROOT_FOLDER_NAME
  ).trim() || DEFAULT_ROOT_FOLDER_NAME;
  const scopes = String(process.env.GOOGLE_OAUTH_SCOPES || DEFAULT_SCOPES).trim() || DEFAULT_SCOPES;

  return {
    clientId,
    clientSecret,
    redirectUri,
    rootFolderName,
    scopes,
    isConfigured: Boolean(clientId && clientSecret && redirectUri)
  };
}

export function buildGoogleAuthUrl({ state, prompt = 'consent select_account' }) {
  const cfg = getGoogleOAuthConfig();
  if (!cfg.isConfigured) {
    throw new Error(
      'Google OAuth is not configured. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI.'
    );
  }

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: cfg.scopes,
    access_type: 'offline',
    prompt,
    include_granted_scopes: 'true',
    state
  });

  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

async function parseGoogleJson(response, contextLabel) {
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const errMsg =
      data?.error_description ||
      data?.error?.message ||
      (typeof data?.error === 'string' ? data.error : '') ||
      `Google API error (${response.status})`;
    const err = new Error(`${contextLabel}: ${errMsg}`);
    err.status = response.status;
    err.googleError = data?.error;
    throw err;
  }

  return data;
}

export async function exchangeCodeForTokens(code) {
  const cfg = getGoogleOAuthConfig();
  if (!cfg.isConfigured) {
    throw new Error('Google OAuth credentials are missing on the server.');
  }

  const body = new URLSearchParams({
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: cfg.redirectUri,
    grant_type: 'authorization_code'
  });

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  return parseGoogleJson(response, 'OAuth token exchange failed');
}

export async function refreshAccessTokenFromEncrypted(encryptedRefreshToken) {
  const cfg = getGoogleOAuthConfig();
  if (!cfg.isConfigured) {
    throw new Error('Google OAuth credentials are missing on the server.');
  }

  const refreshToken = decryptSecret(encryptedRefreshToken);

  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token'
  });

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  const data = await parseGoogleJson(response, 'Failed to refresh Google access token');
  if (!data.access_token) {
    throw new Error('Google did not return an access token during refresh.');
  }
  return data.access_token;
}

export async function revokeEncryptedRefreshToken(encryptedRefreshToken) {
  try {
    const refreshToken = decryptSecret(encryptedRefreshToken);
    const body = new URLSearchParams({ token: refreshToken });
    await fetch(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    return true;
  } catch {
    return false;
  }
}

export async function fetchGoogleUserAndDriveAbout(accessToken) {
  const [userInfoRes, driveAboutRes] = await Promise.all([
    fetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` }
    }),
    fetch(`${GOOGLE_DRIVE_API}/about?fields=user(emailAddress,displayName),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
  ]);

  const userInfo = await parseGoogleJson(userInfoRes, 'Failed to fetch Google account profile');
  const driveAbout = await parseGoogleJson(driveAboutRes, 'Failed to verify Google Drive account & storage quota');

  const email = String(userInfo?.email || driveAbout?.user?.emailAddress || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Could not determine the authorized Google account email address.');
  }

  const quota = driveAbout?.storageQuota || {};
  const quotaLimit = quota.limit !== undefined && quota.limit !== null ? Number(quota.limit) : null;
  const quotaUsage = quota.usage !== undefined && quota.usage !== null ? Number(quota.usage) : null;

  if (quotaLimit !== null && quotaLimit > 0 && quotaUsage !== null) {
    const freeBytes = quotaLimit - quotaUsage;
    if (freeBytes < 1024 * 1024) {
      throw new Error(
        `Google Drive storage for ${email} is full (${Math.max(0, Math.round(freeBytes / 1024))} KB remaining). Free up space before connecting.`
      );
    }
  }

  return {
    email,
    displayName: driveAbout?.user?.displayName || userInfo?.name || email,
    storageQuotaLimit: quotaLimit,
    storageQuotaUsage: quotaUsage
  };
}

function escapeDriveQueryValue(val) {
  return String(val || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");
}

export async function findFolderInParent(accessToken, folderName, parentId = 'root') {
  const q = [
    `name = '${escapeDriveQueryValue(folderName)}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    `'${escapeDriveQueryValue(parentId)}' in parents`,
    'trashed = false'
  ].join(' and ');

  const params = new URLSearchParams({
    q,
    fields: 'files(id, name, capabilities(canAddChildren))',
    pageSize: '10',
    spaces: 'drive'
  });

  const res = await fetch(`${GOOGLE_DRIVE_API}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const data = await parseGoogleJson(res, `Failed searching folder "${folderName}"`);
  return Array.isArray(data.files) && data.files.length > 0 ? data.files[0] : null;
}

export async function createFolderInParent(accessToken, folderName, parentId = 'root') {
  const res = await fetch(`${GOOGLE_DRIVE_API}/files?fields=id,name,capabilities(canAddChildren)`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId]
    })
  });
  return parseGoogleJson(res, `Failed creating folder "${folderName}"`);
}

export async function findOrCreateFolder(accessToken, folderName, parentId = 'root') {
  const existing = await findFolderInParent(accessToken, folderName, parentId);
  if (existing?.id) return existing;
  return createFolderInParent(accessToken, folderName, parentId);
}

export async function getDriveFileMetadata(accessToken, fileId, fields = 'id,name,mimeType,size,parents,md5Checksum,trashed') {
  const params = new URLSearchParams({ fields });
  const res = await fetch(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  return parseGoogleJson(res, `Failed reading Google Drive metadata for ${fileId}`);
}

export async function deleteDriveFile(accessToken, fileId) {
  const res = await fetch(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok && res.status !== 404) {
    await parseGoogleJson(res, `Failed deleting Drive file ${fileId}`);
  }
}

export async function uploadFileToDrive({ accessToken, parentFolderId, filename, mimeType, buffer }) {
  const boundary = `kec_cbm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metadataPart = JSON.stringify({
    name: filename,
    parents: [parentFolderId]
  });

  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadataPart}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const bodyBuffer = Buffer.concat([head, buffer, tail]);

  const res = await fetch(
    `${GOOGLE_DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,size,parents,md5Checksum,trashed`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(bodyBuffer.length)
      },
      body: bodyBuffer
    }
  );

  return parseGoogleJson(res, `Failed uploading "${filename}" to Google Drive`);
}

export async function verifyUploadedDriveFile({ accessToken, fileId, expectedParentId, expectedSize }) {
  const meta = await getDriveFileMetadata(
    accessToken,
    fileId,
    'id,name,mimeType,size,parents,md5Checksum,trashed'
  );

  if (!meta?.id || meta.trashed) {
    throw new Error('Uploaded file verification failed: file is missing or trashed in Google Drive.');
  }

  if (expectedParentId && (!Array.isArray(meta.parents) || !meta.parents.includes(expectedParentId))) {
    throw new Error('Uploaded file verification failed: file parent folder mismatch.');
  }

  if (expectedSize > 0 && meta.size !== undefined && Number(meta.size) !== Number(expectedSize)) {
    throw new Error(
      `Uploaded file size mismatch (expected ${expectedSize} bytes, Drive reported ${meta.size} bytes).`
    );
  }

  return meta;
}

/**
 * Verifies Drive permissions, storage quota, creates/finds the root folder
 * "KEC CSE Budget Management", and verifies write + read + delete access.
 */
export async function verifyFullDriveConnection(accessToken) {
  const cfg = getGoogleOAuthConfig();
  const accountInfo = await fetchGoogleUserAndDriveAbout(accessToken);

  const rootFolder = await withFolderLock(`root:${accountInfo.email}`, () =>
    findOrCreateFolder(accessToken, cfg.rootFolderName, 'root')
  );

  if (!rootFolder?.id) {
    throw new Error(`Unable to locate or create root folder "${cfg.rootFolderName}" in Google Drive.`);
  }

  // Verify live write + verify + cleanup capability inside the root folder
  const probeName = `.kec_drive_verify_${Date.now()}.txt`;
  const probePayload = Buffer.from('KEC CSE Budget Management Drive access verification.', 'utf8');
  const uploadedProbe = await uploadFileToDrive({
    accessToken,
    parentFolderId: rootFolder.id,
    filename: probeName,
    mimeType: 'text/plain',
    buffer: probePayload
  });

  try {
    await verifyUploadedDriveFile({
      accessToken,
      fileId: uploadedProbe.id,
      expectedParentId: rootFolder.id,
      expectedSize: probePayload.length
    });
  } finally {
    if (uploadedProbe?.id) {
      await deleteDriveFile(accessToken, uploadedProbe.id).catch(() => {});
    }
  }

  return {
    ...accountInfo,
    rootFolderId: rootFolder.id,
    rootFolderName: rootFolder.name || cfg.rootFolderName
  };
}

export function normalizeAcademicYearFolder(rawAy) {
  const raw = String(rawAy || '').trim();
  if (!raw) return 'General';
  // Normalize "2026 - 2027" or "2026/2027" -> "2026-2027"
  const compactMatch = raw.match(/(\d{4})\s*[-–—/]\s*(\d{4})/);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}`;
  }
  return sanitizeDriveFolderName(raw, 'General');
}

function stripControlCharacters(str) {
  return Array.from(String(str || ''))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('');
}

export function sanitizeDriveFolderName(raw, fallback = 'Other') {
  const cleaned = stripControlCharacters(raw)
    .replace(/[/\\]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

export function sanitizeReferenceFolderName(proposalNumber, proposalId) {
  const source = String(proposalNumber || proposalId || 'REF').trim();
  const cleaned = stripControlCharacters(source)
    .replace(/[/\\]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 120);
  return cleaned || 'REF';
}

export async function listDriveFolderFiles(accessToken, folderId) {
  const q = `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id, name, mimeType, size)',
    pageSize: '1000',
    spaces: 'drive'
  });

  const res = await fetch(`${GOOGLE_DRIVE_API}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const data = await parseGoogleJson(res, 'Failed listing files in Drive reference folder');
  return Array.isArray(data.files) ? data.files : [];
}

/**
 * Resolves or creates the exact hierarchy:
 *   KEC CSE Budget Management / <Academic Year> / <Category> / <Reference ID>
 * Reuses cached IDs in public.google_drive_folders after verifying the target
 * folder still exists and is not trashed in Google Drive.
 */
export async function ensureProposalReferenceFolder({
  accessToken,
  connectionId,
  rootFolderId,
  academicYearLabel,
  categoryName,
  referenceId,
  proposalId
}) {
  const ayFolderName = normalizeAcademicYearFolder(academicYearLabel);
  const catFolderName = sanitizeDriveFolderName(categoryName, 'Other');
  const refFolderName = sanitizeReferenceFolderName(referenceId, proposalId);

  const lockKey = `${connectionId}|${ayFolderName}|${catFolderName}|${refFolderName}`;

  return withFolderLock(lockKey, async () => {
    // 1. Check cached folder hierarchy in DB
    const { data: cached } = await supabaseAdmin
      .from('google_drive_folders')
      .select('*')
      .eq('connection_id', connectionId)
      .eq('academic_year_label', ayFolderName)
      .eq('category_name', catFolderName)
      .eq('reference_id', refFolderName)
      .maybeSingle();

    if (cached?.reference_folder_id) {
      try {
        const meta = await getDriveFileMetadata(accessToken, cached.reference_folder_id, 'id,trashed');
        if (meta?.id && !meta.trashed) {
          return {
            rootFolderId: cached.root_folder_id,
            yearFolderId: cached.year_folder_id,
            categoryFolderId: cached.category_folder_id,
            referenceFolderId: cached.reference_folder_id,
            ayFolderName,
            catFolderName,
            refFolderName
          };
        }
      } catch {
        // Folder was removed or inaccessible; recreate below
      }
    }

    // 2. Ensure root folder exists
    let effectiveRootId = rootFolderId;
    try {
      const rootMeta = await getDriveFileMetadata(accessToken, effectiveRootId, 'id,trashed');
      if (!rootMeta?.id || rootMeta.trashed) {
        effectiveRootId = null;
      }
    } catch {
      effectiveRootId = null;
    }

    if (!effectiveRootId) {
      const cfg = getGoogleOAuthConfig();
      const rootFolder = await findOrCreateFolder(accessToken, cfg.rootFolderName, 'root');
      effectiveRootId = rootFolder.id;
      await supabaseAdmin
        .from('google_drive_connections')
        .update({ root_folder_id: effectiveRootId, root_folder_status: 'verified' })
        .eq('id', connectionId);
    }

    // 3. Ensure Academic Year -> Category -> Reference ID folders
    const yearFolder = await findOrCreateFolder(accessToken, ayFolderName, effectiveRootId);
    const categoryFolder = await findOrCreateFolder(accessToken, catFolderName, yearFolder.id);
    const referenceFolder = await findOrCreateFolder(accessToken, refFolderName, categoryFolder.id);

    await supabaseAdmin
      .from('google_drive_folders')
      .upsert(
        {
          connection_id: connectionId,
          academic_year_label: ayFolderName,
          category_name: catFolderName,
          reference_id: refFolderName,
          proposal_id: proposalId || null,
          root_folder_id: effectiveRootId,
          year_folder_id: yearFolder.id,
          category_folder_id: categoryFolder.id,
          reference_folder_id: referenceFolder.id
        },
        { onConflict: 'connection_id,academic_year_label,category_name,reference_id' }
      );

    return {
      rootFolderId: effectiveRootId,
      yearFolderId: yearFolder.id,
      categoryFolderId: categoryFolder.id,
      referenceFolderId: referenceFolder.id,
      ayFolderName,
      catFolderName,
      refFolderName
    };
  });
}

export function allocateUniqueDriveFilename({ existingNames, refStem, docKind, ext }) {
  const cleanExt = String(ext || '').replace(/^\.+/, '').toLowerCase();
  const suffix = docKind === 'settlement' ? 'Settlement' : 'Proposal';
  const baseStem = `${refStem}_${suffix}`;
  const dotExt = cleanExt ? `.${cleanExt}` : '';

  const lowerExisting = new Set(Array.from(existingNames || []).map((n) => String(n).toLowerCase()));

  let index = 0;
  while (index < 500) {
    const candidate = index === 0 ? `${baseStem}${dotExt}` : `${baseStem} (${index})${dotExt}`;
    if (!lowerExisting.has(candidate.toLowerCase())) {
      return candidate;
    }
    index += 1;
  }

  return `${baseStem}_${Date.now()}${dotExt}`;
}

export async function downloadDriveFileResponse(accessToken, fileId) {
  const res = await fetch(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) {
    await parseGoogleJson(res, `Failed downloading file ${fileId} from Google Drive`);
  }
  return res;
}
