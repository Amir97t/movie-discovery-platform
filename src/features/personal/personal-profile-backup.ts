import type {
  GenreCount,
  ImportPreviewSummary,
  ImportValidationResult,
  PersonalBackupV1,
  PersonalComment,
  PersonalProfile,
  PersonalRecord,
  PersonalStatistics,
  PersonalStorageSchema,
} from "./personal-types";
import { MAX_COMMENT_LENGTH } from "./personal-comments";
import { validatePersonalRating } from "./personal-ratings";
import {
  CURRENT_STORAGE_VERSION,
  getPersonalStorageSnapshot,
  isRecordEmpty,
  parseTimestampSafe,
  sanitizeSnapshot,
  writePersonalStorage,
} from "./personal-storage";

export const MAX_DISPLAY_NAME_LENGTH = 50;
export const MAX_BIO_LENGTH = 280;
export const BACKUP_FORMAT_IDENTIFIER = "movie-discovery-platform-backup";

/**
 * Merges a remote or imported personal state into local state for backup import.
 */
export function mergePersonalStates(
  local: PersonalStorageSchema,
  remote: PersonalStorageSchema | PersonalBackupV1
): PersonalStorageSchema {
  const mergedMovies: Record<string, PersonalRecord> = { ...local.movies };

  for (const [id, remoteRecord] of Object.entries(remote.movies)) {
    const existing = mergedMovies[id];
    if (!existing) {
      mergedMovies[id] = { ...remoteRecord };
      continue;
    }

    // 1. Favorites union
    const isFavorite = existing.isFavorite || remoteRecord.isFavorite;

    // 2. Watchlist/Watched conflict resolution by validated timestamp
    let listStatus = existing.listStatus;
    if (remoteRecord.listStatus && !existing.listStatus) {
      listStatus = remoteRecord.listStatus;
    } else if (remoteRecord.listStatus && existing.listStatus) {
      if (remoteRecord.listStatus === existing.listStatus) {
        listStatus = existing.listStatus;
      } else {
        const existingTime = parseTimestampSafe(existing.updatedAt);
        const remoteTime = parseTimestampSafe(remoteRecord.updatedAt);

        if (existingTime !== null && remoteTime !== null) {
          if (remoteTime > existingTime) {
            listStatus = remoteRecord.listStatus;
          } else if (existingTime > remoteTime) {
            listStatus = existing.listStatus;
          } else {
            // Deterministic tie rule for exact equal timestamps:
            // "watched" takes precedence over "watchlist" because watched denotes completion
            listStatus =
              remoteRecord.listStatus === "watched" || existing.listStatus === "watched"
                ? "watched"
                : remoteRecord.listStatus;
          }
        } else if (remoteTime !== null) {
          listStatus = remoteRecord.listStatus;
        } else if (existingTime !== null) {
          listStatus = existing.listStatus;
        } else {
          // Both timestamps invalid/missing: deterministic tie rule
          listStatus =
            remoteRecord.listStatus === "watched" || existing.listStatus === "watched"
              ? "watched"
              : remoteRecord.listStatus;
        }
      }
    }

    // 3. Personal rating: remote value takes precedence if defined
    let personalRating = existing.personalRating;
    if (remoteRecord.personalRating !== undefined && remoteRecord.personalRating !== null) {
      personalRating = remoteRecord.personalRating;
    }

    // 4. Comments: merge by unique ID
    const existingComments = Array.isArray(existing.comments) ? existing.comments : [];
    const remoteComments = Array.isArray(remoteRecord.comments) ? remoteRecord.comments : [];
    const commentMap = new Map<string, PersonalComment>();
    for (const c of existingComments) {
      commentMap.set(c.id, c);
    }
    for (const c of remoteComments) {
      commentMap.set(c.id, c);
    }
    const mergedComments = Array.from(commentMap.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );

    // 5. Snapshot: prefer remote if complete
    const mergedSnapshot = {
      ...existing.snapshot,
      ...remoteRecord.snapshot,
    };

    const existingTime = parseTimestampSafe(existing.updatedAt) ?? 0;
    const remoteTime = parseTimestampSafe(remoteRecord.updatedAt) ?? 0;
    const maxTime = Math.max(existingTime, remoteTime);
    const updatedAt = maxTime > 0 ? new Date(maxTime).toISOString() : new Date().toISOString();

    const mergedRecord: PersonalRecord = {
      id,
      snapshot: mergedSnapshot,
      isFavorite,
      listStatus,
      personalRating,
      comments: mergedComments.length > 0 ? mergedComments : undefined,
      updatedAt,
    };

    if (!isRecordEmpty(mergedRecord)) {
      mergedMovies[id] = mergedRecord;
    } else {
      delete mergedMovies[id];
    }
  }

  // Profile merge: prefer local profile if present and non-empty, otherwise remote
  let profile = local.profile;
  if (!profile || (!profile.displayName && !profile.bio)) {
    if (remote.profile && (remote.profile.displayName || remote.profile.bio)) {
      profile = { ...remote.profile };
    }
  }

  return {
    version: CURRENT_STORAGE_VERSION,
    movies: mergedMovies,
    profile,
  };
}

