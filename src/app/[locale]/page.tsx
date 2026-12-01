import { SearchX, TriangleAlert } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { MovieGrid, type MovieGridItem } from "@/components/movies/movie-grid";
import { HeroCarousel } from "@/components/movies/hero-carousel";
import { GenreSidebar } from "@/components/catalog/genre-sidebar";
import { Pagination } from "@/components/catalog/pagination";
import { buttonStyles } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  GENRE_KEY_TO_API_NAME,
  getHeroCandidates,
  getHomeCatalog,
  getMoviesByGenre,
  getMoviesByPage,
  MovieNotFoundError,
} from "@/features/catalog/catalog-service";
import { GENRE_KEYS, type GenreKey, type Movie } from "@/features/catalog/catalog-types";
import { resolveLocale } from "@/i18n/routing";

function parsePage(value: string | string[] | undefined): number {
  if (!value) return 1;
  const pageStr = Array.isArray(value) ? value[0] : value;
  const page = parseInt(pageStr, 10);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

export default async function HomePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ genre?: string; page?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  if (!locale) notFound();
  setRequestLocale(locale);

  const { genre: rawGenre, page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const selectedGenreKey = typeof rawGenre === "string" && rawGenre.trim() ? rawGenre.trim() : undefined;
  const isKnownGenre = selectedGenreKey ? (GENRE_KEYS as readonly string[]).includes(selectedGenreKey) : false;

  const t = await getTranslations({ locale, namespace: "home" });
  const tm = await getTranslations({ locale, namespace: "movie" });
  const tg = await getTranslations({ locale, namespace: "genres" });
  const te = await getTranslations({ locale, namespace: "states" });

  // The unfiltered first page already contains everything needed for both the Hero and Grid.
  // Avoid a second, sequential request for the same catalog endpoint.
  const needsIndependentHeroCatalog = Boolean(selectedGenreKey) || page !== 1;

  let homeCatalog: Awaited<ReturnType<typeof getHomeCatalog>> | null = null;
  let heroCandidates: Movie[] = [];
  let result:
    | {
        movies: Movie[];
        metadata: { current_page: string; per_page: string; page_count: string; total_count: string };
        source: "api" | "fixture";
      }
    | undefined;
  let fetchError: Error | null = null;
  let isGenreUnavailable = false;

  if (selectedGenreKey && !isKnownGenre) {
    isGenreUnavailable = true;
    homeCatalog = await getHomeCatalog(locale);
  } else {
    try {
      const catalogPromise =
        selectedGenreKey && isKnownGenre
          ? getMoviesByGenre(GENRE_KEY_TO_API_NAME[selectedGenreKey as GenreKey], page, locale)
          : getMoviesByPage(page, locale);

      if (needsIndependentHeroCatalog) {
        // These requests are independent; run them concurrently instead of serially.
        [homeCatalog, result] = await Promise.all([getHomeCatalog(locale), catalogPromise]);
        heroCandidates =
          homeCatalog.status === "success"
            ? homeCatalog.data.heroCandidates && homeCatalog.data.heroCandidates.length > 0
              ? homeCatalog.data.heroCandidates
              : [homeCatalog.data.featured]
            : [];
      } else {
        // Page 1 supplies both the carousel candidates and the visible 15-item catalog.
        result = await catalogPromise;
        heroCandidates = getHeroCandidates(result.movies);
      }
    } catch (err) {
      if (err instanceof MovieNotFoundError) {
        isGenreUnavailable = true;
      } else {
        fetchError = err as Error;
      }
    }
  }

  // Invalid genre requests still show the same global Hero as before.
  if (selectedGenreKey && !isKnownGenre && homeCatalog?.status === "success") {
    heroCandidates =
      homeCatalog.data.heroCandidates && homeCatalog.data.heroCandidates.length > 0
        ? homeCatalog.data.heroCandidates
        : [homeCatalog.data.featured];
  }

  const plainNumber = new Intl.NumberFormat(locale, { useGrouping: false });
  const ratingFormat = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const metaFor = (movie: Movie): string => {
    const parts: string[] = [];
    const firstGenre = movie.genres[0];
    if (firstGenre) {
      try {
        parts.push(tg(firstGenre));
      } catch {
        parts.push(firstGenre);
      }
    }
    if (movie.year !== null) parts.push(plainNumber.format(movie.year));
    if (movie.runtimeMinutes !== null) {
      parts.push(tm("minutes", { value: plainNumber.format(movie.runtimeMinutes) }));
    }
    return parts.join(" · ");
  };

  const totalCount = result ? Number(result.metadata.total_count) || 0 : 0;
  const perPage = result ? Number(result.metadata.per_page) || 15 : 15;
  const totalPages = result
    ? Number(result.metadata.page_count) || Math.ceil(totalCount / perPage) || 1
    : 1;

  const items: MovieGridItem[] =
    result?.movies.map((movie) => {
      const ratingText = movie.rating === null ? null : ratingFormat.format(movie.rating);
      return {
        id: movie.id,
        title: movie.title,
        year: movie.year,
        rating: movie.rating,
        genres: movie.genres,
        metaText: metaFor(movie),
        ratingText,
        ratingLabel: ratingText === null ? "" : tm("ratingValue", { value: ratingText }),
        notRatedLabel: tm("notRated"),
        art: movie.art,
        posterUrl: movie.posterUrl,
        href: `/movies/${movie.id}`,
      };
    }) ?? [];

  const buildGenreUrl = (genreKey?: string) => {
    if (!genreKey) return "/";
    return `/?genre=${genreKey}&page=1`;
  };

  const genreItems = GENRE_KEYS.map((key) => ({
    key,
    label: tg(key),
    href: buildGenreUrl(key),
  }));

  const buildPageUrl = (targetPage: number) => {
    const sp = new URLSearchParams();
    if (selectedGenreKey) sp.set("genre", selectedGenreKey);
    sp.set("page", String(targetPage));
    return `/?${sp.toString()}`;
  };

  const source = result?.source ?? (homeCatalog?.status === "success" ? homeCatalog.source : "api");

  return (
    <div className="page-container space-y-12 pb-16 pt-4 sm:pt-6">
      {/* Randomized Interactive Hero Carousel */}
      {heroCandidates.length > 0 && (
        <HeroCarousel
          candidates={heroCandidates}
          kicker={t(source === "api" ? "heroKickerApi" : "heroKicker")}
          locale={locale}
        />
      )}

      {/* Main Catalog Section */}
      <section id="picks" aria-labelledby="catalog-title" className="scroll-mt-24 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 id="catalog-title" className="text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
              {t("picksTitle")}
            </h2>
            <p className="text-sm text-muted">
              {t(source === "api" ? "picksNoteApi" : "picksNote")}
            </p>
          </div>

          <div className="shrink-0">
            <GenreSidebar
              ariaLabelledBy="catalog-genres-title"
              genresTitle={t("genresTitle")}
              allLabel={t("allGenres")}
              allHref={buildGenreUrl(undefined)}
              filterButtonLabel={t("filterButton")}
              closeFiltersLabel={t("closeFilters")}
              scrollDownLabel={t("scrollDown")}
              selectedGenreKey={selectedGenreKey}
              genreItems={genreItems}
            />
          </div>
        </div>

        {fetchError ? (
          <EmptyState
            icon={<TriangleAlert className="size-10" />}
            title={te("errorTitle")}
            description={te("errorDescription")}
            action={
              <Link href="/" className={buttonStyles({ size: "md" })}>
                ← {t("allGenres")}
              </Link>
            }
          />
        ) : isGenreUnavailable || items.length === 0 ? (
          <EmptyState
            icon={<SearchX className="size-10" />}
            title={te("emptyTitle")}
            description={t("noResults")}
            action={
              <Link href="/" className={buttonStyles({ size: "md", variant: "secondary" })}>
                ← {t("allGenres")}
              </Link>
            }
          />
        ) : (
          <div className="space-y-8">
            <MovieGrid items={items} />
            <Pagination
              currentPage={page}
              totalPages={totalPages}
              buildPageUrl={buildPageUrl}
              previousLabel={t("previous")}
              nextLabel={t("next")}
              pageInfoLabel={t("pageInfo", {
                current: plainNumber.format(page),
                total: plainNumber.format(totalPages),
              })}
            />
          </div>
        )}
      </section>
    </div>
  );
}
