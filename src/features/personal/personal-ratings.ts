import type { MovieSnapshot, PersonalRecord, PersonalStorageSchema } from "./personal-types";
import {
  cleanupRecordIfEmpty,
  getPersonalStorageSnapshot,
  sanitizeSnapshot,
  writePersonalStorage,
} from "./personal-storage";

/**
 * Validates that a rating is a finite number between 0 and 10 in 0.5 increments.
 */
export function validatePersonalRating(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 10) return null;
  const doubled = value * 2;
  if (Math.abs(Math.round(doubled) - doubled) > 1e-9) {
    return null;
  }
  return Math.round(doubled) / 2;
}

/**
 * Sets personal rating for a movie (0–10 in 0.5 increments).
 * Independent of Favorites, Watchlist, Watched, or external ratings.
 */
export function setPersonalRatingInStore(
  state: PersonalStorageSchema,
  id: string,
  snapshot: MovieSnapshot,
  rawRating: number
): PersonalStorageSchema {
  const validRating = validatePersonalRating(rawRating);
  if (validRating === null) return state;

  const nextMovies = { ...state.movies };
  const existing = nextMovies[id];
  const now = new Date().toISOString();

  if (existing) {
    const updated: PersonalRecord = {
      ...existing,
      snapshot: { ...existing.snapshot, ...sanitizeSnapshot(snapshot, id) },
      personalRating: validRating,
      updatedAt: now,
    };
    nextMovies[id] = updated;
  } else {
    nextMovies[id] = {
      id,
      snapshot: sanitizeSnapshot(snapshot, id),
      isFavorite: false,
      listStatus: null,
      personalRating: validRating,
      comments: [],
      updatedAt: now,
    };
  }

  return { ...state, movies: nextMovies };
}

/**
 * Clears personal rating for a movie.
 * Prunes the record only if no other personal data exists.
 */
export function clearPersonalRatingInStore(
  state: PersonalStorageSchema,
  id: string
): PersonalStorageSchema {
  const nextMovies = { ...state.movies };
  const existing = nextMovies[id];
  if (!existing) return state;

  const now = new Date().toISOString();
  const updated: PersonalRecord = {
    ...existing,
    personalRating: null,
    updatedAt: now,
  };
  nextMovies[id] = updated;
  cleanupRecordIfEmpty(updated, id, nextMovies);

  return { ...state, movies: nextMovies };
}

/**
 * Persists a personal rating update through the shared personal store.
 */
export function setPersonalRating(
  id: string,
  snapshot: MovieSnapshot,
  rating: number
): boolean {
  const current = getPersonalStorageSnapshot();
  const next = setPersonalRatingInStore(current, id, snapshot, rating);
  return writePersonalStorage(next);
}

/**
 * Clears a personal rating through the shared personal store.
 */
export function clearPersonalRating(id: string): boolean {
  const current = getPersonalStorageSnapshot();
  const next = clearPersonalRatingInStore(current, id);
  return writePersonalStorage(next);
}