/**
 * Updates or clears personal profile information (display name and bio).
 */
export function updateProfileInStore(
  state: PersonalStorageSchema,
  profile: { displayName: string; bio: string }
): PersonalStorageSchema {
  const trimmedName = profile.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const trimmedBio = profile.bio.trim().slice(0, MAX_BIO_LENGTH);

  return {
    ...state,
    profile: {
      displayName: trimmedName,
      bio: trimmedBio,
    },
  };
}

/**
 * Computes live derived personal statistics from stored records without duplicate counters.
 * - Counts Favorites, Watchlist, and Watched independently.
 * - Counts 0 as a valid rating, including it in the average calculation.
 * - Calculates genre breakdown from favorited movies only.
 */
export function calculatePersonalStatistics(
  state: PersonalStorageSchema
): PersonalStatistics {
  let favoritesCount = 0;
  let watchlistCount = 0;
  let watchedCount = 0;
  let ratedCount = 0;
  let ratingSum = 0;
  let totalCommentsCount = 0;
  const genreCounts: Record<string, number> = {};

  for (const record of Object.values(state.movies)) {
    if (record.isFavorite) {
      favoritesCount++;
      if (record.snapshot && Array.isArray(record.snapshot.genres)) {
        for (const genre of record.snapshot.genres) {
          if (typeof genre === "string" && genre.trim()) {
            const g = genre.trim();
            genreCounts[g] = (genreCounts[g] || 0) + 1;
          }
        }
      }
    }

    if (record.listStatus === "watchlist") {
      watchlistCount++;
    } else if (record.listStatus === "watched") {
      watchedCount++;
    }

    if (typeof record.personalRating === "number" && !Number.isNaN(record.personalRating)) {
      ratedCount++;
      ratingSum += record.personalRating;
    }

    if (Array.isArray(record.comments)) {
      totalCommentsCount += record.comments.length;
    }
  }

  const averageRating = ratedCount > 0 ? ratingSum / ratedCount : null;

  const favoriteGenres: GenreCount[] = Object.entries(genreCounts)
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre));

  return {
    favoritesCount,
    watchlistCount,
    watchedCount,
    ratedCount,
    averageRating,
    totalCommentsCount,
    favoriteGenres,
  };
}

/**
 * Generates an export payload object for backup download.
 */
export function createPersonalBackup(
  state: PersonalStorageSchema
): PersonalBackupV1 {
  return {
    format: BACKUP_FORMAT_IDENTIFIER,
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: state.profile ? { ...state.profile } : undefined,
    movies: { ...state.movies },
  };
}

/**
 * Validates an unknown raw import object against the backup schema.
 * Rejects corrupt, oversized, or invalid structure completely.
 */
