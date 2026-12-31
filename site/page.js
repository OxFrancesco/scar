// What only a browser can do: play the videos, listen to the hand and own the canvas. The cutting itself is cut/cut.blood, as WebAssembly.
const $ = (q, from = document) => from.querySelector(q), $$ = (q, from = document) => [...from.querySelectorAll(q)];
const root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)");
const load = (v) => { if (!v.src) { v.preload = "auto"; v.src = v.dataset.src; } };
const play = (v) => { load(v); v.play().catch(() => {}); };
// A browser may lose its decoder halfway, as when the graphics card starts again. The video gets a second try, and after that its still picture stays.
for (const v of $$("video")) v.addEventListener("error", () => {
  if (!v.src) return;
  const at = v.currentTime, last = v.dataset.tried; v.dataset.tried = "1";
  if (last) { v.removeAttribute("src"); if (v.dataset.poster) v.poster = v.dataset.poster; v.load(); v.dispatchEvent(new Event("lost")); return; }
  setTimeout(() => { if (!v.src || !v.error) return; const ran = !v.paused; v.load(); v.currentTime = at; if (ran) play(v); }, 900);
});

/* Players: videos load when they are near, play while they are on screen, and stay still for people who asked for less motion. */
for (const box of $$("[data-player]")) {
  const line = $("[data-time]", box), button = $("[data-play]", box), out = $("output", box), lit = $$("[data-from]", box.parentElement);
  let video = $("video", box), seen = false, held = still.matches, frame = 0, told = "";
  const show = () => {
    const t = video.currentTime;
    if (document.activeElement !== line || !video.paused) line.value = t;
    // While it plays, a screen reader hears whole seconds only.
    const say = `${(video.paused ? +line.value : Math.floor(t)).toFixed(1)} of ${(+line.max).toFixed(1)} seconds`;
    if (say !== told) line.setAttribute("aria-valuetext", told = say);
    if (out && !video.requestVideoFrameCallback) number(t);
    for (const l of lit) l.classList.toggle("on", t >= +l.dataset.from && t < +l.dataset.to);
    box.dispatchEvent(new Event("shown"));
  };
  const number = (t) => { out.textContent = `n = ${Math.min(Math.floor(t * out.dataset.frame + 0.01), Math.round(line.max * out.dataset.frame) - 1)}`; };
  // The browser says which picture is on the screen, so the number never runs ahead of it.
  const follow = (_, { mediaTime }) => { number(mediaTime); video.requestVideoFrameCallback(follow); };
  if (out) video.requestVideoFrameCallback?.(follow);
  const tick = () => { show(); frame = requestAnimationFrame(tick); };
  const state = () => {
    const on = !video.paused; box.classList.toggle("playing", on); button.setAttribute("aria-label", on ? "Pause" : "Play");
    cancelAnimationFrame(frame); on ? tick() : show();
  };
  for (const v of $$("video", box)) for (const what of ["play", "pause", "seeked", "loadeddata", "lost"]) v.addEventListener(what, () => { if (v === video) state(); });
  const toggle = () => { held = !video.paused; held ? video.pause() : play(video); };
  button.addEventListener("click", toggle);
  if (!box.hasAttribute("data-same")) $(".film", box).addEventListener("click", toggle);
  const jump = () => { load(video); held = true; video.pause(); video.currentTime = +line.value; show(); };
  line.addEventListener("input", jump);
  // A drag is fine to a hundredth of a second. A key moves half a second.
  line.addEventListener("keydown", (e) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!way || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); line.value = Math.round((+line.value + way * 0.5) * 100) / 100; jump();
  });
  /** Goes on with the other video from second `t`, once it has a picture to show. Fails when that takes too long. */
  box.swap = (to, t) => new Promise((done, fail) => {
    const old = video; let late = false; load(to);
    const stop = () => { late = true; clearTimeout(clock); fail(); }, clock = setTimeout(stop, 12000); to.addEventListener("error", stop, { once: true }); if (to.error) return stop();
    const go = () => { if (late) return; clearTimeout(clock); video = to; to.classList.remove("other"); old.classList.add("other"); old.pause(); if (seen && !still.matches) { held = false; play(to); } state(); done(); };
    const seek = () => { to.addEventListener("seeked", go, { once: true }); to.currentTime = t; };
    to.readyState > 0 ? seek() : to.addEventListener("loadedmetadata", seek, { once: true });
  });
  new IntersectionObserver(([e], all) => { if (e.isIntersecting) { video.poster = video.dataset.poster; if (!still.matches) load(video); all.disconnect(); } }, { rootMargin: "400px" }).observe(box);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !held) play(video); else if (!seen) video.pause(); }, { threshold: 0.3 }).observe($(".film", box));
}

