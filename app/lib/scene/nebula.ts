import * as THREE from 'three';
import { PALETTES } from './palettes';
import { clamp, smooth } from './math';

/**
 * Full-screen backdrop shader: drifting dust and gas, a faint edge-on galaxy, spiked stars and (in some
 * sections) a "God's Hand" style cometary nebula. Its colours change from section to section.
 */
export function createNebula(scene: THREE.Scene) {
  const nebMat = new THREE.ShaderMaterial({
    uniforms:{ uTime:{value:0}, uAsp:{value:1}, uScroll:{value:0}, uInt:{value:.3}, uGal:{value:0}, uPil:{value:0}, uPx:{value:.7}, uFade:{value:0},
      uMouse:{value:new THREE.Vector2()}, uA:{value:new THREE.Color()}, uB:{value:new THREE.Color()}, uC:{value:new THREE.Color()} },
    vertexShader:`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader:`
      precision highp float;
      varying vec2 vUv;
      uniform float uTime,uAsp,uScroll,uInt,uGal,uFade,uPil,uPx;
      uniform vec2 uMouse;
      uniform vec3 uA,uB,uC;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1.,0.)),f.x), mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x), f.y); }
      float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
      // "God's Hand": a cometary globule with a crowned head and a long dusty tail
      float handD(vec2 p, vec2 A, vec2 B){
        vec2 ba = B-A, ax = normalize(ba), pe = vec2(-ax.y,ax.x);
        float hh = clamp(dot(p-A,ba)/dot(ba,ba),0.,1.);
        vec2 c = A + ba*hh + pe*sin(hh*5.2+.4)*.075*hh;                      // the body bends as it trails away
        float r = mix(.17,.065,pow(hh,.55))*(1. + .3*hh*sin(hh*11.+1.));     // broad head, narrow neck
        float n = fbm(p*4.2+vec2(1.3,7.1));
        float d = length(p-c) - r;
        d += (n-.5)*.2*(.45+.9*hh) + (fbm(p*17.)-.5)*.03;
        vec2 hp = p-A; float th = atan(hp.y,hp.x);
        float fing = pow(max(0.,sin(th*4.5+n*4.)),2.2);
        d -= fing*.12*smoothstep(.42,.1,length(hp))*smoothstep(-.25,.3,hp.y);   // spiky fingers on the crown
        return d;
      }
      void main(){
        vec2 uv = (vUv-.5)*vec2(uAsp,1.);
        vec2 p = uv*1.7 + vec2(uScroll*.55, uScroll) + uMouse*.06;
        float t = uTime*.014;
        vec2 q = vec2(fbm(p+t), fbm(p+vec2(5.2,1.3)-t));
        float f = fbm(p + 2.1*q + vec2(t*2.,-t));
        float d = smoothstep(.12,.6,f);
        vec3 col = mix(uA, uB, clamp(q.x*1.6,0.,1.)) * 1.25;
        col = mix(col, uC, smoothstep(.55,.95,f)*clamp(q.y*1.5,0.,1.)*.75);
        vec3 c = col*(d*.5 + d*d*.9)*1.4;
        float fil = pow(1.-abs(fbm(p*1.5+q*2.2)*2.-1.), 7.);
        c += uC*fil*.14*d;
        // a few glowing dust grains inside the gas
        vec2 gc = uv*70.+vec2(0.,uScroll*40.); float gr = h(floor(gc));
        c += uC*step(.9965,gr)*d*1.4*smoothstep(.3,.0,length(fract(gc)-.5));
        c *= .6 + .4*smoothstep(1.4,.15,length(uv*vec2(.75,1.)));
        c *= uInt;
        // bright stars with diffraction spikes, like an astrophoto
        vec2 sg = vec2(vUv.x*uAsp, vUv.y)*6. + vec2(0., uScroll*1.5);
        vec2 si = floor(sg), sf = fract(sg);
        float sr = h(si+7.3);
        if(sr > .86){
          vec2 rel = sf - (vec2(h(si+1.7), h(si+3.9))*.6+.2);
          float sz = (sr-.86)*7.;
          float win = smoothstep(.5,.18,max(abs(rel.x),abs(rel.y)));
          float gl = .0016*sz/(dot(rel,rel)+.0006)*win;
          float sp = (exp(-abs(rel.y)*160.)*exp(-abs(rel.x)*14.) + exp(-abs(rel.x)*160.)*exp(-abs(rel.y)*14.))*.5*sz*win;
          c += mix(vec3(.7,.8,1.), vec3(1.,.8,.6), h(si+9.1))*(gl+sp)*.8;
        }
        // God's Hand nebula
        if(uPil > .01 && vUv.y < .97){
          vec2 pp = vec2(vUv.x*uAsp, vUv.y);
          vec2 A = vec2(uAsp*uPx, .60), B = vec2(uAsp*uPx + .30, -.04);
          vec2 ba = B-A, rp = pp-A;
          float hh = clamp(dot(rp,ba)/dot(ba,ba),0.,1.);
          float d = handD(pp,A,B);
          float m = smoothstep(.008,-.008,d);
          vec2 ax = normalize(ba), pe = vec2(-ax.y,ax.x);
          float tex = pow(fbm(vec2(dot(rp,ax)*6., dot(rp,pe)*28.)),1.4)*1.5;
          vec3 red = vec3(.78,.07,.09), dust = vec3(.46,.38,.36);
          vec3 body = mix(vec3(.03,.018,.018), dust, tex*.7+.1)*(.8 + .4*smoothstep(.0,-.15,d));
          body += red*.5*exp(-length(rp)*5.)*(.5+tex);          // glowing head cavity
          body += red*.6*exp(d*80.)*(.4+1.0*tex);                // red H-alpha rim
          float wisp = fbm(pp*vec2(6.,5.)+uTime*.006);
          vec3 outer = c*.55 + red*exp(-max(d,0.)*9.)*wisp*.30 + red*exp(-max(d,0.)*90.)*.4;
          vec3 pc = mix(c, mix(outer, body, m), smoothstep(1.,.72,hh));   // tail dissolves into space
          c = mix(c, pc, uPil);
        }
        // distant edge-on galaxy: faint, flat, with a dark dust lane
        vec2 g = (vUv-vec2(.78,.76))*vec2(uAsp,1.);
        g = mat2(.94,-.34,.34,.94)*g;
        float r = length(vec2(g.x, g.y*8.));
        float disk = exp(-r*8.)*(.5+.5*fbm(vec2(g.x*16., g.y*34.)));
        float core = exp(-r*30.);
        float lane = exp(-pow(g.y*70.,2.))*smoothstep(.0,.12,abs(g.x)+.02);
        c += (vec3(.98,.9,.78)*core*.9 + vec3(.72,.78,.92)*disk*.5)*(1.-.6*lane)*uGal*.42;
        gl_FragColor = vec4(c*uFade, 1.);
      }`,
    depthTest:false, depthWrite:false
  });
  const nebula = new THREE.Mesh(new THREE.PlaneGeometry(2,2), nebMat);
  nebula.frustumCulled = false; nebula.renderOrder = -10; scene.add(nebula);

  interface Key { A: THREE.Color; B: THREE.Color; C: THREE.Color; i: number; g: number; pl: number; px: number; c: number }
  const rows = PALETTES.map((p) => ({
    id: p.id,
    A: new THREE.Color(p.a),
    B: new THREE.Color(p.b),
    C: new THREE.Color(p.c),
    i: p.intensity,
    g: p.galaxy,
    pl: p.nebula,
    px: p.nebulaX ?? 0.7,
    c: 0,
  }));
  const current = { A: new THREE.Color(), B: new THREE.Color(), C: new THREE.Color(), i: 0.3, g: 0, p: 0, px: 0.7 };
  let keys: Key[] = [];

  /** Re-read section positions (call after layout changes). Each colour is fully in by the section's start and holds to its end. */
  function measure(viewportHeight: number) {
    keys = [];
    for (const r of rows) {
      const el = document.getElementById(r.id);
      if (!el) continue;
      const top = el.offsetTop, h = el.offsetHeight, m = Math.min(h / 2, viewportHeight * 0.5);
      keys.push({ ...r, c: top + m });
      if (h - 2 * m > 1) keys.push({ ...r, c: top + h - m });
    }
  }

  function target(y: number) {
    if (!keys.length) return;
    let i = 0;
    while (i < keys.length - 1 && y >= keys[i + 1].c) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
    const t = a === b ? 0 : smooth(clamp((y - a.c) / (b.c - a.c), 0, 1));
    current.A.copy(a.A).lerp(b.A, t);
    current.B.copy(a.B).lerp(b.B, t);
    current.C.copy(a.C).lerp(b.C, t);
    current.i = a.i + (b.i - a.i) * t;
    current.g = a.g + (b.g - a.g) * t;
    current.p = a.pl + (b.pl - a.pl) * t;
    current.px = a.px + (b.px - a.px) * t;
  }

  function update(v: { y: number; el: number; fade: number; H: number; mx: number; my: number; narrow: boolean }) {
    target(v.y);
    const nu = nebMat.uniforms;
    nu.uTime.value = v.el;
    nu.uFade.value = v.fade;
    nu.uScroll.value = (window.scrollY / v.H) * 0.35;
    nu.uMouse.value.set(v.mx, -v.my);
    nu.uA.value.copy(current.A);
    nu.uB.value.copy(current.B);
    nu.uC.value.copy(current.C);
    nu.uInt.value += (current.i - nu.uInt.value) * 0.2;
    nu.uGal.value += (current.g - nu.uGal.value) * 0.2;
    nu.uPil.value += (current.p * (v.narrow ? 0.35 : 1) - nu.uPil.value) * 0.2;
    nu.uPx.value = current.px;
  }

  function setAspect(aspect: number) {
    nebMat.uniforms.uAsp.value = aspect;
  }

  return { measure, update, setAspect, mesh: nebula };
}
