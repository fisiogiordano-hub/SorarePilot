import type { UserCard } from './collection-service';

export interface LineupSlot {
  positionLabel: 'GK' | 'DEF' | 'MID' | 'FWD' | 'EXTRA';
  requiredPosition?: 'Goalkeeper' | 'Defender' | 'Midfielder' | 'Forward';
  card: UserCard | null;
}

export interface ProposedLineup {
  slots: Record<string, UserCard | null>;
  totalExpectedScore: number;
}

/**
 * Calcola il punteggio atteso reale di una carta partendo dalla media SO5 disponibile
 * (L5 o L10/base) e dal bonus reale della carta, senza basi fittizie.
 */
export const calculateCardExpectedScore = (card: UserCard): number => {
  const anyCard = card as any;
  const rawBase =
    typeof card.last5Average === 'number' && Number.isFinite(card.last5Average) && card.last5Average > 0
      ? card.last5Average
      : (typeof anyCard?.last10Average === 'number' && Number.isFinite(anyCard.last10Average) && anyCard.last10Average > 0
        ? anyCard.last10Average
        : (typeof anyCard?.l10Average === 'number' && Number.isFinite(anyCard.l10Average) && anyCard.l10Average > 0
          ? anyCard.l10Average
          : 0));
  const bonusPct = typeof card.bonus === 'number' && Number.isFinite(card.bonus) ? card.bonus : 0;
  const bonusMultiplier = 1 + bonusPct / 100;
  return Math.round(rawBase * bonusMultiplier * 10) / 10;
};

/**
 * Algoritmo di ottimizzazione: seleziona le carte col miglior punteggio reale per ogni ruolo
 */
export const optimizeLineup = (availableCards: UserCard[]): ProposedLineup => {
  const cardsWithScores = availableCards.map((c) => ({
    card: c,
    score: calculateCardExpectedScore(c),
  }));

  const getBestForPosition = (
    pos: string,
    usedIds: Set<string>
  ): UserCard | null => {
    const candidates = cardsWithScores
      .filter((item) => item.card.position === pos && !usedIds.has(item.card.id))
      .sort((a, b) => b.score - a.score);
    return candidates[0] ? candidates[0].card : null;
  };

  const usedCardIds = new Set<string>();

  const gk = getBestForPosition('Goalkeeper', usedCardIds);
  if (gk) usedCardIds.add(gk.id);

  const def = getBestForPosition('Defender', usedCardIds);
  if (def) usedCardIds.add(def.id);

  const mid = getBestForPosition('Midfielder', usedCardIds);
  if (mid) usedCardIds.add(mid.id);

  const fwd = getBestForPosition('Forward', usedCardIds);
  if (fwd) usedCardIds.add(fwd.id);

  const remainingCandidates = cardsWithScores
    .filter((item) => !usedCardIds.has(item.card.id))
    .sort((a, b) => b.score - a.score);

  const extra = remainingCandidates[0] ? remainingCandidates[0].card : null;

  const slots = {
    GK: gk,
    DEF: def,
    MID: mid,
    FWD: fwd,
    EXTRA: extra,
  };

  const totalExpectedScore = Object.values(slots)
    .filter((c): c is UserCard => c !== null)
    .reduce((sum, card) => sum + calculateCardExpectedScore(card), 0);

  return {
    slots,
    totalExpectedScore: Math.round(totalExpectedScore * 10) / 10,
  };
};