/* The sheets part when they come into view. */
const part = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) { e.target.classList.add("apart"); part.unobserve(e.target); } }, { rootMargin: "0px 0px -25% 0px" });
$$(".sheet").forEach((s) => part.observe(s));

/* The race: every bar grows for as long as its render took. */
for (const box of $$("[data-race]")) {
  const button = $("[data-go]", box), rows = $$("tr[data-scar]", box).map((r) => ({ scar: +r.dataset.scar, remotion: +r.dataset.remotion, bars: [$("b", r), $("i", r)], times: $$(".t", r) }));
  const last = Math.max(...rows.map((r) => r.remotion)); let from = 0;
  const paint = (s) => { for (const r of rows) [r.scar, r.remotion].forEach((all, i) => {
    const t = Math.min(s, all); r.bars[i].style.transform = `scaleX(${t / all})`; r.times[i].textContent = `${t.toFixed(1)} s`;
    r.times[i].classList.toggle("runs", s < all);
  }); };
  button.addEventListener("click", () => {
    const mine = from = performance.now(); button.textContent = "Start over";
    const step = (now) => { if (mine !== from) return; const s = Math.max(0, (now - mine) / 1000); paint(s); if (s < last) requestAnimationFrame(step); else button.textContent = "Race"; };
    requestAnimationFrame(step);
  });
}

/* One word changes, and the new video comes after as long as Scar took to render it. */
for (const box of $$("[data-edit]")) {
  const button = $("[data-change]"), said = $("[data-said]"), word = $("[data-word]", box), player = $("[data-player]", box), videos = $$("video", player), words = ["Out at six", "Out at nine"], again = +box.dataset.again;
  const heard = $("[data-heard]"); let at = 0;
  // The other video is fetched once a hand or a key is on the button.
  for (const what of ["pointerenter", "pointerdown", "focus"]) button.addEventListener(what, () => load(videos[1 - at]));
  button.addEventListener("click", async () => {
    if (button.ariaDisabled === "true") return;
    const was = said.textContent; heard.textContent = "";
    at = 1 - at; button.ariaDisabled = "true"; word.textContent = words[at]; word.classList.add("new");
    // On a phone the word lies beyond the edge of the code.
    const code = word.closest("pre"); code.scrollTo({ left: code.scrollLeft + word.getBoundingClientRect().right - code.getBoundingClientRect().right + 48, behavior: still.matches ? "instant" : "smooth" });
    const from = performance.now(); let busy = true;
    load(videos[at]);
    const count = () => { if (!busy) return; said.textContent = `Rendering, ${Math.min(again, (performance.now() - from) / 1000).toFixed(1)} s`; requestAnimationFrame(count); };
    count();
    await new Promise((done) => setTimeout(done, again * 1000));
    try {
      await player.swap(videos[at], 0.7);
      heard.textContent = said.textContent = `Rendered again in ${again.toFixed(1)} s. Two of the three clips came from the cache.`;
    } catch {
      // The video didn't come, so everything is as it was, and the next press fetches it again.
      videos[at].removeAttribute("src"); at = 1 - at; word.textContent = words[at]; said.textContent = was;
    }
    busy = false; word.classList.remove("new"); button.ariaDisabled = "false"; button.textContent = at ? "Change it back" : "Change the title";
  });
}

for (const b of $$("[data-copy]")) {
  let back = 0;
  b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; } catch { b.textContent = "Failed"; }
    clearTimeout(back); back = setTimeout(() => { b.textContent = "Copy"; }, 1600);
  });
}

