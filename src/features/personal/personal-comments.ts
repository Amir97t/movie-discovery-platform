import type {
  MovieSnapshot,
  PersonalComment,
  PersonalRecord,
  PersonalStorageSchema,
} from "./personal-types";
import {
  cleanupRecordIfEmpty,
  getPersonalStorageSnapshot,
  sanitizeSnapshot,
  writePersonalStorage,
} from "./personal-storage";

export const MAX_COMMENT_LENGTH = 1000;

/**
 * Adds a local comment to a movie record.
 * Generates/sanitizes text, enforces max 1,000 characters, and prevents duplicates.
 */
export function addCommentInStore(
  state: PersonalStorageSchema,
  id: string,
  snapshot: MovieSnapshot,
  comment: PersonalComment
): PersonalStorageSchema {
  const trimmed = comment.text.trim();
  if (!trimmed) return state;
  const sanitizedText =
    trimmed.length > MAX_COMMENT_LENGTH ? trimmed.slice(0, MAX_COMMENT_LENGTH) : trimmed;

  const validComment: PersonalComment = {
    id: comment.id,
    text: sanitizedText,
    createdAt: comment.createdAt || new Date().toISOString(),
  };

  const nextMovies = { ...state.movies };
  const existing = nextMovies[id];
  const now = new Date().toISOString();

  if (existing) {
    const existingComments = Array.isArray(existing.comments) ? existing.comments : [];
    if (existingComments.some((c) => c.id === validComment.id)) {
      return state;
    }
    const updated: PersonalRecord = {
      ...existing,
      snapshot: { ...existing.snapshot, ...sanitizeSnapshot(snapshot, id) },
      comments: [validComment, ...existingComments],
      updatedAt: now,
    };
    nextMovies[id] = updated;
  } else {
    nextMovies[id] = {
      id,
      snapshot: sanitizeSnapshot(snapshot, id),
      isFavorite: false,
      listStatus: null,
      personalRating: null,
      comments: [validComment],
      updatedAt: now,
    };
  }

  return { ...state, movies: nextMovies };
}

/**
 * Deletes a comment by commentId from a movie's record.
 * Prunes the movie record if all other personal data is empty.
 */
export function deleteCommentInStore(
  state: PersonalStorageSchema,
  movieId: string,
  commentId: string
): PersonalStorageSchema {
  const nextMovies = { ...state.movies };
  const existing = nextMovies[movieId];
  if (!existing) return state;

  const existingComments = Array.isArray(existing.comments) ? existing.comments : [];
  const filteredComments = existingComments.filter((c) => c.id !== commentId);

  if (filteredComments.length === existingComments.length) {
    return state;
  }

  const now = new Date().toISOString();
  const updated: PersonalRecord = {
    ...existing,
    comments: filteredComments,
    updatedAt: now,
  };
  nextMovies[movieId] = updated;
  cleanupRecordIfEmpty(updated, movieId, nextMovies);

  return { ...state, movies: nextMovies };
}

/**
 * Adds a comment for a movie and persists it through the shared personal store.
 */
export function addComment(
  id: string,
  snapshot: MovieSnapshot,
  text: string
): PersonalComment | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const commentId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `c_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  const comment: PersonalComment = {
    id: commentId,
    text: trimmed,
    createdAt: new Date().toISOString(),
  };

  const current = getPersonalStorageSnapshot();
  const next = addCommentInStore(current, id, snapshot, comment);
  writePersonalStorage(next);
  return comment;
}

/**
 * Deletes a comment for a movie and persists through the shared personal store.
 */
export function deleteComment(movieId: string, commentId: string): boolean {
  const current = getPersonalStorageSnapshot();
  const next = deleteCommentInStore(current, movieId, commentId);
  return writePersonalStorage(next);
}
