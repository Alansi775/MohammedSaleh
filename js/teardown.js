/* ==================================================================
   THE TEARDOWN

   One object, taken apart as you scroll, and put back together as a
   result. Six scenes on a single axis:

     0  the sheet            a page of bubbles, head on
     1  sixteen thresholds   it separates into sixteen readings
     2  the vote             they collapse; what they agree on stays
     3  the graph            survivors connect into columns and rows
     4  inside               the camera goes down between the bubbles
     5  the answer           86 / 0 / 2

   Everything is derived from one number — how far through the
   section the scroll has gone. Nothing runs on a timer, so dragging
   the bar backwards runs the teardown backwards, and stopping in
   the middle leaves it half apart.

   One canvas, drawn by hand. No library, as everywhere else here.
================================================================== */

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp  = (a, b, t) => a + (b - a) * t;
/* arrival and departure without a corner */
const ease  = t => t * t * (3 - 2 * t);
/* a scene's own 0..1, from its slice of the whole */
const seg   = (p, from, to) => clamp((p - from) / (to - from));

const SCENES = [0, 0.17, 0.34, 0.52, 0.72, 0.88];

/* The sheet: four columns of five rows, four bubbles each. Small
   enough to draw every frame, large enough to read as a form. */
const COLS = 4, ROWS = 5, OPTS = 4;

/* Which bubble the student filled, per row. Fixed, not random: the
   same sheet every time, so the thing you are watching is the
   method and not a new page. */
const MARKED = [1, 3, 0, 2, 1, 2, 0, 3, 3, 1, 0, 2, 1, 0, 3, 2, 2, 3, 1, 0];

