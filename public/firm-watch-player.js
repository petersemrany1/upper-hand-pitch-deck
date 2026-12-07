// The browser reports the intervals that actually played; seeking does not fill the gap.
(() => {
  const video = document.querySelector("video");
  if (
    !video ||
    /bot\b|crawler|spider|facebookexternalhit|slackbot|linkpreview|previewbot/i.test(
      navigator.userAgent,
    )
  )
    return;
  let started = false;
  let visibleOpen = false;
  let lastAcknowledged = "";
  function report(leaving = false) {
    if (document.visibilityState === "visible" && !document.prerendering)
      visibleOpen = true;
    if (!visibleOpen) return;
    const duration = Math.round(video.duration * 1000);
    const play = started && Number.isFinite(duration) && duration > 0;
    const ranges = [];
    for (let i = 0; play && i < video.played.length; i++) {
      const begin = Math.max(0, Math.round(video.played.start(i) * 1000));
      const end = Math.min(duration, Math.round(video.played.end(i) * 1000));
      if (end > begin) ranges.push([begin, end]);
    }
    const payloads = [];
    for (let i = 0; i < Math.max(1, ranges.length); i += 128)
      payloads.push(
        JSON.stringify({
          play,
          duration: play ? duration : null,
          ranges: ranges.slice(i, i + 128),
        }),
      );
    const version = payloads.join("");
    if (lastAcknowledged === version) return;
    if (
      leaving &&
      navigator.sendBeacon &&
      payloads.every((body) =>
        navigator.sendBeacon(
          location.pathname,
          new Blob([body], { type: "application/json" }),
        ),
      )
    )
      return;
    Promise.all(
      payloads.map((body) =>
        fetch(location.pathname, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
          credentials: "omit",
        }),
      ),
    )
      .then((responses) => {
        if (responses.every((r) => r.ok)) lastAcknowledged = version;
      })
      .catch(() => {});
  }
  video.addEventListener("playing", () => {
    started = true;
    report();
  });
  for (const event of ["pause", "ended", "seeked"])
    video.addEventListener(event, () => report());
  document.addEventListener("visibilitychange", () =>
    report(document.visibilityState === "hidden"),
  );
  document.addEventListener("prerenderingchange", () => report());
  window.addEventListener("pagehide", () => report(true));
  window.setInterval(() => {
    if (!video.paused || !lastAcknowledged) report();
  }, 5000);
  report();
})();
