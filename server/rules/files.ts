import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.ts';
import { db } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import type { CurrentUser } from './login.ts';

export const MAX_UPLOAD = '5mb';

// The type is read from the file's own first bytes. The name and label sent with it are not trusted.
const AUDIO = [
  { mime: 'audio/ogg', ext: 'ogg', matches: (b: Buffer) => b.toString('latin1', 0, 4) === 'OggS' },
  { mime: 'audio/mp4', ext: 'm4a', matches: (b: Buffer) => b.toString('latin1', 4, 8) === 'ftyp' },
  {
    mime: 'audio/mpeg',
    ext: 'mp3',
    matches: (b: Buffer) =>
      b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0),
  },
  {
    mime: 'audio/wav',
    ext: 'wav',
    matches: (b: Buffer) =>
      b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE',
  },
];

const JPEG = {
  mime: 'image/jpeg',
  ext: 'jpg',
  matches: (b: Buffer) => b.toString('hex', 0, 3) === 'ffd8ff',
};
const PNG = {
  mime: 'image/png',
  ext: 'png',
  matches: (b: Buffer) => b.toString('hex', 0, 8) === '89504e470d0a1a0a',
};
const KINDS = {
  VOICE_NOTE: {
    types: AUDIO,
    refusal: 'That is not a voice note we can play. Use an OGG, M4A, MP3 or WAV file.',
  },
  FIELD_PHOTO: { types: [JPEG, PNG], refusal: 'That is not a photo. Please take it again.' },
  TOOL_PHOTO: { types: [JPEG, PNG], refusal: 'That is not a photo. Please take it again.' },
  SIGNATURE: { types: [PNG], refusal: 'The signature did not arrive properly. Please sign again.' },
};

export async function saveFile(
  user: CurrentUser | null,
  kind: keyof typeof KINDS,
  content: unknown,
) {
  const { types, refusal } = KINDS[kind];
  const type =
    Buffer.isBuffer(content) &&
    content.length > 12 &&
    types.find((one) => one.matches(content as Buffer));
  if (!type) throw new AppError(400, refusal);
  const name = `${randomBytes(16).toString('hex')}.${type.ext}`;
  await mkdir(config.uploadsDir, { recursive: true });
  await writeFile(path.join(config.uploadsDir, name), content);
  return db
    .insertInto('files')
    .values({
      kind,
      mime: type.mime,
      size_bytes: content.length,
      path: name,
      uploaded_by: user?.id ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
}

export async function findFile(id: number) {
  const file = await db
    .selectFrom('files')
    .select(['mime', 'path'])
    .where('id', '=', id)
    .executeTakeFirst();
  if (!file) throw notFound('file');
  return { mime: file.mime, name: file.path, folder: path.resolve(config.uploadsDir) };
}
