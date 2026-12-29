import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

/**
 * Where meal photos are kept: one folder per owner, so deleting an account
 * can delete them all. In Docker a volume that nginx does not mount: only
 * the API hands a photo out, to whom the meal may be shown.
 */
export const mealsDir = () => process.env['MEALS_DIR'] ?? join(process.cwd(), 'tmp', 'meals');

/**
 * The size the models were tested with (640 x 480, ADR 0021). A larger photo
 * takes the local model longer; whether it helps is still to be measured.
 */
const MODEL_EDGE = 640;

/** The photo's path below mealsDir(), as reply.sendFile wants it. */
export const mealPhotoFile = (ownerId: string, name: string) => `${ownerId}/${name}`;

export async function saveMealPhoto(ownerId: string, name: string, photo: Buffer): Promise<void> {
  await mkdir(join(mealsDir(), ownerId), { recursive: true });
  await writeFile(join(mealsDir(), ownerId, name), photo);
}

export async function deleteMealPhoto(ownerId: string, name: string): Promise<void> {
  await rm(join(mealsDir(), ownerId, name), { force: true });
}

/** Every photo of an account that was deleted. */
export async function deleteMealPhotosOf(ownerId: string): Promise<void> {
  await rm(join(mealsDir(), ownerId), { recursive: true, force: true });
}

/** The stored photo as the models get it: small, and JPEG, which both read. */
export async function toModelPhoto(ownerId: string, name: string): Promise<Buffer> {
  return sharp(await readFile(join(mealsDir(), ownerId, name)))
    .resize({ width: MODEL_EDGE, height: MODEL_EDGE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
}
