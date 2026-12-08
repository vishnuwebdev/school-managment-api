import { uuidv7 } from 'uuidv7';
import type { Deps } from '../../container.js';
import type { MailingAttachment } from '../../db/schema/index.js';
import { ValidationError } from '../../shared/errors.js';
import { sniffFile } from '../files/file-validation.js';
import { ownerKey } from './templates.js';

/** All files on one email together. Bigger sends get rejected by mail servers (Hostinger ~35 MB). */
export const ATTACHMENTS_MAX_BYTES = 10 * 1024 * 1024;

const OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const TEXT: Record<string, string> = { csv: 'text/csv', txt: 'text/plain' };

/** What a file really is, from its bytes (and, for Office and text files, its extension). */
export function attachmentType(data: Buffer, filename: string): string | null {
  const sniffed = sniffFile(data);
  if (sniffed && sniffed !== 'image/svg+xml') return sniffed;
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  // Office files are zip archives.
  if (OFFICE[ext] && data.subarray(0, 4).equals(Buffer.from('504b0304', 'hex'))) return OFFICE[ext];
  if (TEXT[ext] && !data.subarray(0, 8192).includes(0)) return TEXT[ext];
  return null;
}

/** Stores one attachment file for an email being written; returns what the email keeps. */
export async function storeAttachment(
  deps: Deps,
  owner: string | null,
  data: unknown,
  filename: string | undefined,
): Promise<MailingAttachment> {
  if (!Buffer.isBuffer(data) || !data.length)
    throw new ValidationError('Send the file as the request body');
  if (data.length > ATTACHMENTS_MAX_BYTES) throw new ValidationError('A file can be at most 10 MB');
  const name = (filename ?? 'attachment').replace(/[\\/\r\n"]/g, '_').slice(0, 150) || 'attachment';
  const mime = attachmentType(data, name);
  if (!mime)
    throw new ValidationError(
      'Attach a PDF, image (PNG, JPG), Word, Excel, PowerPoint, CSV or text file',
    );
  const key = `email/${ownerKey(owner) || 'platform'}/attachments/${uuidv7()}`;
  await deps.storage.put(key, data);
  return { key, name, mime, size: data.length };
}

/** Checks attachments sent with an email belong to this owner and fit the size limit together. */
export function checkAttachments(owner: string | null, list: MailingAttachment[]) {
  const prefix = `email/${ownerKey(owner) || 'platform'}/attachments/`;
  if (list.some((a) => !a.key.startsWith(prefix) || a.key.includes('..')))
    throw new ValidationError('Unknown attachment: upload it again');
  if (list.reduce((n, a) => n + a.size, 0) > ATTACHMENTS_MAX_BYTES)
    throw new ValidationError(
      'Attachments can be at most 10 MB together. Share big files as a link.',
    );
}
