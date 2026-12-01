import * as React from "react";
import { vi, describe, expect, it, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href?: string;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...props }, children),
}));

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    onError,
    preload,
    ...props
  }: {
    src: string;
    alt?: string;
    onError?: () => void;
    preload?: boolean;
    [key: string]: unknown;
  }) => {
    const domProps = { ...props };
    delete domProps.fill;
    delete domProps.priority;
    delete domProps.preload;
    return React.createElement("img", {
      src,
      alt,
      onError,
      "data-preload": preload ? "true" : undefined,
      ...domProps,
    });
  },
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const dicts: Record<string, Record<string, string>> = {
      home: {
        heroKickerApi: "Featured Tonight",
        heroCta: "Browse Catalog",
        viewDetails: "View Details",
        carouselPrev: "Previous slide",
        carouselNext: "Next slide",
        carouselPlay: "Play carousel",
        carouselPause: "Pause carousel",
        carouselSlide: "Go to slide {number}",
        carouselRegion: "Featured movie carousel",
        carouselSlideLabel: "{current} of {total}: {title}",
      },
      movie: {
        minutes: "{value} min",
        ratingValue: "Rating {value}",
        notRated: "Not rated",
      },
      genres: {
        action: "Action",
        scifi: "Sci-Fi",
        drama: "Drama",
      },
    };
    return (key: string, params?: Record<string, unknown>) => {
      let val = dicts[namespace]?.[key] ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          val = val.replace(`{${k}}`, String(v));
        }
      }
      return val;
    };
  },
}));

import { HeroCarousel } from "./hero-carousel";
import type { Movie } from "@/features/catalog/catalog-types";

const createTestMovie = (partial: Partial<Movie> & { id: string; title: string }): Movie => ({
  year: 2024,
  rating: 8.0,
  runtimeMinutes: 120,
  genres: ["action"],
  synopsis: null,
  posterUrl: null,
  backdropUrl: null,
  art: null,
  director: null,
  actors: null,
  country: null,
  imdb_id: null,
  imdb_rating: null,
  website: null,
  ...partial,
});

const mockCandidates: Movie[] = [
  createTestMovie({
    id: "1",
    title: "Movie One",
    year: 2021,
    rating: 8.5,
    runtimeMinutes: 120,
    genres: ["action"],
    synopsis: "First movie synopsis",
    posterUrl: "/posters/1.jpg",
    backdropUrl: "/backdrops/1.jpg",
    art: ["#111", "#222"],
  }),
  createTestMovie({
    id: "2",
    title: "Movie Two",
    year: 2022,
    rating: 7.9,
    runtimeMinutes: 110,
    genres: ["scifi"],
    synopsis: "Second movie synopsis",
    posterUrl: "/posters/2.jpg",
    backdropUrl: "/backdrops/2.jpg",
    art: ["#333", "#444"],
  }),
  createTestMovie({
    id: "3",
    title: "Movie Three",
    year: 2023,
    rating: 9.0,
    runtimeMinutes: 140,
    genres: ["drama"],
    synopsis: "Third movie synopsis",
    posterUrl: "/posters/3.jpg",
    backdropUrl: null,
    art: ["#555", "#666"],
  }),
];

