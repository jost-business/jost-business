import type { TransactionSql } from 'postgres';

export const NO_LABEL_MESSAGE = 'No such label';

/**
 * Whether every label exists. FOR SHARE: none of them can be deleted until
 * the transaction ends, so links written in it point at labels that are there.
 */
export async function labelsExist(tx: TransactionSql, labelIds: number[]): Promise<boolean> {
  if (labelIds.length === 0) return true;
  const found = await tx`SELECT id FROM learn_labels WHERE id = ANY(${tx.array(labelIds)}::int[]) FOR SHARE`;
  return found.length === labelIds.length;
}

/** Gives a card exactly these labels (ADR 0010). */
export async function replaceCardLabels(tx: TransactionSql, cardId: string, labelIds: number[]): Promise<void> {
  await tx`DELETE FROM learn_card_labels WHERE card_id = ${cardId}`;
  if (labelIds.length > 0) {
    // A recording's labels may land on the card meanwhile (card-labels runs in its own transaction)
    await tx`INSERT INTO learn_card_labels ${tx(labelIds.map(labelId => ({ card_id: cardId, label_id: labelId })))} ON CONFLICT DO NOTHING`;
  }
}

/** Postgres refused a row because a unique index has its key already. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

/** Trimmed text, or null when nothing is left. */
export function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
