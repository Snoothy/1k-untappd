export const INCREMENT_IMPACT = 2.2;
export const INCREMENT_DURATION = 4.6;

export interface CounterIncrement {
  age: number;
  angle: number;
}

export interface SupernovaFrame {
  time: number;
  finale: number | null;
  flare: number | null;
  increment: CounterIncrement | null;
  approachingGoal: boolean;
  buildup: number;
}

export function createSupernovaRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ctx: CanvasRenderingContext2D = context;
  const TAU = Math.PI * 2;
  const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const smooth = (a: number, b: number, x: number) => {
    const v = clamp((x - a) / (b - a));
    return v * v * (3 - 2 * v);
  };
  const mod = (x: number, n = 1) => ((x % n) + n) % n;
  let seed = 79811;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // The sky and solar textures are static WebPs. Only the moving light,
  // gas and ejecta need drawing each frame. Coordinates come from .sn-core.
  const stars = Array.from({ length: 310 }, () => ({
    u: rand(), v: rand(), phase: rand() * TAU, size: .3 + rand() ** 5 * 1.7,
  }));
  const sparks = Array.from({ length: 480 }, () => ({
    angle: rand() * TAU, phase: rand(), speed: .4 + 1.5 * rand(), depth: rand(),
  }));
  const debris = Array.from({ length: 1000 }, () => ({
    a: rand() * TAU, v: .25 + rand() * 1.6, p: rand() * TAU,
    s: .25 + rand() * 1.7, drag: .13 + rand() * .18,
  }));
  let w = 0, h = 0, cx = 0, cy = 0, r = 0;
  function resize(width: number, height: number, x: number, y: number, radius: number) {
    if (width <= 0 || height <= 0) return;
    w = width;
    h = height;
    cx = x;
    cy = y;
    r = radius;
    // Keep the DOM numerals at native resolution even on 4K projectors.
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt((1920 * 1080) / (w * h)));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round";
  }

  // Reuse the same diffraction pattern for distant stars and the solar flares.
  // Its centre is white hot, with amber falloff and an anamorphic streak.
  const light = document.createElement("canvas");
  light.width = 1024;
  light.height = 300;
  const optics = light.getContext("2d")!;
  optics.translate(512, 150);
  function beam(width: number, height: number, color: string) {
    optics.save();
    optics.scale(width, height);
    const gradient = optics.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, color.slice(0, 7) + "00");
    optics.fillStyle = gradient;
    optics.fillRect(-1, -1, 2, 2);
    optics.restore();
  }
  beam(150, 150, "#f65e1370");
  beam(86, 86, "#ff951b93");
  beam(48, 48, "#ffb42be5");
  beam(512, 11, "#ff8d2a6b");
  beam(436, 2, "#ffcb78a0");
  beam(180, 1, "#fffdda");
  beam(1.7, 98, "#fff2bfbb");
  optics.save();
  optics.rotate(.73);
  beam(158, 1.3, "#ffd56a99");
  beam(66, 3.45, "#fff8d6be");
  optics.restore();
  for (let i = 0; i < 42; i++) {
    optics.rotate(2.4);
    beam(26 + rand() * 92, .35 + rand() * 1.2, "#ffd27357");
  }
  optics.globalCompositeOperation = "lighter";
  beam(36, 36, "#ffcf6fbd");
  beam(28, 28, "#fff9ae");
  beam(19, 19, "#ffffff");
  beam(14, 14, "#ffffff");
  const glint = document.createElement("canvas");
  glint.width = 128;
  glint.height = 38;
  glint.getContext("2d")!.drawImage(light, 0, 0, glint.width, glint.height);
  function lens(x: number, y: number, scale: number, power = 1) {
    ctx.globalAlpha = clamp(power);
    ctx.drawImage(scale < 27 ? glint : light, x - scale * 4, y - scale * 1.172, scale * 8, scale * 2.344);
    ctx.globalAlpha = 1;
  }

  // Suppress bright particles behind the source and progress text.
  function visibility(y: number) {
    return smooth(.06, .18, y / h) * (1 - smooth(.76, .875, y / h));
  }
  function starfield(t: number) {
    for (const star of stars) {
      const x = star.u * w, y = star.v * h;
      if ((x - cx) ** 2 + (y - cy) ** 2 < r * r * 1.32) continue;
      const shine = .5 + .5 * Math.sin(t * .87 + star.phase);
      const size = star.size * Math.min(1.6, w / 1300 + .45);
      ctx.globalAlpha = (.12 + .76 * shine ** 2) * Math.min(1, size) * visibility(y);
      ctx.fillStyle = star.phase < 3 ? "#ffffe2" : "#9dcaff";
      ctx.fillRect(x, y, size, size);
      if (star.size > 1.84 && shine > .66) lens(x, y, r * .049, (shine - .66) * 2 * visibility(y));
    }
    ctx.globalAlpha = 1;
  }

  function corona(t: number, charge: number, heat: number) {
    // Ripples along the limb move at different speeds, breaking up the ring.
    const breath = .5 + .5 * Math.sin(t * .67);
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4 + t * .029;
      const intensity = .5 + .5 * Math.cos(t * .78 + 8.92 * k);
      const span = .18 + .19 * Math.sin(k * 197) ** 2;
      for (let layer = 0; layer < 5; layer++) {
        ctx.beginPath();
        for (let n = 0; n <= 32; n++) {
          const q = n / 32;
          const wave = Math.sin(q * 9 + layer * .48 - t * .8);
          const height = Math.sin(q * Math.PI) *
            (.04 + .047 * intensity + .012 * layer + .01 * wave + .008 * Math.cos(q * 26 + t));
          const distance = r * (1.004 + height * (.45 + intensity * .67 + charge * .6));
          const theta = a + span * q + height * .4;
          ctx.lineTo(cx + Math.cos(theta) * distance, cy + Math.sin(theta) * distance);
        }
        ctx.globalAlpha = .05 + .13 * intensity;
        ctx.strokeStyle = layer === 2 ? "#fff0b3" : "#ffab42";
        ctx.lineWidth = layer === 2 ? .85 : 1.6;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const spark of sparks) {
      const z = mod(spark.phase + t * (.018 + spark.speed * .024));
      const direction = spark.angle + t * .007 + z * .24;
      const distance = r * (1.015 + z * z * (1.16 + spark.depth * 1.42));
      const dx = Math.cos(direction), dy = Math.sin(direction);
      const x = cx + dx * distance, y = cy + dy * distance;
      const tail = r * (.002 + z * .014) * spark.speed * (1 + charge);
      const alpha = Math.sin(z * Math.PI) * (.21 + spark.depth * .62) * visibility(y);
      ctx.globalAlpha = alpha;
      line(x, y, x - dx * tail, y - dy * tail,
        spark.depth < .7 ? "#ff922f" : "#ffe6a9", .4 + spark.speed * .63);
      if (spark.depth > .95) lens(x, y, r * .031, alpha);
    }
    ctx.globalAlpha = 1;
    // The brightest contacts hug opposite limbs of the eclipse.
    const angle = -2.3 + .062 * Math.cos(.175 * t);
    lens(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r,
      r * (.47 + breath * .085 + heat * .36 + charge * .27), 1);
    const other = angle + Math.PI - .014;
    lens(cx + Math.cos(other) * r, cy + Math.sin(other) * r,
      r * (.31 + heat * .3), .73 + .2 * (1 - breath));
    const sweep = -.55 + t * .072;
    lens(cx + Math.cos(sweep) * r, cy + Math.sin(sweep) * r, r * .135, .65);
  }

  // The last three steps gather the same sparks that scatter at the milestone.
  // Each new group orbits faster. Earlier groups keep their phase across steps.
  function orbitingSparks(t: number, level: number) {
    const count = level === 1 ? 265 : level === 2 ? 560 : debris.length;
    const scale = Math.max(.65, r / 345);
    for (let i = 0; i < count; i++) {
      const p = debris[i];
      const energy = i / debris.length;
      const orbit = p.a + t * (.13 + energy * .39) * (.78 + p.v * .21);
      const hum = p.p + t * (2.8 + p.s + energy * 5);
      const tremor = Math.sin(hum);
      const angle = orbit + (.005 + .012 * energy) * tremor;
      // Undulating streams cling to the rim, leaving the dark disk clear.
      const wave = .5 + .5 * Math.sin(3 * orbit - t * .62 + p.drag * 12);
      const distance = r * (1.055 + (.10 + p.v * p.v * .22) * (.32 + wave)
        + (.012 + .022 * energy) * Math.sin(hum * 1.37));
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const x = cx + dx * distance, y = cy + dy * distance;
      const alpha = visibility(y) * (.71 + .105 * level + .14 * tremor);
      if (alpha <= 0 || x < -r * .1 || x > w + r * .1) continue;
      const tail = r * (.015 + energy * .037) * (.55 + p.s * .75);
      const width = scale * (.92 + p.s * .87);
      // An amber wake and a hot tip aligned with the tangent to the orbit.
      ctx.globalAlpha = alpha * .49;
      line(x, y, x + dy * tail, y - dx * tail, "#ff8a22", width * .82);
      ctx.globalAlpha = clamp(alpha);
      line(x, y, x + dy * tail * .38, y - dx * tail * .38,
        i % 3 ? "#ffcb68" : "#fff6cc", width);
      if (i % 9 === 0) lens(x, y, r * (.042 + energy * .019), alpha);
    }
    ctx.globalAlpha = 1;
  }

  function shockwave(age: number, power: number, blue = false) {
    if (age < 0 || age > 4) return;
    const distance = r * (1.01 + 2.2 * age ** .78);
    if (distance > Math.hypot(w, h) * .6 + r * .22) return;
    const alpha = Math.exp(-age * 1.35) * power;
    for (const [width, strength] of [[.175, .07], [.048, .18], [.005, .94]]) {
      ctx.globalAlpha = alpha * strength;
      arc(cx, cy, distance, 0, TAU, blue ? "#82e1ff" : "#ffdc9e", r * width);
    }
    ctx.globalAlpha = 1;
  }

  function implosion(t: number, power: number) {
    for (let i = 0; i < 160; i++) {
      const particle = debris[i];
      const travel = mod(particle.p - t * .9);
      const dx = Math.cos(particle.a), dy = Math.sin(particle.a);
      const radius = r * (1.03 + travel * 2.7);
      const length = r * .31 * particle.s;
      ctx.globalAlpha = Math.sin(travel * Math.PI) * power * .74 * visibility(cy + dy * radius);
      line(cx + dx * radius, cy + dy * radius, cx + dx * (radius + length),
        cy + dy * (radius + length), "#ffe3a0", .6 + particle.v * .45);
    }
    ctx.globalAlpha = 1;
  }

  function celebration(age: number) {
    if (age < 0 || age > 13) return;
    // A white-gold front, a cooler echo, then one thousand ballistic sparks.
    shockwave(age, 1);
    shockwave(age - .53, .86, true);
    shockwave(age - 1.29, .59);
    const pulse = Math.exp(-age * 2.6);
    if (pulse > .005) {
      const front = ctx.createRadialGradient(cx, cy, r * .84, cx, cy, r * 1.85);
      front.addColorStop(0, "#ffffff00");
      front.addColorStop(.16, "#fffae5");
      front.addColorStop(.36, "#a6e4ff85");
      front.addColorStop(1, "#62bcff00");
      ctx.fillStyle = front;
      ctx.globalAlpha = pulse;
      ctx.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < debris.length; i++) {
      const p = debris[i];
      const seconds = age - p.drag + .13;
      if (seconds < 0) continue;
      const drag = Math.exp(-seconds * (p.drag + .8));
      const distance = r * (1 + (1 - drag) * (p.v * 1.76 + .1 * seconds));
      const x = cx + Math.cos(p.a) * distance;
      const y = cy + Math.sin(p.a) * distance + seconds ** 2 * r * .013;
      const tail = r * (.27 * drag + .009) * p.s;
      const alpha = visibility(y) * (1 - smooth(.45, 12, seconds)) * (.66 + .34 * Math.cos(p.p + age * 5));
      ctx.globalAlpha = alpha;
      line(x, y, x - Math.cos(p.a) * tail, y - Math.sin(p.a) * tail - seconds * .58,
        i % 6 === 0 ? "#7adfff" : i % 2 === 0 ? "#ffac42" : "#fff6d1", .45 + p.s);
      if (i % 23 === 0) lens(x, y, r * .072, alpha);
    }
    ctx.globalAlpha = 1;
    // Each firework expands in depth. Stagger their ignition along the orbit.
    const portrait = h > w;
    for (let i = 0; i < 6; i++) {
      const elapsed = age - .62 - i * 1.12;
      if (elapsed < 0 || elapsed > 4) continue;
      const side = i % 2 === 0 ? -1 : 1;
      const offset = [.21, -.15, -.14, .09, .02, -.24][i];
      const x = cx + w * (portrait ? offset : side * (.32 + offset * .14));
      const y = cy + h * (portrait ? side * .29 : offset);
      const spread = r * .59 * (1 - Math.exp(-elapsed * 1.8));
      const fade = Math.exp(-elapsed * .83);
      lens(x, y, r * .72, Math.exp(-elapsed * 3));
      for (let j = 0; j < 104; j++) {
        const p = debris[104 * i + j];
        const length = Math.sin(p.v * 1.74);
        const dx = Math.cos(p.a) * length, dy = Math.sin(p.a) * length;
        const px = x + dx * spread, py = y + dy * spread + elapsed * elapsed * r * .042;
        const tail = r * (.13 * fade + .01);
        ctx.globalAlpha = visibility(py) * fade * (.64 + .35 * Math.sin(p.p + elapsed * 4));
        line(px, py, px - tail * dx, py - tail * dy - elapsed * 1.5,
          j % 3 === 0 ? "#ffffff" : i % 3 === 0 ? "#91dcff" : "#ffcc6e", p.s + .32);
      }
    }
    ctx.globalAlpha = 1;
  }
  function glow(x: number, y: number, r: number, color: string, alpha = 1) {
    if (r <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color + "00");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }
  function line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    width = 1,
  ) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function arc(
    cx: number,
    cy: number,
    r: number,
    start: number,
    end: number,
    color: string,
    width = 1,
  ) {
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0.01, r), start, end);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function counterIncrement(burst: CounterIncrement) {
    const { age } = burst;
    // Launch toward open sky on portrait displays, clear of the progress rail.
    const angle = w < h ? -1.97 + Math.sin(burst.angle) * .37 : burst.angle;
    const polar = (a: number, radius: number): [number, number] => [
      clamp(cx + Math.cos(a) * radius, r * 0.14, w - r * 0.14),
      clamp(cy + Math.sin(a) * radius, r * 0.14, h - r * 0.14),
    ];
    const launch = polar(angle, r * 1.028);
    const apex = polar(angle + 0.32, r * 1.68);
    const outward = [launch, polar(angle, r * 1.5), polar(angle + 0.1, r * 1.72), apex];
    const inward = [apex, polar(angle + 0.9, r * 1.8),
      [cx + Math.cos(angle + 1.7) * r * 0.72,
        cy + Math.sin(angle + 1.7) * r * 0.72], [cx, cy]];
    function point(seconds: number): [number, number] {
      const returning = seconds >= 0.94;
      const points = returning ? inward : outward;
      const q = returning
        ? Math.pow(clamp((seconds - 0.94) / (INCREMENT_IMPACT - 0.94)), 1.65)
        : 1 - (1 - clamp((seconds - 0.16) / 0.78)) ** 3;
      const v = 1 - q;
      return [0, 1].map(axis => v ** 3 * points[0][axis] +
        3 * v * v * q * points[1][axis] + 3 * v * q * q * points[2][axis] +
        q ** 3 * points[3][axis]) as [number, number];
    }
    ctx.save();

    // The corona ejects a star; its long ribbon makes the outward / return arc readable.
    if (age < INCREMENT_IMPACT) {
      const ignition = Math.exp(-age * 6);
      lens(launch[0], launch[1], r * 0.54, ignition);
      for (let i = 0; i < 18 && age < 0.7; i++) {
        const a = i / 18 * TAU + angle;
        const distance = r * age * 0.48;
        line(launch[0] + Math.cos(a) * distance, launch[1] + Math.sin(a) * distance,
          launch[0] + Math.cos(a) * distance * 0.5, launch[1] + Math.sin(a) * distance * 0.5,
          `rgba(255,230,164,${ignition})`, 1.4);
      }
      for (let i = 46; i > 0; i--) {
        const at = age - i * 0.014;
        if (at < 0.16) continue;
        const p = point(at), next = point(at + 0.014), strength = (1 - i / 47) ** 1.5;
        line(p[0], p[1], next[0], next[1], `rgba(255,146,32,${strength * 0.36})`, r * 0.055 * strength + 1);
        line(p[0], p[1], next[0], next[1], `rgba(255,229,165,${strength * 0.9})`, r * 0.017 * strength + 0.6);
        line(p[0], p[1], next[0], next[1], `rgba(237,251,255,${strength})`, 1.2);
        if (i % 3 === 0) {
          const spread = r * (0.025 + i * 0.0015);
          glow(p[0] + Math.sin(i * 2.3 + age * 3) * spread,
            p[1] + Math.cos(i * 1.7 + age * 3) * spread, r * 0.013, "#ffcb76", strength * 0.75);
        }
      }
      const head = point(age);
      lens(head[0], head[1], r * 0.44, 1);
      ctx.save();
      ctx.translate(head[0], head[1]);
      ctx.rotate(age * 4);
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * TAU, radius = r * (i % 2 ? 0.013 : i % 4 ? 0.041 : 0.074);
        if (!i) ctx.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
        else ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
      }
      ctx.closePath();
      ctx.fillStyle = "#fffae9";
      ctx.fill();
      ctx.restore();
      const pull = smooth(1.55, INCREMENT_IMPACT, age);
      glow(cx, cy, r * 0.64, "#ffa82f", pull * 0.22);
      arc(cx, cy, r * (0.55 - pull * 0.48), 0, TAU,
        `rgba(255,224,152,${pull * 0.45})`, 1);
    } else {
      const impact = age - INCREMENT_IMPACT;
      const heat = Math.exp(-impact * 3.5);
      lens(cx, cy, r * .78, heat * .67);
      glow(cx, cy, r * (0.5 + impact * 1.3), "#ffb431", Math.exp(-impact * 2) * 0.48);
      // Rings start at the number, expanding through the corona into the whole scene.
      for (let i = 0; i < 3; i++) {
        const elapsed = impact - i * 0.16;
        if (elapsed < 0) continue;
        const radius = r * (0.06 + (1 - Math.exp(-elapsed * 2.2)) * (2.7 - i * 0.3));
        const alpha = Math.exp(-elapsed * 2.3) * (0.85 - i * 0.18);
        arc(cx, cy, radius, 0, TAU, `rgba(255,172,50,${alpha * 0.22})`, r * 0.055);
        arc(cx, cy, radius, 0, TAU, `rgba(255,240,202,${alpha})`, i ? 1 : 2);
      }
      for (let i = 0; i < 190; i++) {
        const p = debris[i], a = p.a + angle;
        const distance = r * (1 - Math.exp(-impact * (1.3 + p.v))) * (0.65 + p.v * 1.65);
        const tail = r * (0.018 + p.v * 0.07) * Math.exp(-impact * 1.2);
        const x = cx + Math.cos(a) * distance, y = cy + Math.sin(a) * distance;
        const alpha = Math.exp(-impact * (1.3 + p.drag)) * 0.95;
        line(x, y, x - Math.cos(a) * tail, y - Math.sin(a) * tail,
          i % 9 === 0 ? `rgba(154,230,255,${alpha})` : `rgba(255,222,151,${alpha})`,
          0.7 + p.s * 0.65);
      }
    }
    ctx.restore();
  }
  function draw(state: SupernovaFrame) {
    if (!w || !h || !r) return;
    const { time, finale, increment, flare, approachingGoal, buildup } = state;
    const release = finale === null ? -1 : finale - 8.5;
    const charge = approachingGoal && increment ? smooth(.35, INCREMENT_IMPACT, increment.age) : 0;
    const impact = increment ? increment.age - INCREMENT_IMPACT : -1;
    const heat = Math.max(
      release < 0 ? 0 : Math.exp(-release * .7),
      impact < 0 ? 0 : Math.exp(-impact * 2.1),
      flare === null ? 0 : Math.exp(-flare * .8),
    );
    ctx.clearRect(0, 0, w, h);
    starfield(time);
    corona(time, charge, heat);
    if (buildup) orbitingSparks(time, buildup);
    if (charge > 0) implosion(time, charge);
    if (flare !== null) shockwave(flare, .85);
    celebration(release);
    if (increment) counterIncrement(increment);
  }
  return { resize, draw };
}