/* The canvases. Blood says what to draw, and these lines do it. `films` has what each number stands for: a video, and its upper or lower half. */
let c = null, films = [];
const draw = {
  cv_clear: () => c.clearRect(0, 0, 9999, 9999), cv_save: () => c.save(), cv_restore: () => c.restore(), cv_shift: (x, y) => c.translate(x, y), cv_fade: (a) => { c.globalAlpha = a; },
  cv_begin: () => { c.beginPath(); fresh = true; }, cv_to: (x, y) => { fresh ? c.moveTo(x, y) : c.lineTo(x, y); fresh = false; }, cv_bend: (cx, cy, x, y) => c.quadraticCurveTo(cx, cy, x, y), cv_clip: () => c.clip(),
  cv_line: (a, w) => { c.strokeStyle = `rgb(255 255 255 / ${a})`; c.lineWidth = w; c.stroke(); },
  cv_shade: (ax, ay, bx, by, ex, ey) => {
    const g = c.createLinearGradient(ax, ay, ax + ex, ay + ey); g.addColorStop(0, "rgb(0 0 0 / .38)"); g.addColorStop(0.35, "rgb(0 0 0 / .14)"); g.addColorStop(1, "rgb(0 0 0 / 0)");
    c.fillStyle = g; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(bx + ex, by + ey); c.lineTo(ax + ex, ay + ey); c.fill();
  },
  cv_film: (i, x, y, w, h) => {
    const f = films[i], v = f?.video; if (!v) return;
    const from = v.readyState > 1 ? v : f.still?.complete && f.still.naturalWidth ? f.still : null; if (!from) return;
    const fw = from.videoWidth || from.naturalWidth, fh = from.videoHeight || from.naturalHeight;
    c.drawImage(from, 0, f.half === 2 ? fh / 2 : 0, fw, f.half ? fh / 2 : fh, x, y, w, h);
  },
};
let fresh = true;

const start = async () => {
  const address = $("script[data-wasm]").dataset.wasm, { instance } = await WebAssembly.instantiateStreaming(fetch(address), { env: draw }), e = instance.exports;
  e.__wasm_call_ctors?.();
  /** One canvas with its own state in Blood's memory. */
  const stage = (canvas, list) => {
    const s = e.blood_alloc(e.cut_bytes(), 16) >>> 0, pen = canvas.getContext("2d", { alpha: true }); if (!s || !pen) throw new Error("no canvas");
    e.cut_new(s, still.matches ? 1 : 0);
    let d = 1;
    // The scale is set for every picture, because a canvas forgets it when the graphics card starts again.
    const mine = { s, use() { c = pen; films = list; pen.setTransform(d, 0, 0, d, 0, 0); }, fit() {
      d = Math.min(devicePixelRatio || 1, 2); const w = canvas.clientWidth, h = canvas.clientHeight; if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
      e.cut_size(s, w, h);
    } };
    mine.fit(); return mine;
  };
  hero(e, stage); same(e, stage); root.classList.add("cuts");
};

