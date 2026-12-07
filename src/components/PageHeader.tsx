import type { ReactNode } from "react";
import { useHeaderColor } from "../store/ui";

/** Big header for album, playlist, liked songs and local files pages: blurred artwork + color wash. */
export function PageHeader({
  color,
  cover,
  kind,
  title,
  meta,
  backdrop,
  hero,
  onTitleClick,
  titleNode,
  round = false,
}: {
  color: string;
  cover: ReactNode;
  kind: string;
  title: string;
  meta: ReactNode;
  /** Image blurred behind the header. */
  backdrop?: string;
  /** Artwork shown big, like the photo on an artist page: the header becomes a banner with the title on it. */
  hero?: string;
  onTitleClick?: () => void;
  /** Replaces the title, e.g. with a box to rename it. */
  titleNode?: ReactNode;
  /** A round picture (an artist) instead of square artwork. */
  round?: boolean;
}) {
  useHeaderColor(color);
  const size =
    title.length > 28
      ? "text-3xl @3xl:text-4xl @5xl:text-5xl"
      : title.length > (hero ? 9 : 14)
        ? "text-4xl @3xl:text-5xl @5xl:text-6xl"
        : "text-5xl @3xl:text-6xl @5xl:text-[88px]";
  const heading = titleNode ?? (
    <h1
      onClick={onTitleClick}
      className={`my-3 line-clamp-2 leading-[1.3] font-black tracking-[-0.01em] text-balance title-shadow ${size} ${onTitleClick ? "cursor-pointer" : ""}`}
    >
      {title}
    </h1>
  );
  const badge = (
    <span className="inline-block rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase backdrop-blur">
      {kind}
    </span>
  );

  if (hero)
    return (
      <header
        className="lg-wash grain @container relative isolate flex min-h-[400px] items-end overflow-hidden transition-colors duration-700 md:min-h-[min(50vh,480px)] md:rounded-t-[var(--radius-panel)]"
        style={{
          background: `color-mix(in srgb, ${color} 70%, var(--color-canvas))`,
          ["--wash" as string]: color,
        }}
      >
        {/* The artwork's colours everywhere, softly... */}
        <img
          src={hero}
          alt=""
          aria-hidden
          className="lg-art-blur absolute inset-0 -z-20 h-full w-full scale-125 object-cover opacity-60 blur-3xl"
        />
        {/* ...and the artwork itself: the whole header on phones, a big square fading in from the right on wider screens. */}
        <img
          src={hero}
          alt=""
          aria-hidden
          className="lg-fade-b lg-fade-l backdrop-in absolute inset-0 -z-10 h-full w-full object-cover md:left-auto md:aspect-square md:w-auto md:[mask-image:linear-gradient(90deg,transparent,#000_55%)]"
        />
        <div className="lg-fade-b absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/10 to-black/35" />
        <div className="lg-fade-b absolute inset-0 -z-10 hidden bg-gradient-to-r from-black/35 via-transparent to-transparent md:block" />
        <div className="fade-up w-full px-4 pt-28 pb-7 md:max-w-[min(72%,900px)] md:px-7 md:pb-8">
          {badge}
          {heading}
          <div className="title-shadow flex flex-wrap items-center gap-1.5 text-sm text-white/90 md:text-[15px]">
            {meta}
          </div>
        </div>
      </header>
    );

  return (
    <header
      className="lg-wash grain @container relative isolate overflow-hidden transition-colors duration-700 md:rounded-t-[var(--radius-panel)]"
      style={{
        background: `linear-gradient(180deg, color-mix(in srgb, ${color} 85%, var(--color-canvas)), color-mix(in srgb, ${color} 30%, transparent))`,
        ["--wash" as string]: color,
      }}
    >
      {backdrop && (
        <img
          src={backdrop}
          alt=""
          aria-hidden
          className="lg-art-blur absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-40 blur-3xl"
        />
      )}
      <div className="flex flex-col gap-5 px-4 pt-20 pb-6 md:flex-row md:items-end md:gap-8 md:px-7 md:pt-24 md:pb-8">
        <div
          className={`fade-up h-56 w-56 shrink-0 self-center overflow-hidden ${round ? "rounded-full" : "rounded-2xl"} shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] ring-1 ring-white/10 md:h-48 md:w-48 md:self-auto xl:h-[236px] xl:w-[236px]`}
        >
          {cover}
        </div>
        <div
          className="fade-up min-w-0 pb-1"
          style={{ animationDelay: "60ms" }}
        >
          {badge}
          {heading}
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-white/85">
            {meta}
          </div>
        </div>
      </div>
    </header>
  );
}

/** Row under the header holding the big play button and other actions. */
export function ActionBar({
  color,
  children,
}: {
  color: string;
  children: ReactNode;
}) {
  return (
    <div
      className="lg-nowash"
      style={{
        background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 22%, transparent), transparent 220px)`,
      }}
    >
      <div className="flex items-center gap-3 px-4 py-5 sm:gap-4 md:gap-5 md:px-7 md:py-6">
        {children}
      </div>
    </div>
  );
}

export function Dot() {
  return <span className="text-white/40">•</span>;
}
