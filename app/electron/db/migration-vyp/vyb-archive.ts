import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { pipeline } from 'stream/promises';

export type VyaparSourceFormat = 'sqlite' | 'zip';

export interface ResolvedVyaparSource {
  sqlitePath: string;
  sourceFormat: VyaparSourceFormat;
  extractedFromArchive: boolean;
  entryName: string;
  originalFileSizeBytes: number;
  sqliteFileSizeBytes: number;
  tempDir?: string;
}

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');
const ZIP_LOCAL_FILE_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_ARCHIVE_MAGIC = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const ZIP_SPANNED_MAGIC = Buffer.from([0x50, 0x4b, 0x07, 0x08]);

const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const ZIP_CENTRAL_DIR_SIGNATURE = 0x02014b50;
const ZIP_LOCAL_HEADER_SIGNATURE = 0x04034b50;

const DB_ENTRY_EXTENSIONS = ['.vyp', '.sqlite', '.sqlite3', '.db'];
const MAX_ZIP_ENTRIES = 200;
const MAX_ZIP_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024; // 1 GB safety cap against zip bombs

interface ZipCentralEntry {
  fileName: string;
  compressionMethod: number;
  generalPurposeFlag: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function readHeaderBytes(filePath: string, length = 16): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

export function detectVyaparFileFormat(filePath: string): VyaparSourceFormat {
  const header = readHeaderBytes(filePath, 16);
  if (header.length >= SQLITE_MAGIC.length && header.subarray(0, 16).equals(SQLITE_MAGIC)) {
    return 'sqlite';
  }
  if (header.length >= 4 && header.subarray(0, 4).equals(ZIP_LOCAL_FILE_MAGIC)) {
    return 'zip';
  }
  if (header.length >= 4 && header.subarray(0, 4).equals(ZIP_EMPTY_ARCHIVE_MAGIC)) {
    throw new Error('The selected .vyb/.zip archive is empty and does not contain a Vyapar (.vyp) database.');
  }
  if (header.length >= 4 && header.subarray(0, 4).equals(ZIP_SPANNED_MAGIC)) {
    throw new Error('Multi-part/spanned ZIP archives are not supported. Please provide a single .vyb or .vyp backup file.');
  }
  throw new Error(
    'Invalid file format: Expected a Vyapar backup archive (.vyb/.zip) or raw SQLite 3 database (.vyp).'
  );
}

function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  const bytesRead = fs.readSync(fd, buf, 0, length, position);
  if (bytesRead < length) {
    throw new Error('Corrupted or truncated ZIP archive (.vyb): unexpected end of file.');
  }
  return buf;
}

