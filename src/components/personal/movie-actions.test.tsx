import { Profiler } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardPersonalActions, DetailPersonalActions } from "./movie-actions";
import {
  PersonalProvider,
  toggleFavoriteAction,
  toggleWatchedAction,
  toggleWatchlistAction,
} from "@/features/personal/personal-context";
import {
  PERSONAL_STORAGE_KEY,
  resetPersonalStorageCache,
} from "@/features/personal/personal-storage";
import type { MovieSnapshot } from "@/features/personal/personal-types";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: { title?: string }) => {
    if (params?.title) return `${key} (${params.title})`;
    return key;
  },
}));

const mockSnapshot: MovieSnapshot = {
  id: "fixture-actions-1",
  title: "Actions Test",
  year: 2024,
  rating: 8.0,
  posterUrl: "/test.jpg",
  art: null,
  genres: ["drama"],
};

const makeSnapshot = (idx: number): MovieSnapshot => ({
  id: `movie-${idx}`,
  title: `Movie ${idx}`,
  year: 2024,
  rating: 8.0,
  posterUrl: "/test.jpg",
  art: null,
  genres: ["drama"],
});

describe("Personal Movie Actions", () => {
  beforeEach(() => {
    resetPersonalStorageCache();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderWithProvider = (ui: React.ReactElement) => {
    return render(<PersonalProvider>{ui}</PersonalProvider>);
  };

  describe("CardPersonalActions", () => {
    it("renders compact action buttons with accessible labels", () => {
      renderWithProvider(
        <CardPersonalActions id="fixture-actions-1" snapshot={mockSnapshot} />
      );

      const fav = screen.getByTestId("card-favorite-btn");
      const watchlist = screen.getByTestId("card-watchlist-btn");
      const watched = screen.getByTestId("card-watched-btn");

      expect(fav).toHaveAttribute("aria-pressed", "false");
      expect(watchlist).toHaveAttribute("aria-pressed", "false");
      expect(watched).toHaveAttribute("aria-pressed", "false");
    });

    it("stops propagation when clicked so card navigation does not trigger", () => {
      const parentClickHandler = vi.fn();

      renderWithProvider(
        <div onClick={parentClickHandler}>
          <CardPersonalActions id="fixture-actions-1" snapshot={mockSnapshot} />
        </div>
      );

      const fav = screen.getByTestId("card-favorite-btn");
      fireEvent.click(fav);

      expect(fav).toHaveAttribute("aria-pressed", "true");
      expect(parentClickHandler).not.toHaveBeenCalled();
    });

    it("renders 15 cards and isolates Favorite, Watchlist, Watched, and cross-tab updates to movie-1", () => {
      const counts: Record<string, { mount: number; update: number }> = {};
      for (let i = 1; i <= 15; i++) {
        counts[`movie-${i}`] = { mount: 0, update: 0 };
      }

      renderWithProvider(
        <div>
          {Array.from({ length: 15 }, (_, idx) => {
            const id = `movie-${idx + 1}`;
            return (
              <Profiler
                key={id}
                id={id}
                onRender={(profId, phase) => {
                  counts[profId]![phase === "mount" ? "mount" : "update"] += 1;
                }}
              >
                <CardPersonalActions id={id} snapshot={makeSnapshot(idx + 1)} />
              </Profiler>
            );
          })}
        </div>
      );

      for (let i = 1; i <= 15; i++) {
        expect(counts[`movie-${i}`]!.mount).toBe(1);
      }

      const resetUpdates = () => {
        for (let i = 1; i <= 15; i++) counts[`movie-${i}`]!.update = 0;
      };
      const otherUpdatesTotal = () => {
        let sum = 0;
        for (let i = 2; i <= 15; i++) sum += counts[`movie-${i}`]!.update;
        return sum;
      };

      const favButtons = screen.getAllByTestId("card-favorite-btn");
      const watchlistButtons = screen.getAllByTestId("card-watchlist-btn");
      const watchedButtons = screen.getAllByTestId("card-watched-btn");

      // 1. Favorite toggle on movie-1
      resetUpdates();
      fireEvent.click(favButtons[0]!);
      expect(favButtons[0]).toHaveAttribute("aria-pressed", "true");
      expect(counts["movie-1"]!.update).toBe(1);
      expect(otherUpdatesTotal()).toBe(0);

      // 2. Watchlist toggle on movie-1
      resetUpdates();
      fireEvent.click(watchlistButtons[0]!);
      expect(watchlistButtons[0]).toHaveAttribute("aria-pressed", "true");
      expect(counts["movie-1"]!.update).toBe(1);
      expect(otherUpdatesTotal()).toBe(0);

      // 3. Watched toggle on movie-1 (mutual exclusivity clears Watchlist)
      resetUpdates();
      fireEvent.click(watchedButtons[0]!);
      expect(watchedButtons[0]).toHaveAttribute("aria-pressed", "true");
      expect(watchlistButtons[0]).toHaveAttribute("aria-pressed", "false");
      expect(counts["movie-1"]!.update).toBe(1);
      expect(otherUpdatesTotal()).toBe(0);

      // 4. Cross-tab storage event affecting only movie-1
      resetUpdates();
      const updatedPayload = {
        version: 1,
        movies: {
          "movie-1": {
            id: "movie-1",
            snapshot: makeSnapshot(1),
            isFavorite: false,
            listStatus: "watched",
            personalRating: null,
            updatedAt: new Date(Date.now() + 1000).toISOString(),
          },
        },
      };
      window.localStorage.setItem(PERSONAL_STORAGE_KEY, JSON.stringify(updatedPayload));
      act(() => {
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: PERSONAL_STORAGE_KEY,
            newValue: JSON.stringify(updatedPayload),
          })
        );
      });

      expect(favButtons[0]).toHaveAttribute("aria-pressed", "false");
      expect(watchedButtons[0]).toHaveAttribute("aria-pressed", "true");
      expect(counts["movie-1"]!.update).toBe(1);
      expect(otherUpdatesTotal()).toBe(0);
    });

    it("preserves SSR defaults and hydrates without mismatches", () => {
      const ssrHtml = renderToString(
        <PersonalProvider>
          <CardPersonalActions id="fixture-actions-1" snapshot={mockSnapshot} />
        </PersonalProvider>
      );
      expect(ssrHtml).toContain('aria-pressed="false"');

      const container = document.createElement("div");
      container.innerHTML = ssrHtml;
      document.body.appendChild(container);

      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      let root: ReturnType<typeof hydrateRoot> | null = null;
      act(() => {
        root = hydrateRoot(
          container,
          <PersonalProvider>
            <CardPersonalActions id="fixture-actions-1" snapshot={mockSnapshot} />
          </PersonalProvider>
        );
      });

      expect(errorSpy).not.toHaveBeenCalled();
      act(() => {
        root?.unmount();
      });
      container.remove();
    });

    it("supports consecutive mutations without stale snapshots and isolates cards in session-only mode", () => {
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

      const counts: Record<string, number> = { "movie-1": 0, "movie-2": 0 };
      renderWithProvider(
        <div>
          <Profiler
            id="movie-1"
            onRender={(_id, phase) => {
              if (phase === "update") counts["movie-1"] += 1;
            }}
          >
            <CardPersonalActions id="movie-1" snapshot={makeSnapshot(1)} />
          </Profiler>
          <Profiler
            id="movie-2"
            onRender={(_id, phase) => {
              if (phase === "update") counts["movie-2"] += 1;
            }}
          >
            <CardPersonalActions id="movie-2" snapshot={makeSnapshot(2)} />
          </Profiler>
        </div>
      );

      // First mutation flips global isStorageAvailable -> false (valid global update)
      act(() => {
        expect(toggleFavoriteAction("movie-1", makeSnapshot(1))).toBe(false);
      });
      expect(screen.getAllByTestId("card-favorite-btn")[0]).toHaveAttribute("aria-pressed", "true");
      expect(screen.getAllByTestId("card-personal-actions")[0]).toHaveAttribute(
        "title",
        "storageUnavailableNotice"
      );

      // Subsequent single-movie mutations while storage remains unavailable must not rerender movie-2
      counts["movie-1"] = 0;
      counts["movie-2"] = 0;
      act(() => {
        toggleWatchlistAction("movie-1", makeSnapshot(1));
        toggleWatchedAction("movie-1", makeSnapshot(1));
      });

      expect(screen.getAllByTestId("card-watchlist-btn")[0]).toHaveAttribute("aria-pressed", "false");
      expect(screen.getAllByTestId("card-watched-btn")[0]).toHaveAttribute("aria-pressed", "true");
      expect(counts["movie-1"]).toBeGreaterThanOrEqual(1);
      expect(counts["movie-2"]).toBe(0);
    });
  });

  describe("DetailPersonalActions", () => {
    it("renders prominent action pill buttons and updates state on click", () => {
      renderWithProvider(
        <DetailPersonalActions id="fixture-actions-1" snapshot={mockSnapshot} />
      );

      const fav = screen.getByTestId("detail-favorite-btn");
      const watchlist = screen.getByTestId("detail-watchlist-btn");
      const watched = screen.getByTestId("detail-watched-btn");

      expect(fav).toHaveAttribute("aria-pressed", "false");
      expect(watchlist).toHaveAttribute("aria-pressed", "false");
      expect(watched).toHaveAttribute("aria-pressed", "false");

      // Click Favorite
      fireEvent.click(fav);
      expect(fav).toHaveAttribute("aria-pressed", "true");

      // Click Watchlist
      fireEvent.click(watchlist);
      expect(watchlist).toHaveAttribute("aria-pressed", "true");

      // Click Watched - should clear Watchlist
      fireEvent.click(watched);
      expect(watched).toHaveAttribute("aria-pressed", "true");
      expect(watchlist).toHaveAttribute("aria-pressed", "false");
    });

    it("displays storage unavailable notice when storage writes fail", () => {
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

      renderWithProvider(
        <DetailPersonalActions id="fixture-actions-1" snapshot={mockSnapshot} />
      );

      const fav = screen.getByTestId("detail-favorite-btn");
      fireEvent.click(fav);

      expect(screen.getByTestId("storage-unavailable-notice")).toBeInTheDocument();
      expect(screen.getByText("storageUnavailableNotice")).toBeInTheDocument();
    });
  });
});
