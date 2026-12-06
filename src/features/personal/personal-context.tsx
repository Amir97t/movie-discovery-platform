"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type {
  MovieSnapshot,
  PersonalRecord,
  PersonalStorageSchema,
} from "./personal-types";
import {
  getInitialPersonalState,
  getPersonalStorageSnapshot,
  isPersonalStorageAvailable,
  subscribePersonalStorage,
  toggleFavoriteInStore,
  toggleWatchedInStore,
  toggleWatchlistInStore,
  writePersonalStorage,
} from "./personal-storage";

const FAVORITE_BIT = 1;
const WATCHLIST_BIT = 2;
const WATCHED_BIT = 4;

export interface PersonalStatusValue {
  isReady: boolean;
  isStorageAvailable: boolean;
}

export interface MoviePersonalStatus {
  isFavorite: boolean;
  isWatchlist: boolean;
  isWatched: boolean;
}

export interface PersonalContextValue {
  isReady: boolean;
  isStorageAvailable: boolean;
  state: PersonalStorageSchema;
  isFavorite: (id: string) => boolean;
  isWatchlist: (id: string) => boolean;
  isWatched: (id: string) => boolean;
  toggleFavorite: (id: string, snapshot: MovieSnapshot) => boolean;
  toggleWatchlist: (id: string, snapshot: MovieSnapshot) => boolean;
  toggleWatched: (id: string, snapshot: MovieSnapshot) => boolean;
  getFavorites: () => PersonalRecord[];
  getWatchlist: () => PersonalRecord[];
  getWatched: () => PersonalRecord[];
}

const PersonalContext = createContext<PersonalContextValue | null>(null);
const PersonalStatusContext = createContext<PersonalStatusValue | null>(null);

/**
 * Stable module-level toggle actions reading the latest shared store snapshot at click time.
 */
export function toggleFavoriteAction(id: string, snapshot: MovieSnapshot): boolean {
  const current = getPersonalStorageSnapshot();
  const next = toggleFavoriteInStore(current, id, snapshot);
  return writePersonalStorage(next);
}

export function toggleWatchlistAction(id: string, snapshot: MovieSnapshot): boolean {
  const current = getPersonalStorageSnapshot();
  const next = toggleWatchlistInStore(current, id, snapshot);
  return writePersonalStorage(next);
}

export function toggleWatchedAction(id: string, snapshot: MovieSnapshot): boolean {
  const current = getPersonalStorageSnapshot();
  const next = toggleWatchedInStore(current, id, snapshot);
  return writePersonalStorage(next);
}

function getMovieStatusMask(id: string): number {
  const record = getPersonalStorageSnapshot().movies[id];
  if (!record) return 0;
  return (
    (record.isFavorite ? FAVORITE_BIT : 0) |
    (record.listStatus === "watchlist" ? WATCHLIST_BIT : 0) |
    (record.listStatus === "watched" ? WATCHED_BIT : 0)
  );
}

function getServerMovieStatusMask(): number {
  return 0;
}

/**
 * Subscribes only to the Favorite/Watchlist/Watched bitmask for a single movie ID.
 */
export function useMoviePersonalStatus(id: string): MoviePersonalStatus {
  const mask = useSyncExternalStore(
    subscribePersonalStorage,
    () => getMovieStatusMask(id),
    getServerMovieStatusMask
  );

  return useMemo(
    () => ({
      isFavorite: (mask & FAVORITE_BIT) !== 0,
      isWatchlist: (mask & WATCHLIST_BIT) !== 0,
      isWatched: (mask & WATCHED_BIT) !== 0,
    }),
    [mask]
  );
}

/**
 * Reads global personal-storage readiness and availability without subscribing to movie mutations.
 */
export function usePersonalStatus(): PersonalStatusValue {
  const ctx = useContext(PersonalStatusContext);
  if (!ctx) {
    throw new Error("usePersonalStatus must be used within a PersonalProvider");
  }
  return ctx;
}

export function PersonalProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(
    subscribePersonalStorage,
    getPersonalStorageSnapshot,
    getInitialPersonalState
  );

  const isStorageAvailable = useSyncExternalStore(
    subscribePersonalStorage,
    isPersonalStorageAvailable,
    () => true
  );

  const statusValue = useMemo<PersonalStatusValue>(
    () => ({
      isReady: true,
      isStorageAvailable,
    }),
    [isStorageAvailable]
  );

  const isFavorite = useCallback(
    (id: string) => Boolean(state.movies[id]?.isFavorite),
    [state.movies]
  );

  const isWatchlist = useCallback(
    (id: string) => state.movies[id]?.listStatus === "watchlist",
    [state.movies]
  );

  const isWatched = useCallback(
    (id: string) => state.movies[id]?.listStatus === "watched",
    [state.movies]
  );

  const getFavorites = useCallback(() => {
    return Object.values(state.movies).filter((m) => m.isFavorite);
  }, [state.movies]);

  const getWatchlist = useCallback(() => {
    return Object.values(state.movies).filter((m) => m.listStatus === "watchlist");
  }, [state.movies]);

  const getWatched = useCallback(() => {
    return Object.values(state.movies).filter((m) => m.listStatus === "watched");
  }, [state.movies]);

  const value = useMemo<PersonalContextValue>(
    () => ({
      isReady: true,
      isStorageAvailable,
      state,
      isFavorite,
      isWatchlist,
      isWatched,
      toggleFavorite: toggleFavoriteAction,
      toggleWatchlist: toggleWatchlistAction,
      toggleWatched: toggleWatchedAction,
      getFavorites,
      getWatchlist,
      getWatched,
    }),
    [
      isStorageAvailable,
      state,
      isFavorite,
      isWatchlist,
      isWatched,
      getFavorites,
      getWatchlist,
      getWatched,
    ]
  );

  return (
    <PersonalStatusContext.Provider value={statusValue}>
      <PersonalContext.Provider value={value}>{children}</PersonalContext.Provider>
    </PersonalStatusContext.Provider>
  );
}

export function usePersonal() {
  const ctx = useContext(PersonalContext);
  if (!ctx) {
    throw new Error("usePersonal must be used within a PersonalProvider");
  }
  return ctx;
}