function assertSafeEntryPath(baseDir: string, entryName: string): string {
  if (!entryName || entryName.includes('\0')) {
    throw new Error('Invalid entry path inside .vyb/.zip archive.');
  }
  // Normalize Windows & POSIX slashes before validation
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Unsafe absolute path detected inside archive: ${entryName}`);
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalized);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep) && resolvedTarget !== resolvedBase) {
    throw new Error(`Unsafe path traversal (ZIP-slip) detected inside archive: ${entryName}`);
  }
  return resolvedTarget;
}

function parseCentralDirectory(fd: number, fileSize: number): ZipCentralEntry[] {
  // Search backwards for End of Central Directory (max comment size = 65535)
  const searchLen = Math.min(fileSize, 65557);
  const tailStart = fileSize - searchLen;
  const tailBuf = readAt(fd, tailStart, searchLen);

  let eocdOffsetInTail = -1;
  for (let i = tailBuf.length - 22; i >= 0; i--) {
    if (tailBuf.readUInt32LE(i) === ZIP_EOCD_SIGNATURE) {
      eocdOffsetInTail = i;
      break;
    }
  }

  if (eocdOffsetInTail === -1) {
    throw new Error('Corrupted .vyb/.zip archive: ZIP End of Central Directory record not found.');
  }

  let totalEntries = tailBuf.readUInt16LE(eocdOffsetInTail + 10);
  let cdSize = tailBuf.readUInt32LE(eocdOffsetInTail + 12);
  let cdOffset = tailBuf.readUInt32LE(eocdOffsetInTail + 16);

  // Handle ZIP64 EOCD Locator if present
  const needsZip64 =
    totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff;
  if (needsZip64 && eocdOffsetInTail >= 20) {
    const locOffset = eocdOffsetInTail - 20;
    if (tailBuf.readUInt32LE(locOffset) === ZIP64_EOCD_LOCATOR_SIGNATURE) {
      const zip64EocdOffset = Number(tailBuf.readBigUInt64LE(locOffset + 8));
      if (zip64EocdOffset + 56 <= fileSize) {
        const zip64Buf = readAt(fd, zip64EocdOffset, 56);
        if (zip64Buf.readUInt32LE(0) === ZIP64_EOCD_SIGNATURE) {
          totalEntries = Number(zip64Buf.readBigUInt64LE(32));
          cdSize = Number(zip64Buf.readBigUInt64LE(40));
          cdOffset = Number(zip64Buf.readBigUInt64LE(48));
        }
      }
    }
  }

  if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > fileSize) {
    throw new Error('Corrupted .vyb/.zip archive: invalid central directory bounds.');
  }

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(
      `Archive rejected (zip-bomb guard): contains ${totalEntries} entries (max allowed: ${MAX_ZIP_ENTRIES}).`
    );
  }

  const cdBuf = readAt(fd, cdOffset, cdSize);
  const entries: ZipCentralEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < totalEntries && cursor + 46 <= cdBuf.length; i++) {
    const sig = cdBuf.readUInt32LE(cursor);
    if (sig !== ZIP_CENTRAL_DIR_SIGNATURE) {
      throw new Error('Corrupted .vyb/.zip archive: invalid central directory entry signature.');
    }

    const generalPurposeFlag = cdBuf.readUInt16LE(cursor + 8);
    const compressionMethod = cdBuf.readUInt16LE(cursor + 10);
    let compressedSize = cdBuf.readUInt32LE(cursor + 20);
    let uncompressedSize = cdBuf.readUInt32LE(cursor + 24);
    const fileNameLen = cdBuf.readUInt16LE(cursor + 28);
    const extraLen = cdBuf.readUInt16LE(cursor + 30);
    const commentLen = cdBuf.readUInt16LE(cursor + 32);
    let localHeaderOffset = cdBuf.readUInt32LE(cursor + 42);

    const fileNameStart = cursor + 46;
    const fileNameEnd = fileNameStart + fileNameLen;
    const extraStart = fileNameEnd;
    const extraEnd = extraStart + extraLen;

    if (extraEnd + commentLen > cdBuf.length) {
      throw new Error('Corrupted .vyb/.zip archive: truncated central directory entry.');
    }

    const isUtf8 = (generalPurposeFlag & 0x0800) !== 0;
    const fileName = cdBuf.toString(isUtf8 ? 'utf8' : 'latin1', fileNameStart, fileNameEnd);

    // Parse ZIP64 Extra Field (0x0001) if any field is 0xffffffff
    if (
      uncompressedSize === 0xffffffff ||
      compressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      let exCursor = extraStart;
      while (exCursor + 4 <= extraEnd) {
        const headerId = cdBuf.readUInt16LE(exCursor);
        const dataSize = cdBuf.readUInt16LE(exCursor + 2);
        const dataStart = exCursor + 4;
        if (headerId === 0x0001 && dataStart + dataSize <= extraEnd) {
          let p = dataStart;
          if (uncompressedSize === 0xffffffff && p + 8 <= dataStart + dataSize) {
            uncompressedSize = Number(cdBuf.readBigUInt64LE(p));
            p += 8;
          }
          if (compressedSize === 0xffffffff && p + 8 <= dataStart + dataSize) {
            compressedSize = Number(cdBuf.readBigUInt64LE(p));
            p += 8;
          }
          if (localHeaderOffset === 0xffffffff && p + 8 <= dataStart + dataSize) {
            localHeaderOffset = Number(cdBuf.readBigUInt64LE(p));
          }
          break;
        }
        exCursor = dataStart + dataSize;
      }
    }

    entries.push({
      fileName,
      compressionMethod,
      generalPurposeFlag,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor = extraEnd + commentLen;
  }

  return entries;
}

async function extractLargestDbEntry(
  zipPath: string,
  tempDir: string,
  onProgress?: (stage: string, percent: number, detail?: string) => void
): Promise<{ sqlitePath: string; entryName: string; sqliteFileSizeBytes: number }> {
  const stats = fs.statSync(zipPath);
  const fd = fs.openSync(zipPath, 'r');
  let selectedEntry: ZipCentralEntry;
  let dataOffset: number;

  try {
    const entries = parseCentralDirectory(fd, stats.size);
    if (entries.length === 0) {
      throw new Error('The selected .vyb/.zip archive is empty.');
    }
    const totalUncompressed = entries.reduce((sum, e) => sum + (Number(e.uncompressedSize) || 0), 0);
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      const mb = Math.ceil(totalUncompressed / (1024 * 1024));
      throw new Error(
        `Archive rejected (zip-bomb guard): uncompressed size (${mb} MB) exceeds the 1024 MB safety limit.`
      );
    }

    const candidates = entries.filter((entry) => {
      const normalized = entry.fileName.replace(/\\/g, '/');
      if (normalized.endsWith('/')) return false;
      if (normalized.startsWith('__MACOSX/')) return false;
      const ext = path.extname(normalized).toLowerCase();
      return DB_ENTRY_EXTENSIONS.includes(ext);
    });

    if (candidates.length === 0) {
      const sampleNames = entries
        .slice(0, 5)
        .map((e) => e.fileName)
        .join(', ');
      throw new Error(
        `No Vyapar database (.vyp / .sqlite / .db) found inside archive. Found: ${sampleNames}`
      );
    }

    // Pick the largest candidate entry
    candidates.sort((a, b) => b.uncompressedSize - a.uncompressedSize);
    selectedEntry = candidates[0];

    // Guard against password-protected / encrypted ZIP entries (general purpose bit 0)
    if ((selectedEntry.generalPurposeFlag & 0x0001) !== 0) {
      throw new Error(
        'This .vyb/.zip backup is password-protected/encrypted. Please export an unencrypted backup from Vyapar and try again.'
      );
    }

    // Guard against ZIP-slip traversal
    assertSafeEntryPath(tempDir, selectedEntry.fileName);

    // Read local file header to compute exact compressed payload offset
    const localHeader = readAt(fd, selectedEntry.localHeaderOffset, 30);
    if (localHeader.readUInt32LE(0) !== ZIP_LOCAL_HEADER_SIGNATURE) {
      throw new Error('Corrupted .vyb/.zip archive: invalid local file header signature.');
    }
    const localFileNameLen = localHeader.readUInt16LE(26);
    const localExtraLen = localHeader.readUInt16LE(28);
    dataOffset = selectedEntry.localHeaderOffset + 30 + localFileNameLen + localExtraLen;
  } finally {
    fs.closeSync(fd);
  }

  if (dataOffset + selectedEntry.compressedSize > stats.size) {
    throw new Error('Corrupted or truncated .vyb/.zip archive: entry payload exceeds file size.');
  }

  const destPath = path.join(tempDir, 'extracted.vyp');
  const readEnd =
    selectedEntry.compressedSize > 0 ? dataOffset + selectedEntry.compressedSize - 1 : dataOffset;

  onProgress?.('extracting', 5, `Extracting ${path.basename(selectedEntry.fileName)}...`);

  if (selectedEntry.compressedSize === 0) {
    throw new Error('The database entry inside the .vyb/.zip archive is empty.');
  }

  const sourceStream = fs.createReadStream(zipPath, {
    start: dataOffset,
    end: readEnd,
    highWaterMark: 256 * 1024,
  });

  const targetStream = fs.createWriteStream(destPath, { highWaterMark: 256 * 1024 });

  try {
    if (selectedEntry.compressionMethod === 0) {
      await pipeline(sourceStream, targetStream);
    } else if (selectedEntry.compressionMethod === 8) {
      const inflate = zlib.createInflateRaw();
      await pipeline(sourceStream, inflate, targetStream);
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${selectedEntry.compressionMethod}) inside .vyb archive.`
      );
    }
  } catch (err: any) {
    throw new Error(
      `Failed to extract database from .vyb/.zip archive (file may be corrupted): ${err?.message || err}`
    );
  }

  // Verify extracted file is actually a valid SQLite 3 database
  const extractedStats = fs.statSync(destPath);
  const extractedHeader = readHeaderBytes(destPath, 16);
  if (
    extractedHeader.length < SQLITE_MAGIC.length ||
    !extractedHeader.subarray(0, 16).equals(SQLITE_MAGIC)
  ) {
    throw new Error(
      `Extracted file "${path.basename(selectedEntry.fileName)}" is not a valid SQLite 3 Vyapar database.`
    );
  }

  onProgress?.('extracting', 15, `Extracted ${(extractedStats.size / (1024 * 1024)).toFixed(1)} MB database`);

  return {
    sqlitePath: destPath,
    entryName: selectedEntry.fileName,
    sqliteFileSizeBytes: extractedStats.size,
  };
}

