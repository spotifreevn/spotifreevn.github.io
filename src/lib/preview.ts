import { create } from "zustand";
import { usePlayer, useProgress } from "../store/player";

/**
 * 30-second samples from a provider (Apple), for songs Spotifree can't play in full.
 * Kept apart from the player: a sample is never queued, never counted as a listen and never
 * plays on by itself, it only lets someone hear a song before opening it on Apple Music.
 */
interface PreviewState {
  /** Track being sampled. */
  id: string | null;
  playing: boolean;
  /** 0–1 */
  progress: number;
  failed: string | null;
}

export const usePreview = create<PreviewState>()(() => ({
  id: null,
  playing: false,
  progress: 0,
  failed: null,
}));

let audio: HTMLAudioElement | null = null;

function element() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "none";
  audio.addEventListener("timeupdate", () => {
    const a = audio!;
    usePreview.setState({
      progress: a.duration ? a.currentTime / a.duration : 0,
    });
  });
  audio.addEventListener("playing", () =>
    usePreview.setState({ playing: true }),
  );
  audio.addEventListener("pause", () =>
    usePreview.setState({ playing: false }),
  );
  audio.addEventListener("ended", () =>
    usePreview.setState({ id: null, playing: false, progress: 0 }),
  );
  audio.addEventListener("error", () =>
    usePreview.setState((s) => ({
      failed: s.id,
      id: null,
      playing: false,
      progress: 0,
    })),
  );
  return audio;
}

/** Play (or pause, if it is the one playing) a track's sample. Pauses the main player first. */
export function togglePreview(id: string, url: string) {
  const a = element();
  const s = usePreview.getState();
  if (s.id === id) {
    if (a.paused) void a.play().catch(() => {});
    else a.pause();
    return;
  }
  if (useProgress.getState().isPlaying) usePlayer.getState().toggle();
  a.src = url;
  usePreview.setState({ id, playing: false, progress: 0, failed: null });
  void a.play().catch(() => usePreview.setState({ failed: id, id: null }));
}

export function stopPreview() {
  if (!audio) return;
  audio.pause();
  usePreview.setState({ id: null, playing: false, progress: 0 });
}

// The main player starting again ends the sample.
useProgress.subscribe((p, prev) => {
  if (p.isPlaying && !prev.isPlaying) stopPreview();
});
