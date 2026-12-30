import { useEffect, useRef } from "react";

interface LiveWallpaperProps {
  motionEnabled: boolean;
}

export function LiveWallpaper({ motionEnabled }: LiveWallpaperProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !motionEnabled) return;

    const tryPlay = () => {
      if (document.hidden) {
        video.pause();
        return;
      }
      void video.play().catch(() => {
        // Autoplay may be blocked by browser policy; poster remains visible.
      });
    };

    tryPlay();
    document.addEventListener("visibilitychange", tryPlay);
    return () => {
      document.removeEventListener("visibilitychange", tryPlay);
    };
  }, [motionEnabled]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none bg-gradient-to-b from-sky-300 via-sky-200 to-emerald-100"
    >
      <img
        src="/wallpaper/meadow-poster.jpg"
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
      />
      {motionEnabled && (
        <video
          ref={videoRef}
          src="/wallpaper/meadow-bg.mp4"
          poster="/wallpaper/meadow-poster.jpg"
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-sky-950/12 via-white/5 to-sky-950/20" />
    </div>
  );
}
