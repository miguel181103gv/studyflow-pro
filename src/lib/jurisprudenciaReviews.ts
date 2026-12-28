'use client';

import { addDaysISO, todayISO } from '@/lib/utils';

export interface JurisSpacedReview {
  id: string;
  jurisId: string;
  jurisTitle: string;
  statement: string;
  correctAnswer: 'Certo' | 'Errado';
  justification: string;
  intervalDays: 1 | 7 | 30;
  dueDate: string;
  completed: boolean;
  completedAt?: string;
  createdAt: string;
}

export function getJurisReviewsKey(profileId: string): string {
  return `sf_juris_reviews_${profileId || 'default'}`;
}

export function loadJurisReviews(profileId: string): JurisSpacedReview[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getJurisReviewsKey(profileId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as JurisSpacedReview[]) : [];
  } catch {
    return [];
  }
}

export function saveJurisReviews(profileId: string, list: JurisSpacedReview[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getJurisReviewsKey(profileId), JSON.stringify(list));
  } catch {
    // silencioso
  }
}

export function scheduleJurisErrorReviews(
  profileId: string,
  params: {
    jurisId: string;
    jurisTitle: string;
    statement: string;
    correctAnswer: 'Certo' | 'Errado';
    justification: string;
  }
): JurisSpacedReview[] {
  const existing = loadJurisReviews(profileId);
  const today = todayISO();
  const now = new Date().toISOString();
  const intervals: Array<1 | 7 | 30> = [1, 7, 30];

  const added: JurisSpacedReview[] = intervals.map((d) => ({
    id: `jrev_${Date.now()}_${d}_${Math.random().toString(36).slice(2, 6)}`,
    jurisId: params.jurisId,
    jurisTitle: params.jurisTitle,
    statement: params.statement,
    correctAnswer: params.correctAnswer,
    justification: params.justification,
    intervalDays: d,
    dueDate: addDaysISO(today, d),
    completed: false,
    createdAt: now,
  }));

  const next = [...added, ...existing];
  saveJurisReviews(profileId, next);
  return next;
}