export function validateImportPayload(raw: unknown): ImportValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { success: false, error: "Invalid backup file: not a JSON object." };
  }

  const candidate = raw as Record<string, unknown>;

  if (candidate.format !== BACKUP_FORMAT_IDENTIFIER) {
    return {
      success: false,
      error: `Unsupported backup format. Expected "${BACKUP_FORMAT_IDENTIFIER}".`,
    };
  }

  if (candidate.version !== 1) {
    return {
      success: false,
      error: `Unsupported schema version: ${candidate.version}. Expected version 1.`,
    };
  }

  if (!candidate.movies || typeof candidate.movies !== "object" || Array.isArray(candidate.movies)) {
    return { success: false, error: "Invalid backup: 'movies' object is missing or malformed." };
  }

  const rawMovies = candidate.movies as Record<string, unknown>;
  const movieCount = Object.keys(rawMovies).length;
  if (movieCount > 5000) {
    return { success: false, error: "Backup exceeds maximum supported limit (5,000 titles)." };
  }

  let profile: PersonalProfile | undefined = undefined;
  if (candidate.profile) {
    if (typeof candidate.profile !== "object" || Array.isArray(candidate.profile)) {
      return { success: false, error: "Invalid profile data in backup file." };
    }
    const rawProfile = candidate.profile as Record<string, unknown>;
    profile = {
      displayName: typeof rawProfile.displayName === "string" ? rawProfile.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH) : "",
      bio: typeof rawProfile.bio === "string" ? rawProfile.bio.slice(0, MAX_BIO_LENGTH) : "",
    };
  }

  const validatedMovies: Record<string, PersonalRecord> = {};
  let favoritesCount = 0;
  let watchlistCount = 0;
  let watchedCount = 0;
  let ratedCount = 0;
  let commentsCount = 0;

  for (const [key, item] of Object.entries(rawMovies)) {
    if (!item || typeof item !== "object") {
      return { success: false, error: `Invalid movie entry for ID "${key}".` };
    }

    const m = item as Record<string, unknown>;
    const id = typeof m.id === "string" && m.id.trim() ? m.id.trim() : key;
    const isFavorite = m.isFavorite === true;

    let listStatus: "watchlist" | "watched" | null = null;
    if (m.listStatus === "watchlist" || m.listStatus === "watched") {
      listStatus = m.listStatus;
    }

    let personalRating: number | null = null;
    if (m.personalRating !== undefined && m.personalRating !== null) {
      const validatedRating = validatePersonalRating(m.personalRating);
      if (validatedRating === null) {
        return {
          success: false,
          error: `Invalid rating value for movie "${id}". Ratings must be numbers between 0 and 10 divisible by 0.5.`,
        };
      }
      personalRating = validatedRating;
    }

    const comments: PersonalComment[] = [];
    if (Array.isArray(m.comments)) {
      for (const c of m.comments) {
        if (!c || typeof c !== "object") {
          return { success: false, error: `Invalid comment object in movie "${id}".` };
        }
        const commentObj = c as Record<string, unknown>;
        if (typeof commentObj.id !== "string" || !commentObj.id.trim()) {
          return { success: false, error: `Comment missing ID in movie "${id}".` };
        }
        if (typeof commentObj.text !== "string" || !commentObj.text.trim()) {
          return { success: false, error: `Comment text missing in movie "${id}".` };
        }
        if (commentObj.text.length > MAX_COMMENT_LENGTH) {
          return { success: false, error: `Comment in movie "${id}" exceeds ${MAX_COMMENT_LENGTH} characters.` };
        }
        comments.push({
          id: commentObj.id.trim(),
          text: commentObj.text.trim(),
          createdAt:
            typeof commentObj.createdAt === "string" && commentObj.createdAt.trim()
              ? commentObj.createdAt
              : new Date().toISOString(),
        });
      }
    }

    const updatedAt =
      typeof m.updatedAt === "string" && m.updatedAt.trim()
        ? m.updatedAt
        : new Date().toISOString();

    const snapshot = sanitizeSnapshot(m.snapshot, id);

    const record: PersonalRecord = {
      id,
      snapshot,
      isFavorite,
      listStatus,
      personalRating,
      comments: comments.length > 0 ? comments : undefined,
      updatedAt,
    };

    if (!isRecordEmpty(record)) {
      validatedMovies[id] = record;
      if (isFavorite) favoritesCount++;
      if (listStatus === "watchlist") watchlistCount++;
      if (listStatus === "watched") watchedCount++;
      if (personalRating !== null) ratedCount++;
      commentsCount += comments.length;
    }
  }

  const validBackup: PersonalBackupV1 = {
    format: BACKUP_FORMAT_IDENTIFIER,
    version: 1,
    exportedAt:
      typeof candidate.exportedAt === "string" && candidate.exportedAt.trim()
        ? candidate.exportedAt
        : new Date().toISOString(),
    profile,
    movies: validatedMovies,
  };

  const summary: ImportPreviewSummary = {
    moviesCount: Object.keys(validatedMovies).length,
    favoritesCount,
    watchlistCount,
    watchedCount,
    ratedCount,
    commentsCount,
    hasProfile: Boolean(profile && (profile.displayName || profile.bio)),
    profileDisplayName: profile?.displayName || undefined,
  };

  return {
    success: true,
    data: validBackup,
    summary,
  };
}

/**
 * Merges a validated backup into current personal state.
 */
export function mergeImportedDataInStore(
  currentState: PersonalStorageSchema,
  backup: PersonalBackupV1
): PersonalStorageSchema {
  const merged = mergePersonalStates(currentState, backup);
  if (backup.profile && (backup.profile.displayName || backup.profile.bio)) {
    merged.profile = { ...backup.profile };
  }
  return merged;
}

export function resetPersonalDataInStore(): PersonalStorageSchema {
  return {
    version: CURRENT_STORAGE_VERSION,
    movies: {},
    profile: undefined,
  };
}

export function updateProfile(profile: { displayName: string; bio: string }): boolean {
  const current = getPersonalStorageSnapshot();
  const next = updateProfileInStore(current, profile);
  return writePersonalStorage(next);
}

export function exportBackup(): PersonalBackupV1 {
  const current = getPersonalStorageSnapshot();
  return createPersonalBackup(current);
}

export function importBackup(backup: PersonalBackupV1): boolean {
  const current = getPersonalStorageSnapshot();
  const next = mergeImportedDataInStore(current, backup);
  return writePersonalStorage(next);
}

export function resetAllData(): boolean {
  const next = resetPersonalDataInStore();
  return writePersonalStorage(next);
}