/* The videos behind the headline. Each cut shows the next one. */
function hero(e, stage) {
  const box = $(".hero"), canvas = $("canvas", box), videos = $$(".films video", box), made = $$(".made p", box), pause = $("[data-pause]", box);
  const list = videos.map((video) => { const still = new Image(); return { video, still }; }), me = stage(canvas, list), size = (i) => e.cut_film(me.s, i, videos[i].videoWidth || videos[i].width, videos[i].videoHeight || videos[i].height, +videos[i].dataset.focus);
  videos.forEach((v, i) => { size(i); v.addEventListener("loadedmetadata", () => { size(i); if (+v.dataset.start) v.currentTime = +v.dataset.start; }); v.addEventListener("lost", () => { if (i === now && !held) { held = broken = true; label(); } }); });
  // Whoever cuts, or saves data, gets no cuts by themselves.
  const saves = !!navigator.connection?.saveData;
  let now = 0, named = 0, frame = 0, seen = true, held = still.matches, broken = false, touched = saves, cutAt = performance.now();
  // A decoded video takes a lot of memory, so only the next one is loaded and one that's gone is let go. Until a video is there, its first picture stands in.
  const picture = (i) => { const f = list[i % 5]; if (!f.still.src) f.still.src = f.video.dataset.poster || f.video.poster; }, near = (i) => { picture(i); if (!still.matches) load(videos[i % 5]); };
  // Before anyone asks for it, the next video is fetched, but not for people who save data.
  const ahead = (i) => saves ? picture(i) : near(i);
  const leave = (v) => { v.pause(); v.classList.remove("on"); v.removeAttribute("src"); v.load(); delete v.dataset.tried; };
  const step = (t) => {
    cancelAnimationFrame(frame); frame = 0; me.use(); const said = e.cut_frame(me.s, t), top = said >> 1;
    if (top !== now) {
      const old = videos[now]; now = top;
      videos[now].poster ||= videos[now].dataset.poster; videos[now].classList.add("on"); leave(old); ahead(now + 1); picture(now + 2);
      // It may have been paused while the picture parted.
      if (videos[now].paused) run();
    }
    if (said & 1) wake();
  };
  const wake = () => { if (!frame) frame = requestAnimationFrame(step); };
  /** The videos that a cut shows start to run. */
  const roll = () => { cutAt = performance.now(); for (let i = 1; i <= cuts(); i++) near(now + i); picture(now + cuts() + 1); if (!held) videos.forEach((v, i) => { const k = (i - now + 5) % 5; if (k > 0 && k <= cuts()) play(v); }); wake(); };
  /** Cuts on their way, which is how far the names are ahead of the videos. */
  const cuts = () => (named - now + 5) % 5;
  const cut = (done) => { if (!done) return;
    // A video that broke stopped only itself.
    if (broken) { held = broken = false; label(); }
    const next = named = (named + 1) % 5; roll();
    // The name changes while the picture parts. A key that was on the old link goes on to the new one.
    setTimeout(() => {
      const on = made.some((m) => m.contains(document.activeElement)); made.forEach((m, i) => m.classList.toggle("on", i === next));
      if (on) $("a", made[next]).focus({ preventScroll: true });
    }, still.matches ? 100 : 480);
  };

  // One finger cuts, and a second one can't take over.
  let hand = null, finger = 0;
  const at = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; }, other = (ev) => !hand || ev.pointerId !== finger;
  canvas.addEventListener("pointerdown", (ev) => { if (ev.button || hand) return; hand = at(ev); finger = ev.pointerId; near(now + 1); canvas.setPointerCapture(finger); });
  canvas.addEventListener("pointermove", (ev) => { if (other(ev)) return; e.cut_drag(me.s, ...hand, ...at(ev)); wake(); });
  canvas.addEventListener("pointerup", (ev) => {
    if (other(ev)) return;
    hand = null; const done = e.cut_drop(me.s, performance.now());
    if (done) { touched = true; if (ev.pointerType !== "mouse") navigator.vibrate?.(8); }
    cut(done); wake();
  });
  // The page scrolls or zooms instead, so the hairline heals and nothing is cut.
  for (const what of ["pointercancel", "lostpointercapture"]) canvas.addEventListener(what, (ev) => { if (other(ev)) return; hand = null; e.cut_heal(me.s, performance.now()); wake(); });
  // From a seeded walk, so it never cuts twice in the same place.
  let walk = 0.31; const alone = () => { walk = (walk + 0.618) % 1; cut(e.cut_auto(me.s, 0.34 + walk * 0.4, walk * 0.5 - 0.25, performance.now())); };
  $("[data-cut]", box).addEventListener("click", () => { touched = true; alone(); });
  // An iPhone loads no more than the start of a video that isn't playing, so its still picture is enough there.
  const ready = (i) => videos[i % 5].readyState > 0 && list[i % 5].still.complete && list[i % 5].still.naturalWidth > 0;
  // Not while a key is on something here, because the link under it would change.
  setInterval(() => { if (!touched && !held && !hand && seen && !document.hidden && performance.now() - cutAt > 5200 && ready(now + 1) && !box.querySelector(":focus-visible")) alone(); }, 250);

  const label = () => { pause.textContent = held ? "Play" : "Pause"; };
  const run = () => {
    label(); if (held || !seen) return videos.forEach((v) => v.pause());
    // A phone that saves power may refuse, and then the button says so.
    load(videos[now]); videos[now].play().catch((why) => { if (why.name === "NotAllowedError") { held = true; label(); } });
  };
  pause.addEventListener("click", () => { held = !held; broken = false; cutAt = performance.now(); run(); });
  new IntersectionObserver(([x]) => { seen = x.isIntersecting; cutAt = performance.now(); run(); }).observe(box);
  // A new size empties the canvas, so it's drawn again at once.
  new ResizeObserver(() => { me.fit(); step(performance.now()); }).observe(canvas);
  videos[0].addEventListener("playing", () => ahead(1), { once: true });
  if (still.matches) picture(1);
  run();
}

