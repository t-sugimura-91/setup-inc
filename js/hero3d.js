/* トップのファーストビュー: 光の粒が集まって右肩上がりのグラフになる演出(素のWebGL。外部ライブラリなし)
   - 見出しを先に出すため、ページの読み込みが終わってから(長くても3秒後に)始める
   - WebGLが使えないときは .is-static を付けて静止画(CSSの背景)に切り替える
   - 動きを減らす設定の人、または ?final のときは、完成した形を1枚だけ描く
   - 画面の外とタブが裏のときは描画を止める */
(() => {
  const hero = document.querySelector('.hero3d');
  const canvas = hero && hero.querySelector('.hero3d-canvas');
  if (!canvas) return;
  const q = location.search;
  const at = (q.match(/[?&]at=([\d.]+)/) || [])[1];   // 確認用: ?at=1.5 でその時点の1コマを止めて出す
  const play = /[?&]play\b/.test(q);   // 確認用: 動きを減らす設定でも動かす
  const reduce = (!play && matchMedia('(prefers-reduced-motion: reduce)').matches) || /[?&]final\b/.test(q) || !!at;
  const STILL_T = at ? +at : 99;
  const toStatic = () => hero.classList.add('is-static');
  if (/[?&]static\b/.test(q)) return toStatic();   // 確認用: WebGLなしの見え方

  function start() {
    let gl = null;
    try { gl = canvas.getContext('webgl', {alpha:true, antialias:false, depth:false, premultipliedAlpha:true, powerPreference:'low-power'}); } catch (e) {}
    if (!gl) return toStatic();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); pause(); toStatic(); });

    const mobile = hero.clientWidth < 940;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255);
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const C_LOW = hex('#5A7DB6'), C_HIGH = hex('#E3B862');   // 紺に沈む青 → ブランドの金

    // ---- 形: 右肩上がりの棒グラフ(7本)と、棒の頭を結ぶ成長の線 ----
    const BARS = 7, BW = .62, GAP = .38;
    const H = [...Array(BARS)].map((_, i) => 0.9 + Math.pow(i / (BARS - 1), 1.6) * 4.6);
    const X0 = -((BARS - 1) * (BW + GAP)) / 2, barX = b => X0 + b * (BW + GAP);
    const N = mobile ? 2200 : 4800;   // 棒と線の粒
    const F = mobile ? 200 : 420;     // 組み上がったあとも流れ込む粒(広告の信号のイメージ)
    const CURVE = Math.floor(N * .12);
    const hsum = H.reduce((a, b) => a + b, 0);

    // 1粒あたり: start(3) target(3) color(3) size delay phase offset speed = 14
    const S = 14, data = new Float32Array((N + F) * S);
    for (let i = 0; i < N + F; i++) {
      const o = i * S;
      const r = rnd(5, 17), th = rnd(0, Math.PI * 2), ph = rnd(-.6, .9);   // まわりの空間に散らばった状態から
      data[o] = Math.cos(th) * r; data[o+1] = Math.sin(ph) * r * .6 + 2; data[o+2] = Math.sin(th) * r - 4;
      let tx, ty, tz, hy, sz, sp = 0;
      if (i < N - CURVE) {                       // 棒の中(輪郭に多く置いて形を読みやすくする)
        let rr = Math.random() * hsum, b = 0; while (rr > H[b]) { rr -= H[b]; b++; }
        const edge = Math.random() < .55, side = () => (Math.random() < .5 ? -1 : 1) * BW / 2;
        tx = barX(b) + (edge ? side() : rnd(-BW/2, BW/2));
        tz = edge && Math.random() < .5 ? side() : rnd(-BW/2, BW/2);
        ty = Math.pow(Math.random(), .85) * H[b]; hy = ty / 5.5; sz = rnd(.05, .11);
      } else if (i < N) {                        // 成長の線
        const f = Math.random() * (BARS - 1), k = Math.min(BARS - 2, Math.floor(f)), s = f - k;
        tx = X0 + f * (BW + GAP); ty = H[k] + (H[k+1] - H[k]) * (s * s * (3 - 2 * s)) + .55 + rnd(-.05, .05);
        tz = rnd(-.05, .05); hy = 1.1; sz = rnd(.08, .15);
      } else {                                   // 流れ込む粒: 行き先は棒の頭
        const b = Math.floor(Math.random() * BARS);
        tx = barX(b) + rnd(-BW/2, BW/2); ty = H[b]; tz = rnd(-BW/2, BW/2); hy = .9; sz = rnd(.06, .11);
        sp = .22 + (i % 7) * .03;
      }
      const c = mix(C_LOW, C_HIGH, Math.min(1, hy));
      data.set([tx, ty, tz, c[0], c[1], c[2], sz, Math.random() * .9 + (tx - X0) * .06, rnd(0, 6.283), Math.random(), sp], o + 3);
    }

    // ---- シェーダー ----
    const EASE = 'float ease(float t){return t<.5?4.*t*t*t:1.-pow(-2.*t+2.,3.)/2.;}';
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, 'precision mediump float;' + fs]].forEach(([t, src]) => {
        const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      });
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    };
    let P, L;
    try {
      P = prog(`attribute vec3 aS,aT,aC; attribute vec4 aM; attribute float aSp;
        uniform mat4 uMV,uP; uniform float uT,uDur,uScale; varying vec3 vC; varying float vA; ${EASE}
        void main(){
          vec3 s=aS; float k, a=1.;
          if(aSp>0.){                    // 流れ込む粒: 一周ごとに出発点を回して、同じ道を通らないようにする
            float u=max(0.,uT-uDur)*aSp+aM.w, f=fract(u), r=floor(u)*2.39996, c=cos(r), n=sin(r);
            s=vec3(c*s.x-n*(s.z+4.), s.y, n*s.x+c*(s.z+4.)-4.);
            k=ease(f); a=smoothstep(0.,.15,f)*(1.-smoothstep(.88,1.,f))*smoothstep(uDur-.3,uDur+.9,uT)*.85;
          } else k=ease(clamp((uT-aM.y*.9)/(uDur-.9),0.,1.));
          vec3 p=mix(s,aT,k); p.xy+=sin(uT*1.3+aM.z)*.018;
          vec4 mv=uMV*vec4(p,1.); gl_PointSize=aM.x*uScale*(620./-mv.z); gl_Position=uP*mv; vC=aC; vA=a;
        }`,
        `varying vec3 vC; varying float vA;
        void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard;
          float t=(d<.25? 1.-d : .75*(1.-(d-.25)/.75))*vA; gl_FragColor=vec4(vC*t,t); }`);
      L = prog(`attribute vec3 aP; uniform mat4 uMVP; varying vec2 vXZ;
        void main(){ vXZ=aP.xz; gl_Position=uMVP*vec4(aP,1.); }`,
        `uniform vec4 uC; uniform float uFade; varying vec2 vXZ;   // 床は中心から外へ薄くする
        void main(){ float a=uC.a*(uFade>0.? 1.-smoothstep(uFade*.3,uFade,length(vXZ)) : 1.); gl_FragColor=vec4(uC.rgb*a,a); }`);
    } catch (e) { return toStatic(); }

    const buf = arr => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW); return b; };
    const pBuf = buf(data);
    const pAttr = [['aS', 3, 0], ['aT', 3, 3], ['aC', 3, 6], ['aM', 4, 9], ['aSp', 1, 13]].map(([n, sz, off]) => [gl.getAttribLocation(P, n), sz, off]);
    // 棒(単位の箱: x,z は ±0.5、y は 0〜1)の輪郭と面、床の目盛り
    const v = (x, y, z) => [x - .5, y, z - .5];
    const cs = [[0,0,0],[1,0,0],[1,0,1],[0,0,1],[0,1,0],[1,1,0],[1,1,1],[0,1,1]].map(c => v(...c));
    const edgeIdx = [0,1,1,2,2,3,3,0, 4,5,5,6,6,7,7,4, 0,4,1,5,2,6,3,7];
    const faceIdx = [0,1,5,0,5,4, 1,2,6,1,6,5, 2,3,7,2,7,6, 3,0,4,3,4,7, 4,5,6,4,6,7];
    const edgeBuf = buf(new Float32Array(edgeIdx.flatMap(i => cs[i])));
    const faceBuf = buf(new Float32Array(faceIdx.flatMap(i => cs[i])));
    const g = []; for (let k = -13; k <= 13; k++) g.push(k, 0, -13, k, 0, 13, -13, 0, k, 13, 0, k);
    const gridBuf = buf(new Float32Array(g));
    const lP = gl.getAttribLocation(L, 'aP');
    const U = (p, n) => gl.getUniformLocation(p, n);
    const u = { mv:U(P,'uMV'), p:U(P,'uP'), t:U(P,'uT'), dur:U(P,'uDur'), sc:U(P,'uScale'), mvp:U(L,'uMVP'), fade:U(L,'uFade'), c:U(L,'uC') };

    // ---- 行列(列優先) ----
    const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k]; o[c*4+r] = s; } return o; };
    const trs = (tx, ty, tz, ry, sx, sy, sz) => { const c = Math.cos(ry), s = Math.sin(ry); return [c*sx,0,-s*sx,0, 0,sy,0,0, s*sz,0,c*sz,0, tx,ty,tz,1]; };
    const persp = (fov, asp) => { const f = 1 / Math.tan(fov * Math.PI / 360), n = .1, fa = 200; return [f/asp,0,0,0, 0,f,0,0, 0,0,(fa+n)/(n-fa),-1, 0,0,2*fa*n/(n-fa),0]; };
    const look = (e, t) => {   // 上は +y
      let z = [e[0]-t[0], e[1]-t[1], e[2]-t[2]]; const zl = Math.hypot(...z); z = z.map(x => x / zl);
      let x = [z[2], 0, -z[0]]; const xl = Math.hypot(...x); x = x.map(a => a / xl);
      const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
      const d = (a) => a[0]*e[0] + a[1]*e[1] + a[2]*e[2];
      return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -d(x),-d(y),-d(z),1];
    };

    // ---- 大きさと配置(PCは右、スマホは文字の下) ----
    let W = 0, Hh = 0, dpr = 1, proj, gp = [0, 0, 0], gs = 1;
    function layout() {
      W = hero.clientWidth; Hh = hero.clientHeight;
      dpr = Math.min(devicePixelRatio || 1, W < 940 ? 1.5 : 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      proj = persp(38, W / Hh);
      // グラフ(幅 約6.8、高さ 約6.2)を、画面の空いたところに収まる大きさと位置で置く
      const pxPerUnit = Hh / (2 * 15 * Math.tan(19 * Math.PI / 180));
      let xc, yc;
      if (W < 940) {
        // スマホ: 文字の下にあけた余白(.hero3d の padding-bottom)の中
        const room = parseFloat(getComputedStyle(hero).paddingBottom) || 240;
        gs = Math.min(room * .8 / 6.2, W * .86 / 6.8) / pxPerUnit;
        xc = W * .52; yc = Hh - room * .56;
      } else {
        // PC: 文字の右端から画面の右端までの間
        const copy = hero.querySelector('.hero-copy');
        const left = (copy ? copy.getBoundingClientRect().right - hero.getBoundingClientRect().left : W * .5) + 40;
        const right = W - Math.max(48, (W - 1200) / 2);
        gs = Math.min((right - left) * .8 / 6.8, Hh * .78 / 6.2, 600 / 6.8) / pxPerUnit;
        xc = (left + right) / 2; yc = Hh * .5;
      }
      gp = [0, 1.4 - 3.1 * gs, 0];
      proj[8] -= (xc - W / 2) / (W / 2);           // 画面上で左右にずらす
      proj[9] -= -(yc - Hh / 2) / (Hh / 2);        // 画面上で上下にずらす
      if (reduce) draw(STILL_T);
    }
    new ResizeObserver(layout).observe(hero);

    // ---- マウスで少し回る(マウスのある端末だけ) ----
    let mx = 0, my = 0, cx = 0, cy = 0;
    if (matchMedia('(pointer:fine)').matches) addEventListener('pointermove', e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; }, {passive:true});

    const DUR = 2.5;
    const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);

    function lines(b, count, mode, mvp, color, alpha, fade) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(lP, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(u.mvp, false, mvp); gl.uniform1f(u.fade, fade); gl.uniform4f(u.c, color[0], color[1], color[2], alpha);
      gl.drawArrays(mode, 0, count);
    }
    function draw(t) {
      cx += (mx - cx) * .05; cy += (my - cy) * .05;
      const ry = -.45 + cx * .5 + (reduce ? 0 : Math.sin(t * .25) * .12);
      const view = look([0, 3.2 - cy * 1.2, 15], [0, 1.4, 0]);
      const model = trs(gp[0], gp[1], gp[2], ry, gs, gs, gs);
      const mv = mul(view, model), vp = mul(proj, view);
      gl.clear(gl.COLOR_BUFFER_BIT);

      // 床・棒
      gl.useProgram(L); gl.enableVertexAttribArray(lP);
      lines(gridBuf, g.length / 3, gl.LINES, mul(vp, model), hex('#2E5290'), .6, 11);
      H.forEach((h, b) => {
        const k = ease(Math.min(1, Math.max(0, (t - (.9 + b * .12)) / 1.6)));
        if (k <= 0) return;
        const c = mix(C_LOW, C_HIGH, b / (BARS - 1));
        const mvp = mul(vp, mul(model, trs(barX(b), 0, 0, 0, BW, h * k, BW)));
        lines(faceBuf, 36, gl.TRIANGLES, mvp, c, .045 * k, 0);
        lines(edgeBuf, 24, gl.LINES, mvp, c, .7 * k, 0);
      });
      gl.disableVertexAttribArray(lP);

      // 光の粒
      gl.useProgram(P); gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
      for (const [loc, sz, off] of pAttr) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, S * 4, off * 4); }
      gl.uniformMatrix4fv(u.mv, false, mv); gl.uniformMatrix4fv(u.p, false, proj);
      gl.uniform1f(u.t, t); gl.uniform1f(u.dur, DUR); gl.uniform1f(u.sc, dpr * (W < 940 ? .9 : 1));
      gl.drawArrays(gl.POINTS, 0, N + F);
      for (const [loc] of pAttr) gl.disableVertexAttribArray(loc);
    }

    let t0 = 0, running = false, raf = 0, tick = 0;
    function frame(now) {
      if (!t0) t0 = now;
      const t = (now - t0) / 1000;
      // スマホは組み上がったあと30コマ/秒に落として負荷を下げる
      if (!(W < 940 && t > DUR + 1 && (tick++ & 1))) draw(t);
      if (running) raf = requestAnimationFrame(frame);
    }
    function resume() { if (!running && !reduce && !document.hidden) { running = true; raf = requestAnimationFrame(frame); } }
    function pause() { running = false; cancelAnimationFrame(raf); }

    layout();
    if (reduce) draw(STILL_T); else resume();
    requestAnimationFrame(() => hero.classList.add('is-live'));
    new IntersectionObserver(es => es[0].isIntersecting ? resume() : pause()).observe(hero);
    document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume());
  }

  // 見出しと最初の表示を優先する: 読み込みが終わり、文字が出そろってから、空いた時間に始める
  let started = false;
  const idle = () => ('requestIdleCallback' in window) ? requestIdleCallback(start, {timeout:800}) : setTimeout(start, 120);
  // 見出し・説明文・ボタンのふわっと出る演出(約1.6秒)が終わるまで待ってから始める
  const go = () => { if (started) return; started = true; setTimeout(idle, Math.max(0, 1600 - performance.now())); };
  if (document.readyState === 'complete') go();
  else { addEventListener('load', go, {once:true}); setTimeout(go, 3000); }
})();
