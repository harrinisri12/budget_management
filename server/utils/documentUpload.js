const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file

const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'xls', 'xlsx', 'csv']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'text/plain'
]);

export function getFileExtension(filename) {
  const parts = String(filename || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

export function normalizeMimeType(mimeType, ext) {
  const clean = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'application/csv' || (clean === 'text/plain' && ext === 'csv') || (!clean && ext === 'csv')) {
    return 'text/csv';
  }
  if (!clean) {
    const extMap = {
      pdf: 'application/pdf',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv'
    };
    return extMap[ext] || '';
  }
  return clean;
}

export function sanitizeStorageFilename(filename) {
  const cleaned = String(filename || 'document')
    .replace(/[/\\]+/g, '_')
    .replace(/[^a-zA-Z0-9 ._-]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 120);
  return cleaned || 'document.pdf';
}

export function parseAndValidateEncodedDocuments(rawFiles, { required = true, maxFiles = 10, emptyErrorMessage = 'At least one supporting document is mandatory.' } = {}) {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    if (required) {
      return { error: emptyErrorMessage };
    }
    return { files: [] };
  }

  if (rawFiles.length > maxFiles) {
    return { error: `You can upload at most ${maxFiles} documents per submission.` };
  }

  const parsedFiles = [];
  for (let i = 0; i < rawFiles.length; i++) {
    const file = rawFiles[i];
    if (!file || typeof file !== 'object') {
      return { error: `Invalid file entry at position ${i + 1}.` };
    }

    const originalName = String(file.filename || file.originalFilename || file.name || '').trim();
    if (!originalName) {
      return { error: `Missing filename for document #${i + 1}.` };
    }

    const ext = getFileExtension(originalName);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return {
        error: `Unsupported file type for "${originalName}". Allowed formats: PDF, JPG, JPEG, PNG, WebP, XLS, XLSX, CSV.`
      };
    }

    const rawMime = String(file.mimeType || file.type || '').toLowerCase().split(';')[0].trim();
    if (rawMime && !ALLOWED_MIME_TYPES.has(rawMime)) {
      return {
        error: `Unsupported MIME type "${rawMime}" for "${originalName}".`
      };
    }
    if (rawMime === 'text/plain' && ext !== 'csv') {
      return {
        error: `File "${originalName}" has invalid MIME type "${rawMime}" for extension ".${ext}".`
      };
    }

    const normalizedMime = normalizeMimeType(rawMime, ext);
    if (!normalizedMime) {
      return { error: `Could not verify MIME type for "${originalName}".` };
    }

    const base64Input = String(file.base64 || file.content || '');
    const strippedBase64 = base64Input.includes(',') ? base64Input.split(',')[1] : base64Input;
    if (!strippedBase64) {
      return { error: `File "${originalName}" is empty.` };
    }

    const buffer = Buffer.from(strippedBase64, 'base64');
    if (!buffer || buffer.length === 0) {
      return { error: `File "${originalName}" could not be decoded or is empty.` };
    }
    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      return { error: `File "${originalName}" exceeds the 10 MB size limit.` };
    }

    parsedFiles.push({
      originalFilename: originalName,
      documentType: file.documentType || 'supporting',
      letterId: file.letterId ? String(file.letterId).trim() : null,
      ext,
      mimeType: normalizedMime,
      fileSize: buffer.length,
      buffer
    });
  }

  return { files: parsedFiles };
}
