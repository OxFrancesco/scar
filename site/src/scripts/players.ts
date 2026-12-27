// Videos load when they are near, play while they are on screen, and stay still for people who asked for less motion.
const still = matchMedia("(prefers-reduced-motion: reduce)");

for (const box of document.querySelectorAll<HTMLElement>("[data-player]")) {
  const video = box.querySelector("video")!, line = box.querySelector("input")!, button = box.querySelector("button")!;
  const lit = document.querySelectorAll<HTMLElement>(`[data-for="${box.id || box.parentElement?.id}"] [data-from]`);
  let seen = false, held = still.matches, frame = 0, told = "";

  const show = () => {
    const t = video.currentTime;
    if (document.activeElement !== line || !video.paused) line.value = String(t);
    // While it plays, a screen reader hears whole seconds only.
    const at = video.paused ? +line.value : Math.floor(t), say = `${at.toFixed(1)} of ${(+line.max).toFixed(1)} seconds`;
    if (say !== told) line.setAttribute("aria-valuetext", told = say);
    for (const l of lit) l.classList.toggle("on", t >= +l.dataset.from! && t < +l.dataset.to!);
  };
  const tick = () => { show(); frame = requestAnimationFrame(tick); };
  const play = () => { if (!video.src) load(); void video.play().catch(() => {}); };
  const load = () => { if (!video.src) video.src = video.dataset.src!; };

  video.addEventListener("play", () => { box.classList.add("playing"); button.setAttribute("aria-label", "Pause"); cancelAnimationFrame(frame); tick(); });
  video.addEventListener("pause", () => { box.classList.remove("playing"); button.setAttribute("aria-label", "Play"); cancelAnimationFrame(frame); show(); });
  video.addEventListener("seeked", show);
  const toggle = () => { held = !video.paused; if (held) video.pause(); else play(); };
  button.addEventListener("click", toggle);
  video.addEventListener("click", toggle);
  const jump = () => { load(); held = true; video.pause(); video.currentTime = +line.value; show(); };
  line.addEventListener("input", jump);
  // A drag is fine to a hundredth of a second. A key moves half a second.
  line.addEventListener("keydown", (e) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!way || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); line.value = String(Math.round((+line.value + way * 0.5) * 100) / 100); jump();
  });

  new IntersectionObserver(([e], all) => { if (e!.isIntersecting) { video.poster = video.dataset.poster!; if (!still.matches) load(); all.disconnect(); } }, { rootMargin: "400px" }).observe(video);
  new IntersectionObserver(([e]) => { seen = e!.isIntersecting; if (seen && !held) play(); else if (!seen) video.pause(); }, { threshold: 0.35 }).observe(video);
}