/* One frame by Scar and by Remotion, with a cut between them that can be dragged. */
function same(e, stage) {
  const box = $("[data-same]"), canvas = $("canvas", box), video = $("video", box), where = $("[data-where]", box), image = new Image();
  const list = []; list[5] = { video, still: image, half: 1 }; list[6] = { video, still: image, half: 2 };
  const me = stage(canvas, list); e.cut_film(me.s, 5, 1600, 1000, 0.5); e.cut_film(me.s, 6, 1600, 1000, 0.5);
  let x = where.value / 100, to = x, frame = 0;
  // A tap moves the cut there quickly, and a drag keeps it under the hand.
  const paint = () => { cancelAnimationFrame(frame); frame = 0; x = still.matches || Math.abs(to - x) < 0.001 ? to : x + (to - x) * 0.35; me.use(); e.cut_same(me.s, x); names(); if (x !== to) wake(); };
  // A name goes away when the cut has passed it, because it would stand on the other one's picture.
  const [left, right] = [$(".left", box), $(".right", box)], names = () => { const w = canvas.clientWidth, at = x * w - Math.min(canvas.clientHeight * 0.09, w * 0.06); left.classList.toggle("gone", at < left.offsetLeft + left.offsetWidth); right.classList.toggle("gone", at + 12 > right.offsetLeft); };
  const wake = () => { if (!frame) frame = requestAnimationFrame(paint); };
  // A finger that goes up or down scrolls the page. Only a tap or a move to the side is for the cut.
  let down = false, going = false, finger = 0, from = 0;
  const move = (ev) => { const r = canvas.getBoundingClientRect(); to = Math.max(0.04, Math.min(0.96, (ev.clientX - r.left) / r.width)); where.value = Math.round(to * 100); wake(); };
  canvas.addEventListener("pointerdown", (ev) => { if (ev.button || down) return; down = true; finger = ev.pointerId; from = ev.clientX; going = ev.pointerType === "mouse"; canvas.setPointerCapture(finger); if (going) move(ev); });
  canvas.addEventListener("pointermove", (ev) => {
    if (!down || ev.pointerId !== finger) return;
    if (!going && Math.abs(ev.clientX - from) < 8) return;
    // The first move takes the cut to the hand, and from there it stays under it.
    const caught = going && Math.abs(to - x) < 0.04; going = true; move(ev); if (caught) x = to;
  });
  canvas.addEventListener("pointerup", (ev) => { if (!down || ev.pointerId !== finger) return; if (!going) move(ev); down = false; });
  for (const what of ["pointercancel", "lostpointercapture"]) canvas.addEventListener(what, (ev) => { if (ev.pointerId === finger) down = false; });
  where.addEventListener("input", () => { to = where.value / 100; wake(); });
  box.addEventListener("shown", wake); canvas.addEventListener("contextrestored", wake); new ResizeObserver(() => { me.fit(); paint(); }).observe(canvas);
  new IntersectionObserver(([v], all) => { if (v.isIntersecting) { image.onload = wake; image.src = video.dataset.poster; all.disconnect(); } }, { rootMargin: "400px" }).observe(box);
}

// Without WebAssembly or a canvas the first video still plays, and nothing can be cut.
start().catch((why) => {
  console.warn(why); root.classList.add("flat");
  const v = $(".films video"), button = $("[data-pause]"), label = () => { button.textContent = v.paused ? "Play" : "Pause"; };
  v.addEventListener("play", label); v.addEventListener("pause", label); v.addEventListener("lost", label); button.addEventListener("click", () => { v.paused ? play(v) : v.pause(); }); label();
  if (!still.matches) play(v);
});
