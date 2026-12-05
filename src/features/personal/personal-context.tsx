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

  const toggleFavorite = useCallback(
    (id: string, snapshot: MovieSnapshot): boolean => {
      const current = getPersonalStorageSnapshot();
      const next = toggleFavoriteInStore(current, id, snapshot);
      return writePersonalStorage(next);
    },
    []
  );

  const toggleWatchlist = useCallback(
    (id: string, snapshot: MovieSnapshot): boolean => {
      const current = getPersonalStorageSnapshot();
      const next = toggleWatchlistInStore(current, id, snapshot);
      return writePersonalStorage(next);
    },
    []
  );

  const toggleWatched = useCallback(
    (id: string, snapshot: MovieSnapshot): boolean => {
      const current = getPersonalStorageSnapshot();
      const next = toggleWatchedInStore(current, id, snapshot);
      return writePersonalStorage(next);
    },
    []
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
      toggleFavorite,
      toggleWatchlist,
      toggleWatched,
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
      toggleFavorite,
      toggleWatchlist,
      toggleWatched,
      getFavorites,
      getWatchlist,
      getWatched,
    ]
  );

  return (
    <PersonalContext.Provider value={value}>{children}</PersonalContext.Provider>
  );
}

export function usePersonal() {
  const ctx = useContext(PersonalContext);
  if (!ctx) {
    throw new Error("usePersonal must be used within a PersonalProvider");
  }
  return ctx;
}