describe("HeroCarousel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders deterministic initial slide for hydration safety matching server candidate order", () => {
    render(<HeroCarousel candidates={mockCandidates} />);

    // First slide title is rendered and points to /movies/1
    const heading = screen.getByRole("heading", { level: 2, name: "Movie One" });
    expect(heading).toBeInTheDocument();
    const detailLink = screen.getByRole("link", { name: "View Details" });
    expect(detailLink).toHaveAttribute("href", "/movies/1");
  });

  it("renders different active initial candidate across randomized server candidate orders", () => {
    // When candidates array starts with Movie Two, Movie Two is the initial active candidate
    const reversedCandidates = [mockCandidates[1], mockCandidates[0], mockCandidates[2]];
    render(<HeroCarousel candidates={reversedCandidates} />);

    const heading = screen.getByRole("heading", { level: 2, name: "Movie Two" });
    expect(heading).toBeInTheDocument();
    const detailLink = screen.getByRole("link", { name: "View Details" });
    expect(detailLink).toHaveAttribute("href", "/movies/2");
  });

  it("navigates to next slide on Next button click and updates active detail URL", () => {
    render(<HeroCarousel candidates={mockCandidates} />);

    expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Details" })).toHaveAttribute("href", "/movies/1");

    const nextBtn = screen.getByRole("button", { name: "Next slide" });
    fireEvent.click(nextBtn);

    // After clicking next, current slide is slide 2 (Movie Two)
    const dot2 = screen.getByRole("tab", { name: "Go to slide 2" });
    expect(dot2).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { level: 2, name: "Movie Two" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Details" })).toHaveAttribute("href", "/movies/2");
  });

  it("navigates to previous slide on Previous button click", () => {
    render(<HeroCarousel candidates={mockCandidates} />);

    const prevBtn = screen.getByRole("button", { name: "Previous slide" });
    fireEvent.click(prevBtn);

    // Wraps around to last slide (slide 3)
    const dot3 = screen.getByRole("tab", { name: "Go to slide 3" });
    expect(dot3).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { level: 2, name: "Movie Three" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Details" })).toHaveAttribute("href", "/movies/3");
  });

  it("pauses and plays rotation when play/pause button is clicked", () => {
    render(<HeroCarousel candidates={mockCandidates} />);

    const pauseBtn = screen.getByRole("button", { name: "Pause carousel" });
    fireEvent.click(pauseBtn);

    // Now button indicates play
    const playBtn = screen.getByRole("button", { name: "Play carousel" });
    expect(playBtn).toBeInTheDocument();

    // Fast forward 7 seconds: index should NOT advance because it's paused
    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

    // Click play to resume
    fireEvent.click(playBtn);
    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(screen.getByRole("tab", { name: "Go to slide 2" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { level: 2, name: "Movie Two" })).toBeInTheDocument();
  });

  it("automatically advances after 7 seconds when playing", () => {
    render(<HeroCarousel candidates={mockCandidates} />);

    expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(7000);
    });

    expect(screen.getByRole("tab", { name: "Go to slide 2" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { level: 2, name: "Movie Two" })).toBeInTheDocument();
  });

  it("renders static hero when only 1 candidate exists without navigation controls", () => {
    render(<HeroCarousel candidates={[mockCandidates[0]]} />);

    expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next slide" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous slide" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pause carousel" })).not.toBeInTheDocument();
  });

  describe("Artwork fallback hierarchy", () => {
    it("prefers backdropUrl when available", () => {
      const movieWithBackdrop = createTestMovie({
        id: "bd-1",
        title: "Backdrop Movie",
        backdropUrl: "/backdrops/bd.jpg",
        posterUrl: "/posters/p.jpg",
      });

      const { container } = render(<HeroCarousel candidates={[movieWithBackdrop]} />);
      const images = container.querySelectorAll("img");
      expect(images).toHaveLength(1);
      expect(images[0]).toHaveAttribute("src", "/backdrops/bd.jpg");
      expect(images[0]).toHaveAttribute(
        "sizes",
        "(max-width: 39.99rem) calc(100vw - 2rem), (max-width: 63.99rem) calc(100vw - 3rem), (max-width: 79.99rem) calc(100vw - 4rem), 76rem",
      );
      expect(images[0]).toHaveAttribute("data-preload", "true");
      expect(images[0]).not.toHaveAttribute("loading");
      expect(images[0]).not.toHaveAttribute("fetchpriority");
    });

    it("falls back to posterUrl in cinematic layout when backdropUrl is absent", () => {
      const moviePosterOnly = createTestMovie({
        id: "poster-only",
        title: "Poster Only Movie",
        backdropUrl: null,
        posterUrl: "/posters/only-poster.jpg",
      });

      render(<HeroCarousel candidates={[moviePosterOnly]} />);
      const posterLayout = screen.getByTestId("poster-fallback-layout");
      expect(posterLayout).toBeInTheDocument();
      // Contains the ambient blurred poster and crisp poster card
      const imgs = posterLayout.querySelectorAll("img");
      expect(imgs.length).toBeGreaterThanOrEqual(1);
      expect(imgs[0]).toHaveAttribute("src", "/posters/only-poster.jpg");
      expect(imgs[0]).toHaveAttribute("data-preload", "true");
      expect(imgs[0]).not.toHaveAttribute("loading");
      expect(imgs[0]).not.toHaveAttribute("fetchpriority");
    });

    it("mounts only the active slide artwork and prioritizes the first slide", () => {
      const { container } = render(<HeroCarousel candidates={mockCandidates} />);
      const firstImage = container.querySelector("img[src='/backdrops/1.jpg']");

      expect(container.querySelectorAll("img")).toHaveLength(1);
      expect(firstImage).toHaveAttribute("data-preload", "true");
      expect(firstImage).not.toHaveAttribute("loading");
      expect(firstImage).not.toHaveAttribute("fetchpriority");

      fireEvent.click(screen.getByRole("button", { name: "Next slide" }));

      const secondImage = container.querySelector("img[src='/backdrops/2.jpg']");
      expect(firstImage).not.toBeInTheDocument();
      expect(container.querySelectorAll("img")).toHaveLength(1);
      expect(secondImage).not.toHaveAttribute("data-preload");
      expect(secondImage).toHaveAttribute("loading", "eager");
      expect(secondImage).toHaveAttribute("fetchpriority", "auto");
    });

    it("falls back to posterUrl when backdrop image load triggers onError", () => {
      const movie = createTestMovie({
        id: "err-bd",
        title: "Backdrop Error Movie",
        backdropUrl: "/backdrops/fails.jpg",
        posterUrl: "/posters/fallback.jpg",
      });

      const { container } = render(<HeroCarousel candidates={[movie]} />);
      const backdropImg = container.querySelector("img[src='/backdrops/fails.jpg']");
      expect(backdropImg).toBeInTheDocument();

      // Trigger backdrop image error
      fireEvent.error(backdropImg!);

      // Should now show poster fallback layout
      expect(screen.getByTestId("poster-fallback-layout")).toBeInTheDocument();
    });

    it("falls back to fixture gradient artwork when backdrop and poster are absent", () => {
      const fixtureMovie = createTestMovie({
        id: "fixture-only",
        title: "Gradient Art Movie",
        backdropUrl: null,
        posterUrl: null,
        art: ["#ff0000", "#0000ff"],
      });

      const { container } = render(<HeroCarousel candidates={[fixtureMovie]} />);
      const slide = container.querySelector("[role='group']");
      expect(slide).toHaveStyle({
        backgroundImage: "linear-gradient(135deg, #ff0000 0%, #0000ff 100%)",
      });
      // BrandMark is also present as watermark overlay on non-image art
      expect(screen.getByTestId("hero-brandmark-fallback")).toBeInTheDocument();
    });

    it("renders BrandMark as final fallback when neither backdrop nor poster exists", () => {
      const minimalMovie = createTestMovie({
        id: "no-art",
        title: "No Art Movie",
        backdropUrl: null,
        posterUrl: null,
        art: null,
      });

      render(<HeroCarousel candidates={[minimalMovie]} />);
      expect(screen.getByTestId("hero-brandmark-fallback")).toBeInTheDocument();
    });
  });

  describe("Focus management and pause behavior", () => {
    it("pauses rotation while focus is inside carousel and retains pause when moving between controls", () => {
      render(<HeroCarousel candidates={mockCandidates} />);

      const carousel = screen.getByRole("region", { name: "Featured movie carousel" });
      const nextBtn = screen.getByRole("button", { name: "Next slide" });
      const pauseBtn = screen.getByRole("button", { name: "Pause carousel" });

      // Focus enters carousel onto Next button
      fireEvent.focus(carousel);
      fireEvent.focus(nextBtn);

      // Advance time by 7s: should NOT auto-advance because focused
      act(() => {
        vi.advanceTimersByTime(7000);
      });
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      // Move focus from next button to pause button (relatedTarget is inside carousel)
      fireEvent.blur(carousel, { relatedTarget: pauseBtn });
      act(() => {
        vi.advanceTimersByTime(7000);
      });
      // Still on slide 1 because focus did not leave the carousel container
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      // Blur completely outside carousel
      fireEvent.blur(carousel, { relatedTarget: document.body });
      act(() => {
        vi.advanceTimersByTime(7000);
      });
      // Now auto-advances to slide 2
      expect(screen.getByRole("heading", { level: 2, name: "Movie Two" })).toBeInTheDocument();
    });
  });

  describe("Touch and swipe navigation", () => {
    it("advances to next slide on swipe left (deltaX < -45)", () => {
      render(<HeroCarousel candidates={mockCandidates} />);
      const carousel = screen.getByRole("region", { name: "Featured movie carousel" });

      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      fireEvent.touchStart(carousel, {
        touches: [{ clientX: 200, clientY: 100 }],
      });
      fireEvent.touchEnd(carousel, {
        changedTouches: [{ clientX: 140, clientY: 100 }],
      });

      expect(screen.getByRole("heading", { level: 2, name: "Movie Two" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Go to slide 2" })).toHaveAttribute("aria-selected", "true");
    });

    it("returns to previous slide on swipe right (deltaX > 45)", () => {
      render(<HeroCarousel candidates={mockCandidates} />);
      const carousel = screen.getByRole("region", { name: "Featured movie carousel" });

      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      // Swipe right wraps to last slide (Movie Three)
      fireEvent.touchStart(carousel, {
        touches: [{ clientX: 100, clientY: 100 }],
      });
      fireEvent.touchEnd(carousel, {
        changedTouches: [{ clientX: 160, clientY: 100 }],
      });

      expect(screen.getByRole("heading", { level: 2, name: "Movie Three" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Go to slide 3" })).toHaveAttribute("aria-selected", "true");
    });

    it("ignores swipe gestures when vertical movement dominates (page scroll)", () => {
      render(<HeroCarousel candidates={mockCandidates} />);
      const carousel = screen.getByRole("region", { name: "Featured movie carousel" });

      // Moving deltaX = -50, but deltaY = 120 (vertical scroll)
      fireEvent.touchStart(carousel, {
        touches: [{ clientX: 200, clientY: 100 }],
      });
      fireEvent.touchEnd(carousel, {
        changedTouches: [{ clientX: 150, clientY: 220 }],
      });

      // Still on slide 1
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();
    });

    it("ignores swipe gestures that originate on interactive links or buttons", () => {
      render(<HeroCarousel candidates={mockCandidates} />);
      const link = screen.getByRole("link", { name: "View Details" });

      fireEvent.touchStart(link, {
        touches: [{ clientX: 200, clientY: 100 }],
      });
      fireEvent.touchEnd(link, {
        changedTouches: [{ clientX: 100, clientY: 100 }],
      });

      // Still on slide 1
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();
    });
  });

  describe("Breakpoint-aware layout and auto-rotation", () => {
    it("positions Previous and Next at opposite logical edges with vertical centering and responsive visibility", () => {
      render(<HeroCarousel candidates={mockCandidates} />);

      const prevBtn = screen.getByRole("button", { name: "Previous slide" });
      const nextBtn = screen.getByRole("button", { name: "Next slide" });
      const pauseBtn = screen.getByRole("button", { name: "Pause carousel" });

      expect(prevBtn).toHaveClass("start-2", "sm:start-4", "lg:start-6", "top-1/2", "-translate-y-1/2");
      expect(prevBtn).toHaveClass("flex", "size-11", "touch-manipulation");
      expect(prevBtn.querySelector("span")).toHaveClass("size-9", "sm:size-10", "lg:size-11");
      expect(prevBtn).not.toHaveClass("hidden");

      expect(nextBtn).toHaveClass("end-2", "sm:end-4", "lg:end-6", "top-1/2", "-translate-y-1/2");
      expect(nextBtn).toHaveClass("flex", "size-11", "touch-manipulation");
      expect(nextBtn.querySelector("span")).toHaveClass("size-9", "sm:size-10", "lg:size-11");
      expect(nextBtn).not.toHaveClass("hidden");

      expect(pauseBtn).toHaveClass("hidden", "lg:flex");
      expect(pauseBtn).toHaveClass("top-4", "end-4", "sm:top-6", "sm:end-6");
    });

    it("disables automatic rotation when viewport is below desktop breakpoint (lg)", () => {
      // Mock matchMedia returning false for min-width: 1024px
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === "(min-width: 1024px)" ? false : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      render(<HeroCarousel candidates={mockCandidates} />);

      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(7000);
      });

      // Should remain on slide 1 because auto-rotation is disabled below lg
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();
    });

    it("supports keyboard arrow navigation on carousel region and does not intercept on interactive children", () => {
      render(<HeroCarousel candidates={mockCandidates} />);
      const carousel = screen.getByRole("region", { name: "Featured movie carousel" });

      expect(carousel).toHaveAttribute("tabindex", "0");
      expect(carousel).toHaveAttribute("aria-roledescription", "carousel");
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      // Press ArrowRight directly on carousel to advance
      fireEvent.keyDown(carousel, { key: "ArrowRight" });
      expect(screen.getByRole("heading", { level: 2, name: "Movie Two" })).toBeInTheDocument();

      // Press ArrowLeft to return
      fireEvent.keyDown(carousel, { key: "ArrowLeft" });
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();

      // When an interactive link inside the carousel receives arrow keys, it is NOT intercepted
      const link = screen.getByRole("link", { name: "View Details" });
      fireEvent.keyDown(link, { key: "ArrowRight" });
      // Remains on Movie One because link arrow navigation is preserved
      expect(screen.getByRole("heading", { level: 2, name: "Movie One" })).toBeInTheDocument();
    });
  });
});
