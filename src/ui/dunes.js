// (3.25) The moving dunes: wind over the sand, behind a page. The still picture (scene/dunes-*.jpg) stays
// underneath as the CSS background; this draws the same picture on a canvas on top, with the sand moving:
// the ripples creep along, loose sand blows over the ground and off the ridges, and the light drifts.
// The scene/ files were baked from the same 3D dunes as the still picture: flat-*.jpg (without ripples),
// ripples.jpg (their cosine on top, sine below), depth.png (how far away each spot is; last row = the skyline).
// The wind picks up while the page is busy (see blowing in attach). VHDunes.gust() lets the wind pick up for
// a moment (press Convert), and puff(button) blows a little dust off a button when the mouse gets there.
// Easy on the PC: 60 pictures a second at most (30 on a PC that can't keep up), a capped size, sky and sand
// each only work out their own part, and it stands still when the page isn't
// showing, when another window is in front (a game), with "reduce motion" and in the flat look (html.no-gpu).
// Switching between a dark and the light theme is a sunrise or a sunset (daybreak, at the bottom).
const VHDunes = (() => {
  const VERT = `#version 300 es
in vec2 p; out vec2 at; void main() { at = p * .5 + .5; at.y = 1. - at.y; gl_Position = vec4(p, 0, 1); }`;
  const FRAG = `#version 300 es
precision highp float;
in vec2 at; out vec4 color;
uniform sampler2D nightPic, dayPic, ripples, depth, skyline;
uniform vec4 crop;   // the part of the picture that shows: x, y, width, height
uniform float t, day, rise, gale;   // day: 0 the dark theme, 1 the light one, in between the sun is coming up
uniform vec2 size;     // of the scene, in page pixels
uniform vec4 pour;     // the button with sand on it: left, right, bottom, how much
const float SUN = 0.915, HORIZON = 0.374;  // where the sun comes up: behind the right ridge, where the light falls from
const float TOP = .358915;  // ripples.jpg starts here
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .55 + noise(p * 2.03 + 17.) * .29 + noise(p * 4.1 + 41.) * .16; }
void main() {
  vec2 uv = crop.xy + at * crop.zw;
  float above = texture(skyline, vec2(uv.x, .5)).r - uv.y;      // over the ridge: > 0 is sky
  float sand = smoothstep(.0008, -.0008, above);
  float z = exp(texture(depth, uv).r * 8.);                     // metres away
  vec2 w = vec2((uv.x - .5) / 1.02 * z, z);                     // the spot on the ground
  vec2 wind = vec2(dot(w, vec2(.88, .475)), dot(w, vec2(-.475, .88)));
  float shade = 1., streak = 0., plume = 0.;

  // the ripples creep with the wind
  vec2 rp = vec2(uv.x, clamp((uv.y - TOP) / (1. - TOP), .001, .999) * .5);
  vec2 r = (vec2(texture(ripples, rp).r, texture(ripples, rp + vec2(0, .5)).r) - .50196) * .1215;
  float a = length(r) + 1e-5, ca = cos(t * .6), sa = sin(t * .6);
  float wave = r.x * ca + r.y * sa;
  float ripple = (wave + .35 * (2. * wave * wave / a - a)) * sand;

  if (sand > 0.) {
    float gust = smoothstep(.3, .75, noise(vec2(wind.x / 70. - t * .13, wind.y / 45. + t * .02)));
    // clouds drifting over: soft light and shade
    shade = mix(1., .74 + .52 * fbm(vec2(w.x / 150. - t * .035, w.y / 210. - t * .012)), sand);
    // loose sand blowing low over the ground, in long thin streaks
    float bend = noise(wind / 9. - vec2(t * .5, 0)) * 1.6;
    float near = fbm(vec2(wind.x / 5.5 - t * 1.15, wind.y / .55 + bend));
    float far = fbm(vec2(wind.x / 26. - t * .42, wind.y / 3.2 + bend));
    streak = mix(smoothstep(.5, .86, near), smoothstep(.48, .84, far), smoothstep(14., 45., z));
    streak *= sand * (.2 + .8 * gust) * exp(-z / 420.) * smoothstep(3., 9., z) * (1. + .9 * gale);
  }

  // and off the top of the ridges, into the air
  if (sand < 1. && above < .12) {
    float up = max(above, 0.);
    float puff = fbm(vec2(uv.x * 9. - t * .3 - up * 22., uv.y * 30. - up * 14. + t * .05));
    float blow = smoothstep(.3, .7, noise(vec2(uv.x * 3.2 - t * .11, t * .07)));
    plume = (1. - sand) * exp(-up / .016) * smoothstep(.3, .75, puff) * mix(blow, 1., gale * .6) * (1. + .5 * gale);
  }

  // a breath of dust off the bottom of a button, gone in a second
  float spill = 0.;
  if (pour.w > .01) {
    vec2 q = at * size;
    float d = q.y - pour.z;
    for (float i = 0.; i < 3.; i++) {
      vec2 cell = vec2(8. + i * 2., 7. + i);
      vec2 g = vec2(q.x - d * 2.2 - t * (16. + i * 9.), d - t * (7. + i * 4.)) / cell + i * 37.;
      vec2 id = floor(g), off = vec2(hash(id), hash(id + 71.)) * .6 + .2, away = (fract(g) - off) * cell;
      spill += step(hash(id + 13.), .3) * smoothstep(1.1, .2, length(away)) * (.3 + .7 * hash(id + 29.));
    }
    float x = q.x - d * 1.2;
    spill *= pour.w * step(-6., d) * exp(-max(d, 0.) / 20.) * smoothstep(pour.x, pour.x + 40., x) * smoothstep(pour.y + 10., pour.y - 30., x);
  }

  // the light comes up from the horizon and runs down the sand
  float late = above > 0. ? above * 1.1 : above * -1.5;
  float m = smoothstep(0., 1., day * 1.6 - min(late, 1.) * .6), dawn = 4. * day * (1. - day);
  vec3 night = vec3(0), c = vec3(0);
  if (m < 1.) {
    night = texture(nightPic, uv).rgb;
    float lit = dot(night, vec3(.333));
    night = (night + ripple) * shade;
    night += vec3(1., .985, .96) * (streak * (.035 + .26 * lit) + plume * .15 + spill * .4);
  }
  if (m > 0.) {
    c = texture(dayPic, uv).rgb;
    c = (c + ripple * .5) * mix(1., shade, .3);
    c = mix(c, vec3(.99, .92, .8), streak * .36);
    c = mix(c, vec3(.5, .37, .25), spill * .5);
    c = mix(c, vec3(.95, .87, .74), plume * .5);
  }
  c = mix(night, c, m);
  if (dawn > 0.) {
    vec2 from = (uv - vec2(SUN, mix(HORIZON + .035, HORIZON - .105, rise))) * vec2(1.385, 1.);
    float off = length(from), sky = 1. - sand;
    c += vec3(1., .74, .5) * dawn * sky * (.13 * exp(-max(above, 0.) / .09) + .3 * exp(-off / .1));
    c = mix(c, mix(vec3(1., .66, .38), vec3(1., .95, .86), min(smoothstep(.02, .3, day), smoothstep(.2, .8, rise))), sky * smoothstep(.0235, .0195, off) * smoothstep(1., .72, day) * .92);
    c *= mix(vec3(1), vec3(1.07, .985, .89), dawn * sand * .7);
  }
  color = vec4(c + (hash(gl_FragCoord.xy + fract(t) * 91.) - .5) / 255., 1);
}`;
  const PIC = 2400 / 1733, MAX_PIXELS = 2.2e6, FAST = 1000 / 60, SLOW = 1000 / 30, GUST = 1500, SUNRISE = 3.4;
  let pace = FAST, late = 0, seen = 0; // (shared: how this PC keeps up, see keepingUp)
  let gustAt = -1e9;   // shared, so a gust keeps going when the page changes
  // On a PC that can't draw it 60 times a second, 30 steady ones look calmer than 60 that stumble.
  function keepingUp(gap) {
    if (pace === SLOW || gap > 250) return; // (a long gap: the page was busy with something else)
    seen++;
    if (gap > 24) late++;
    if (seen === 120) { if (late > 40) pace = SLOW; seen = late = 0; }
  }
  const all = [];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), root = document.documentElement;
  const calm = () => reduce.matches || root.classList.contains("no-gpu") || root.classList.contains("dunes-still"); // (3.25 Settings > Moving sand)
  const picture = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "scene/" + src; });

  // scene: the element with the still picture as its background (background-position 50% 34%, cover).
  // blowing: says if the page is busy (converting), then the wind blows harder.
  function attach(scene, { blowing = () => false } = {}) {
    let gl, canvas, u, day = 0, sun = 0, turning = null, has = {}, raf = 0, last = 0, clock = 0, speed = 0, wind = 0, looked = 0, busy = false, state = "off", tick = 0, from = null, sandy = 0, spot = [0, 0, 0];
    const lightTheme = () => root.dataset.theme === "light";
    // Settings has a scene of its own over the page: the page's one waits, and leaves the sunrise to it.
    const over = document.getElementById("settingsModal"), covered = () => over && !over.hidden && !scene.closest(".vh-dunes");
    // (4.0) The scene's size is kept from a ResizeObserver: reading it every frame made the window lay out the page
    // there and then, every frame (7-10 ms each on a real PC while a page was opening).
    let sceneW = scene.clientWidth, sceneH = scene.clientHeight, spotFor = null;
    // (4.3.1) While the window is being sized the picture keeps the size it has and just stretches with it: making
    // a new picture of the new size every step was work for the graphics card on every frame. It takes the new
    // size once you let go (or at once when the page opens or closes, or is far off).
    let sizeLater = 0;
    new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      clearTimeout(sizeLater);
      const near = sceneW && sceneH && w && h && Math.abs(w / sceneW - 1) < .5 && Math.abs(h / sceneH - 1) < .5;
      if (near && typeof vhResizing === "function" && vhResizing()) { sizeLater = setTimeout(() => { sceneW = w; sceneH = h; wake(); }, 220); return; }
      sceneW = w; sceneH = h;
    }).observe(scene);
    const wanted = () => !calm() && !document.hidden && document.hasFocus() && sceneW > 0 && !covered();

    async function start() {
      state = "loading";
      canvas = document.createElement("canvas");
      gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
      if (!gl) { state = "never"; return; }
      try {
        const [ripples, depth] = await Promise.all([picture("ripples.jpg"), picture("depth.png")]);
        const prog = gl.createProgram();
        for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
          const s = gl.createShader(type);
          gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(prog, s);
        }
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "no program");
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const p = gl.getAttribLocation(prog, "p");
        gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
        u = {};
        for (const n of ["crop", "t", "day", "rise", "gale", "size", "pour"]) u[n] = gl.getUniformLocation(prog, n);
        ["nightPic", "ripples", "depth", "skyline", "dayPic"].forEach((n, i) => {
          gl.uniform1i(gl.getUniformLocation(prog, n), i);
          gl.activeTexture(gl.TEXTURE0 + i);
          gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
          for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
          for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
        });
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, ripples);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        // depth.png keeps 16 bits per number, in red and green
        const c = document.createElement("canvas"), W = c.width = depth.width, H = c.height = depth.height;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(depth, 0, 0);
        const d = x.getImageData(0, 0, W, H).data, f = new Float32Array(W * H);
        for (let i = 0; i < f.length; i++) f[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 65535;
        gl.activeTexture(gl.TEXTURE2);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, W, H - 1, 0, gl.RED, gl.FLOAT, f.subarray(0, W * (H - 1)));
        gl.activeTexture(gl.TEXTURE3);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, W, 1, 0, gl.RED, gl.FLOAT, f.subarray(W * (H - 1)));
        canvas.addEventListener("webglcontextlost", () => { state = "never"; canvas.remove(); }); // the still picture is under it
        await setTheme();
        if (state !== "loading") return;
        state = "on";
        if (performance.now() - gustAt < GUST) gustAt = performance.now(); // it was waiting for this page
        draw();
        scene.append(canvas);
        if (canvas.animate) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: "ease-out" });
        wake();
      } catch (e) {
        console.warn("The dunes stay still:", e);
        state = "never";
        canvas.remove();
      }
    }
    // the picture of the night (texture 0) or the day (texture 4), once it's needed
    async function load(now) {
      if (has[now]) return;
      const pic = await picture(`flat-${now}.jpg`);
      has[now] = true;
      gl.activeTexture(now === "light" ? gl.TEXTURE4 : gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, pic);
    }
    async function setTheme() {
      await load(lightTheme() ? "light" : "dark");
      if (!has[lightTheme() ? "light" : "dark"]) return setTheme();
      if (!turning) sun = day = lightTheme() ? 1 : 0;
    }
    // Sunrise (or sunset): the rest of the app changes color (apply) partway.
    function turn(light, apply) {
      if (turning && !turning.apply && turning.light === light) return false; // it has changed already
      if (turning) { turning.light = light; turning.apply = apply; return true; }
      if (state !== "on" || !raf || !wanted() || light === lightTheme()) return false;
      const mine = turning = { light, apply, ready: false };
      load(light ? "light" : "dark").then(() => { mine.ready = true; }, () => turned());
      return true;
    }
    function turned() {
      const { light, apply } = turning;
      turning = null;
      sun = day = light ? 1 : 0;
      if (apply) apply();
    }
    function turnStep(dt, go) {
      if (!go) return turned();             // another window came in front: just be done
      if (!turning.ready) return;
      const { light, apply } = turning;
      day = Math.max(0, Math.min(1, day + (light ? dt : -dt) / SUNRISE));
      // Morning: the sun is up, and stands still, before the page fades over. Evening: it sinks all the way
      // while the sky darkens. (A step at a time, so changing your mind halfway doesn't make it jump.)
      const to = light ? Math.min(1, day / .36) : Math.max(0, 1 - (1 - day) / .9);
      sun += Math.max(-dt * 1.4, Math.min(dt * 1.4, to - sun));
      if (apply && (light ? day > .34 : day < .62)) { turning.apply = null; fade(apply); }
      if (day === (light ? 1 : 0)) turned();
    }
    function draw() {
      const w = sceneW, h = sceneH;
      if (!w || !h) return;
      const k = Math.min(devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (w * h))), cw = Math.round(w * k), ch = Math.round(h * k);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; gl.viewport(0, 0, cw, ch); }
      // the same cut as "cover" at 50% 34%
      const box = w / h, cropW = Math.min(1, box / PIC), cropH = Math.min(1, PIC / box);
      gl.uniform4f(u.crop, (1 - cropW) * .5, (1 - cropH) * .34, cropW, cropH);
      gl.uniform1f(u.t, clock);
      gl.uniform1f(u.day, day * day * (3 - 2 * day));
      gl.uniform1f(u.rise, sun * sun * (3 - 2 * sun));
      gl.uniform1f(u.gale, wind);
      gl.uniform2f(u.size, w, h);
      if (from && from.isConnected && sandy > 0 && spotFor !== from) { // (where the button is: looked at once per puff)
        spotFor = from;
        const b = from.getBoundingClientRect(), s = scene.getBoundingClientRect();
        spot = [b.left - s.left, b.right - s.left, b.bottom - s.top];
      }
      gl.uniform4f(u.pour, ...spot, sandy * sandy * (3 - 2 * sandy) * Math.min(1, (1 - sandy) * 6));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function frame(now) {
      raf = 0;
      if (state !== "on") return;
      if (tick) keepingUp(now - tick);
      tick = now;
      if (last && now - last < pace - 4) { raf = requestAnimationFrame(frame); return; }
      const dt = last ? Math.min(.1, (now - last) / 1000) : 0;
      last = now;
      // the wind picks up and dies down instead of stopping dead
      const go = wanted();
      if (now - looked > 400) { looked = now; busy = blowing() || now - gustAt < GUST; }
      step(dt, go);
      if (go || (speed > .02 && !document.hidden && !calm() && sceneW)) raf = requestAnimationFrame(frame);
      else speed = 0;
    }
    function step(dt, go = true) {
      speed += ((go ? 1 : 0) - speed) * Math.min(1, dt * 3);
      wind += ((busy ? 1 : 0) - wind) * Math.min(1, dt * (busy ? 1.6 : .9)); // up quickly, down slowly
      if (turning) turnStep(dt, go);
      sandy = Math.max(0, sandy - dt / 1.1);
      clock += dt * speed * (1 + wind * 1.4);
      draw();
    }
    function wake() {
      if (state === "never" || state === "loading") return;
      if (state === "off") { if (wanted()) start(); return; }
      canvas.hidden = calm();
      if (!raf) { last = tick = 0; raf = requestAnimationFrame(frame); }
    }
    for (const e of ["focus", "blur"]) addEventListener(e, wake);
    document.addEventListener("visibilitychange", wake);
    reduce.addEventListener("change", wake);
    if (over) new MutationObserver(wake).observe(over, { attributes: true, attributeFilter: ["hidden"] });
    new ResizeObserver(wake).observe(scene); // also when its page opens or closes
    new MutationObserver(() => { if (state === "on") setTheme().then(wake).catch(() => {}); else wake(); })
      .observe(root, { attributes: true, attributeFilter: ["data-theme", "class"] });
    wake();
    all.push({ wake, turn });
    return { puff(el) { if (el && el !== from) { sandy = 1; spotFor = null; } from = el; }, get state() { return state; }, get clock() { return clock; }, get running() { return !!raf; }, get wind() { return wind; }, step(dt) { busy = blowing() || performance.now() - gustAt < GUST; step(dt); } };
  }
  function gust() { gustAt = performance.now(); all.forEach((d) => d.wake()); }
  // the page itself fades over (WebView2 can; elsewhere it just changes)
  // With Settings open its window eases over by itself instead. A picture of the whole page fading away
  // would show the sun twice: where it was, and where it has moved to.
  function fade(apply) {
    if (typeof themeEase === "function" && themeEase(apply)) return;
    if (!document.startViewTransition) return apply();
    const v = document.startViewTransition(apply);
    v.ready.then(() => {
      for (const [side, to] of [["old", [1, 0]], ["new", [0, 1]]])
        root.animate({ opacity: to }, { duration: 1100, easing: "ease-in-out", fill: "both", pseudoElement: `::view-transition-${side}(root)` });
    }).catch(() => {});
  }
  // A dune scene that's showing turns it into a sunrise or sunset. False: change the theme right away.
  const daybreak = (theme, apply) => all.some((d) => d.turn(theme === "light", apply));
  return { attach, gust, daybreak };
})();
if (typeof applyTheme === "function") {
  const plain = applyTheme;
  applyTheme = (theme, accent) => { if (!VHDunes.daybreak(theme, () => plain(theme, accent))) plain(theme, accent); };
}
