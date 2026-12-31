import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

/**
 * Where meal photos are kept: one folder per owner, so deleting an account
 * can delete them all. In Docker a volume that nginx does not mount: only
 * the API hands a photo out, to whom the meal may be shown.
 */
export const mealsDir = () => process.env['MEALS_DIR'] ?? join(process.cwd(), 'tmp', 'meals');

/** The longer edge the models were tested with (640 x 480, ADR 0021). */
const DEFAULT_EDGE = 640;

/**
 * How large the models get a photo: MEAL_PHOTO_EDGE, the same for all of them,
 * or comparing them says nothing. Smaller is quicker for the local model;
 * what it costs in accuracy shows on the app's Models page.
 */
export function modelPhotoEdge(setting = process.env['MEAL_PHOTO_EDGE']): number {
  const edge = Number(setting || DEFAULT_EDGE);
  // Below, food is a blur; above, the hosted model scales it down anyway
  return Number.isInteger(edge) && edge >= 200 && edge <= 1568 ? edge : DEFAULT_EDGE;
}

/** The photo's path below mealsDir(), as reply.sendFile wants it. */
export const mealPhotoFile = (ownerId: string, name: string) => `${ownerId}/${name}`;

export async function saveMealPhoto(ownerId: string, name: string, photo: Buffer): Promise<void> {
  await mkdir(join(mealsDir(), ownerId), { recursive: true });
  await writeFile(join(mealsDir(), ownerId, name), photo);
}

/** A photo of its own for each meal: deleting one leaves the other alone. */
export async function copyMealPhoto(ownerId: string, name: string, copy: string): Promise<void> {
  await copyFile(join(mealsDir(), ownerId, name), join(mealsDir(), ownerId, copy));
}

export async function deleteMealPhoto(ownerId: string, name: string): Promise<void> {
  await rm(join(mealsDir(), ownerId, name), { force: true });
}

/** Every photo of an account that was deleted. */
export async function deleteMealPhotosOf(ownerId: string): Promise<void> {
  await rm(join(mealsDir(), ownerId), { recursive: true, force: true });
}

export async function toModelPhoto(ownerId: string, name: string, edge: number): Promise<Buffer> {
  return asModelPhoto(await readFile(join(mealsDir(), ownerId, name)), edge);
}

/** A photo as the models get it: small, and JPEG, which both read. */
export function asModelPhoto(photo: Buffer, edge: number): Promise<Buffer> {
  return sharp(photo).resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}