/**
 * Resolves a Vyapar backup file (.vyb ZIP, .zip archive, or raw .vyp/.sqlite/.db)
 * by magic bytes, stream-extracting archives to a unique os.tmpdir() folder when needed,
 * and guarantees complete cleanup of the temp directory inside a finally block.
 */
export async function withResolvedVyaparSqlite<T>(
  inputPath: string,
  handler: (resolved: ResolvedVyaparSource) => Promise<T>,
  onProgress?: (stage: string, percent: number, detail?: string) => void
): Promise<T> {
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error(`Backup file does not exist: ${inputPath}`);
  }

  const stats = fs.statSync(inputPath);
  if (!stats.isFile()) {
    throw new Error(`Selected path is not a file: ${inputPath}`);
  }

  const format = detectVyaparFileFormat(inputPath);

  if (format === 'sqlite') {
    return await handler({
      sqlitePath: inputPath,
      sourceFormat: 'sqlite',
      extractedFromArchive: false,
      entryName: path.basename(inputPath),
      originalFileSizeBytes: stats.size,
      sqliteFileSizeBytes: stats.size,
    });
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-vyb-'));
  try {
    const extracted = await extractLargestDbEntry(inputPath, tempDir, onProgress);
    return await handler({
      sqlitePath: extracted.sqlitePath,
      sourceFormat: 'zip',
      extractedFromArchive: true,
      entryName: extracted.entryName,
      originalFileSizeBytes: stats.size,
      sqliteFileSizeBytes: extracted.sqliteFileSizeBytes,
      tempDir,
    });
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup; ignore OS race errors
    }
  }
}