export function initTeardown(section){
  if (!section) return;
  const canvas = section.querySelector('canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cards  = [...section.querySelectorAll('.td__s')];
  const bar    = section.querySelector('.td__bar i');

  let w = 0, h = 0, p = 0, raf = null, dirty = true;

  const resize = ()=>{
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  };

  /* drawn, not styled: the ink is read from the theme each frame */
  const ink = ()=> getComputedStyle(document.documentElement)
    .getPropertyValue('--fg').trim() || '#111';
  const acc = ()=> getComputedStyle(document.documentElement)
    .getPropertyValue('--accent').trim() || '#0071e3';

  function progress(){
    const r = section.getBoundingClientRect();
    const run = r.height - innerHeight;
    return run <= 0 ? 0 : clamp(-r.top / run);
  }

  /* ---- the sheet, in its own coordinates ---------------------- */
  const SHEET_W = 520, SHEET_H = 660;

  function bubble(x, y, r, filled, alpha, colour){
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.globalAlpha = alpha;
    if (filled){
      ctx.fillStyle = colour;
      ctx.fill();
    } else {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  /* one reading of the sheet at a given threshold. `bias` shifts
     which bubbles this threshold thinks are filled, which is the
     whole point: no single threshold is right. */
  function sheet(scale, bias, alpha, colour, showGrid){
    const gw = SHEET_W * scale, gh = SHEET_H * scale;
    const ox = -gw / 2, oy = -gh / 2;
    const cw = gw / COLS, rh = gh / (ROWS + 1);
    const r  = Math.max(1.5, 7 * scale);

    let i = 0;
    for (let c = 0; c < COLS; c++){
      for (let rr = 0; rr < ROWS; rr++){
        const marked = MARKED[i % MARKED.length];
        for (let o = 0; o < OPTS; o++){
          const x = ox + c * cw + 18 * scale + o * (cw - 30 * scale) / OPTS;
          const y = oy + rh * 0.8 + rr * rh;

          /* bias decides this threshold's mistakes: a wrong one
             fills a neighbour or misses the real mark */
          const noise = Math.sin((i * 37 + o * 11 + bias * 53) * 0.7);
          const filled = bias === 0
            ? o === marked
            : (o === marked ? noise > -0.75 : noise > 0.93);

          bubble(x, y, r, filled, alpha, colour);
        }
        i++;
      }
    }

    if (showGrid > 0.001){
      ctx.globalAlpha = alpha * showGrid * 0.5;
      ctx.strokeStyle = acc();
      ctx.lineWidth = 1;
      for (let c = 0; c < COLS; c++){
        for (let o = 0; o < OPTS; o++){
          const x = ox + c * cw + 18 * scale + o * (cw - 30 * scale) / OPTS;
          ctx.beginPath();
          ctx.moveTo(x, oy + rh * 0.4);
          ctx.lineTo(x, oy + rh * 0.8 + (ROWS - 1) * rh + rh * 0.4);
          ctx.stroke();
        }
      }
      for (let rr = 0; rr < ROWS; rr++){
        const y = oy + rh * 0.8 + rr * rh;
        ctx.beginPath();
        ctx.moveTo(ox + 8 * scale, y);
        ctx.lineTo(ox + gw - 8 * scale, y);
        ctx.stroke();
      }
    }

    /* the page edge */
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 14 * scale, oy - 14 * scale, gw + 28 * scale, gh + 28 * scale);
  }

  const LAYERS = 16;

  function draw(){
    ctx.clearRect(0, 0, w, h);
    const colour = ink(), accent = acc();
    /* The words are pinned to the bottom of the frame, so the object
       is centred on the space ABOVE them rather than on the viewport.
       Centred on the viewport it sat behind the text at every scene. */
    const cx = w * 0.5, cy = h * 0.40;

    /* scene weights: each scene is a window on the same axis */
    const s0 = seg(p, SCENES[0], SCENES[1]);          // the sheet arrives
    const s1 = seg(p, SCENES[1], SCENES[2]);          // it separates
    const s2 = seg(p, SCENES[2], SCENES[3]);          // the vote
    const s3 = seg(p, SCENES[3], SCENES[4]);          // the graph
    const s4 = seg(p, SCENES[4], SCENES[5]);          // inside
    const s5 = seg(p, SCENES[5], 1);                  // the answer

    ctx.save();
    ctx.translate(cx, cy);

    /* The camera: one scale and one tilt for the whole teardown, so
       every scene is the same object seen from somewhere else rather
       than six separate pictures. */
    const zoom = lerp(0.46, 0.62, ease(s0))
               * lerp(1, 0.72, ease(s1))
               * lerp(1, 1.05, ease(s2))
               * lerp(1, 1.15, ease(s3))
               * lerp(1, 3.4,  ease(s4))
               * lerp(1, 0.42, ease(s5));
    const tilt = lerp(0, -0.42, ease(s1)) * (1 - ease(s5) * 0.7);
    const slide = lerp(0, -w * 0.18, ease(s4)) ;

    ctx.translate(slide, lerp(0, h * 0.1, ease(s4)));
    ctx.transform(1, tilt * 0.26, -tilt * 0.5, 1, 0, 0);   // a shear, which
    ctx.scale(zoom, zoom);                                  // reads as a lean

    /* The sheet clears out as the answer arrives. It was staying put
       and the number landed on top of a page of circles, which read
       as two things at once rather than the end of one. */
    const clearing = 1 - ease(clamp(s5 * 1.6));
    if (clearing > 0.004){
      ctx.globalAlpha = 1;
      /* ---- the sixteen readings --------------------------------
         They fan out along the lean, each one a different threshold
         with its own mistakes, then collapse back together. */
      const spread = ease(s1) * (1 - ease(s2));
      for (let i = LAYERS - 1; i >= 0; i--){
        const t = i / (LAYERS - 1);
        const off = (t - 0.5) * 2;

        ctx.save();
        ctx.translate(off * 300 * spread, off * 190 * spread);

        /* the top sheet is the one you were looking at a moment ago */
        const isTop = i === Math.round((LAYERS - 1) / 2);
        const a = spread > 0.01
          ? (isTop ? 1 : lerp(0.95, 0.3, Math.abs(off))) * (0.45 + 0.55 * (1 - ease(s2)))
          : 1;

        sheet(1, isTop && spread < 0.01 ? 0 : i + 1,
              a * (0.2 + 0.8 * ease(s0)) * clearing,
              colour,
              s3);
        ctx.restore();

        if (spread < 0.01) break;    // collapsed: one sheet is enough
      }

      /* ---- what the vote kept ----------------------------------
         Drawn over the collapsed stack in the accent: the circles
         every threshold agreed on. */
      if (s2 > 0.02){
        const gw = SHEET_W, gh = SHEET_H;
        const cw = gw / COLS, rh = gh / (ROWS + 1);
        const r = 7;
        let i = 0;
        for (let c = 0; c < COLS; c++){
          for (let rr = 0; rr < ROWS; rr++){
            const o = MARKED[i % MARKED.length];
            const x = -gw / 2 + c * cw + 18 + o * (cw - 30) / OPTS;
            const y = -gh / 2 + rh * 0.8 + rr * rh;
            const near = clamp((s2 - i / 40) * 4);
            if (near > 0.01){
              ctx.beginPath();
              ctx.arc(x, y, r + 5 * (1 - near), 0, TAU);
              ctx.strokeStyle = accent;
              ctx.globalAlpha = near * (0.5 + 0.5 * s3) * clearing;
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
            i++;
          }
        }
      }
    }

    /* ---- the answer -------------------------------------------- */
    if (s5 > 0.02){
      ctx.restore();
      ctx.save();
      ctx.translate(cx, cy);
      const a = ease(s5);
      ctx.globalAlpha = a;
      ctx.fillStyle = colour;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const size = Math.min(w * 0.13, 150);
      ctx.font = `600 ${size}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('86 / 0 / 2', 0, lerp(40, 0, a));
      ctx.globalAlpha = a * 0.55;
      ctx.font = `500 ${Math.max(11, size * 0.13)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('CORRECT  ·  WRONG  ·  REFUSED', 0, size * 0.72);
    }

    ctx.restore();
    ctx.globalAlpha = 1;

    /* ---- the words --------------------------------------------- */
    const w0 = [s0, s1, s2, s3, s4, s5];
    cards.forEach((card, i) => {
      const on = i === 0 ? clamp(s0 * 2) * (1 - clamp(s1 * 2.2))
               : i === cards.length - 1 ? clamp(s5 * 2.4)
               : clamp(w0[i] * 2.4) * (1 - clamp((w0[i] - 0.62) * 2.6));
      card.style.setProperty('--in', ease(clamp(on)).toFixed(3));
      card.hidden = on <= 0.004;
    });

    if (bar) bar.style.width = `${(p * 100).toFixed(1)}%`;
  }

  function frame(){
    raf = null;
    const next = progress();
    if (Math.abs(next - p) > 0.0002 || dirty){ p = next; dirty = false; draw(); }
  }
  const kick = ()=>{ if (!raf) raf = requestAnimationFrame(frame); };

  resize();
  /* the canvas lives in a sticky frame that is off screen at load,
     and a hidden element measures zero — so the first measurement
     has to wait until it has a size */
  if (window.ResizeObserver){
    new ResizeObserver(()=>{
      if (canvas.clientWidth && canvas.clientWidth !== w){ resize(); kick(); }
    }).observe(canvas);
  }

  if (reduce){
    p = SCENES[3]; draw();
    cards.forEach(c => { c.hidden = false; c.style.setProperty('--in', '1'); });
    return;
  }

  p = progress(); draw();
  addEventListener('scroll', kick, { passive: true });
  addEventListener('resize', ()=>{ resize(); kick(); }, { passive: true });
  new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting){ dirty = true; kick(); }
  }), { threshold: 0 }).observe(section);
}
