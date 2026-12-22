// (3.25) The moving dunes: wind over the sand, behind a page. The still picture (scene/dunes-*.jpg) stays
// underneath as the CSS background; this draws the same picture on a canvas on top, with the sand moving:
// the ripples creep along, loose sand blows over the ground and off the ridges, and the light drifts.
// The scene/ files were baked from the same 3D dunes as the still picture: flat-*.jpg (without ripples),
// ripples.jpg (their cosine on top, sine below), depth.png (how far away each spot is; last row = the skyline).
// The wind picks up while the page is busy (see blowing in attach).
// Easy on the PC: 30 pictures a second at most, a capped size, and it stands still when the page isn't
// showing, when another window is in front (a game), with "reduce motion" and in the flat look (html.no-gpu).
const VHDunes = (() => {
  const VERT = `#version 300 es
in vec2 p; out vec2 at; void main() { at = p * .5 + .5; at.y = 1. - at.y; gl_Position = vec4(p, 0, 1); }`;
  const FRAG = `#version 300 es
precision highp float;
in vec2 at; out vec4 color;
uniform sampler2D flatPic, ripples, depth, skyline;
uniform vec4 crop;   // the part of the picture that shows: x, y, width, height
uniform float t, light, gale;
const float TOP = .358915;  // ripples.jpg starts here
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .55 + noise(p * 2.03 + 17.) * .29 + noise(p * 4.1 + 41.) * .16; }
void main() {
  vec2 uv = crop.xy + at * crop.zw;
  vec3 c = texture(flatPic, uv).rgb;
  float above = texture(skyline, vec2(uv.x, .5)).r - uv.y;      // over the ridge: > 0 is sky
  float sand = smoothstep(.0008, -.0008, above);
  float z = exp(texture(depth, uv).r * 8.);                     // metres away
  vec2 w = vec2((uv.x - .5) / 1.02 * z, z);                     // the spot on the ground
  vec2 wind = vec2(dot(w, vec2(.88, .475)), dot(w, vec2(-.475, .88)));
  float gust = smoothstep(.3, .75, noise(vec2(wind.x / 70. - t * .13, wind.y / 45. + t * .02)));

  // the ripples creep with the wind
  vec2 rp = vec2(uv.x, clamp((uv.y - TOP) / (1. - TOP), .001, .999) * .5);
  vec2 r = (vec2(texture(ripples, rp).r, texture(ripples, rp + vec2(0, .5)).r) - .50196) * .1215;
  float a = length(r) + 1e-5, ca = cos(t * .6), sa = sin(t * .6);
  float wave = r.x * ca + r.y * sa;
  float ripple = (wave + .35 * (2. * wave * wave / a - a)) * sand;

  // clouds drifting over: soft light and shade
  float shade = mix(1., .74 + .52 * fbm(vec2(w.x / 150. - t * .035, w.y / 210. - t * .012)), sand);

  // loose sand blowing low over the ground, in long thin streaks
  float bend = noise(wind / 9. - vec2(t * .5, 0)) * 1.6;
  float near = fbm(vec2(wind.x / 5.5 - t * 1.15, wind.y / .55 + bend));
  float far = fbm(vec2(wind.x / 26. - t * .42, wind.y / 3.2 + bend));
  float streak = mix(smoothstep(.5, .86, near), smoothstep(.48, .84, far), smoothstep(14., 45., z));
  streak *= sand * (.2 + .8 * gust) * exp(-z / 420.) * smoothstep(3., 9., z) * (1. + .9 * gale);

  // and off the top of the ridges, into the air
  float up = max(above, 0.);
  float puff = fbm(vec2(uv.x * 9. - t * .3 - up * 22., uv.y * 30. - up * 14. + t * .05));
  float blow = smoothstep(.3, .7, noise(vec2(uv.x * 3.2 - t * .11, t * .07)));
  float plume = (1. - sand) * exp(-up / .016) * smoothstep(.3, .75, puff) * mix(blow, 1., gale * .6) * (1. + .5 * gale);

  float lit = dot(c, vec3(.333));
  if (light < .5) {
    c = (c + ripple) * shade;
    c += vec3(1., .985, .96) * (streak * (.035 + .26 * lit) + plume * .15);
  } else {
    c = (c + ripple * .4) * mix(1., shade, .22);
    c = mix(c, vec3(.945, .932, .91), streak * .42);
    c = mix(c, vec3(.80, .785, .755), plume * .5);
  }
  color = vec4(c + (hash(gl_FragCoord.xy + fract(t) * 91.) - .5) / 255., 1);
}`;
  const PIC = 2400 / 1733, MAX_PIXELS = 2.2e6, FRAME = 1000 / 30;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), root = document.documentElement;
  const calm = () => reduce.matches || root.classList.contains("no-gpu");
  const picture = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "scene/" + src; });

  // scene: the element with the still picture as its background (background-position 50% 34%, cover).
  // blowing: says if the page is busy (converting), then the wind blows harder.
  function attach(scene, { blowing = () => false } = {}) {
    let gl, canvas, u, theme = "", raf = 0, last = 0, clock = 0, speed = 0, wind = 0, looked = 0, busy = false, state = "off";
    const lightTheme = () => root.dataset.theme === "light";
    const wanted = () => !calm() && !document.hidden && document.hasFocus() && scene.offsetWidth > 0;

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
        for (const n of ["crop", "t", "light", "gale"]) u[n] = gl.getUniformLocation(prog, n);
        ["flatPic", "ripples", "depth", "skyline"].forEach((n, i) => {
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
    async function setTheme() {
      const now = lightTheme() ? "light" : "dark";
      if (now === theme) return;
      const pic = await picture(`flat-${now}.jpg`);
      if (now !== (lightTheme() ? "light" : "dark")) return setTheme();
      theme = now;
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, pic);
      gl.uniform1f(u.light, now === "light" ? 1 : 0);
    }
    function draw() {
      const w = scene.clientWidth, h = scene.clientHeight;
      if (!w || !h) return;
      const k = Math.min(devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (w * h))), cw = Math.round(w * k), ch = Math.round(h * k);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; gl.viewport(0, 0, cw, ch); }
      // the same cut as "cover" at 50% 34%
      const box = w / h, cropW = Math.min(1, box / PIC), cropH = Math.min(1, PIC / box);
      gl.uniform4f(u.crop, (1 - cropW) * .5, (1 - cropH) * .34, cropW, cropH);
      gl.uniform1f(u.t, clock);
      gl.uniform1f(u.gale, wind);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function frame(now) {
      raf = 0;
      if (state !== "on") return;
      if (last && now - last < FRAME - 4) { raf = requestAnimationFrame(frame); return; }
      const dt = last ? Math.min(.1, (now - last) / 1000) : 0;
      last = now;
      // the wind picks up and dies down instead of stopping dead
      const go = wanted();
      if (now - looked > 400) { looked = now; busy = blowing(); }
      step(dt, go);
      if (go || (speed > .02 && !document.hidden && !calm() && scene.offsetWidth)) raf = requestAnimationFrame(frame);
      else speed = 0;
    }
    function step(dt, go = true) {
      speed += ((go ? 1 : 0) - speed) * Math.min(1, dt * 3);
      wind += ((busy ? 1 : 0) - wind) * Math.min(1, dt * (busy ? 1.6 : .9)); // up quickly, down slowly
      clock += dt * speed * (1 + wind * 1.4);
      draw();
    }
    function wake() {
      if (state === "never" || state === "loading") return;
      if (state === "off") { if (wanted()) start(); return; }
      canvas.hidden = calm();
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }
    for (const e of ["focus", "blur"]) addEventListener(e, wake);
    document.addEventListener("visibilitychange", wake);
    reduce.addEventListener("change", wake);
    new ResizeObserver(wake).observe(scene); // also when its page opens or closes
    new MutationObserver(() => { if (state === "on") setTheme().then(wake).catch(() => {}); else wake(); })
      .observe(root, { attributes: true, attributeFilter: ["data-theme", "class"] });
    wake();
    return { get state() { return state; }, get clock() { return clock; }, get running() { return !!raf; }, get wind() { return wind; }, step(dt) { busy = blowing(); step(dt); } };
  }
  return { attach };
})();
