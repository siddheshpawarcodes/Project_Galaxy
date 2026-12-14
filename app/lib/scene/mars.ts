import * as THREE from 'three';

/**
 * Mars: a procedural planet (craters, canyons, polar caps, bump-mapped relief) with a glowing atmosphere,
 * the moon Phobos, a sun light and a field of stars. Everything is generated in shaders, so there are no image files.
 */
export function createMars(scene: THREE.Scene, LIGHT: THREE.Vector3) {
  const NOISE = `
    float hash(vec3 p){p=fract(p*0.3183099+.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
    float noise(vec3 x){vec3 i=floor(x);vec3 f=fract(x);f=f*f*(3.0-2.0*f);
      return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
    float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*noise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
    float fbm4(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
    float craters(vec3 p, float scale, float density, float fw){
      vec3 q = p*scale; vec3 b = floor(q-.5); float h = 0.;
      float lod = smoothstep(fw*2.5, fw*9.0, 1.0/scale);
      for(int x=0;x<2;x++) for(int y=0;y<2;y++) for(int z=0;z<2;z++){
        vec3 c = b + vec3(float(x),float(y),float(z));
        if(hash(c) > density) continue;
        vec3 jit = vec3(hash(c+1.7),hash(c+5.3),hash(c+9.1));
        vec3 ctr = c + .5 + (jit-.5)*.4;
        float r = .2 + .22*hash(c+3.3);
        float d = length(q-ctr)/r;
        d *= 1.0 + .38*(noise(q*2.7+c)-.5);                 // irregular outline, not a perfect circle
        float bowl = -(1.0 - smoothstep(0.0,1.0,d))*.42;
        float rim = exp(-pow((d-1.05)*4.0,2.0))*.3;
        h += bowl + rim;
      }
      return h*lod;
    }
  `;

  const marsMat = new THREE.ShaderMaterial({
    uniforms:{uLight:{value:LIGHT}, uFade:{value:0}, uMap:{value:null as THREE.Texture | null}, uMix:{value:0}},
    vertexShader:`
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv;
      void main(){
        vPos = position; vUv = uv;
        vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader:`
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv;
      uniform vec3 uLight; uniform float uFade; uniform sampler2D uMap; uniform float uMix;
      uniform mat3 normalMatrix;
      ${NOISE}
      void main(){
        vec3 p = normalize(vPos);
        float fw = length(fwidth(p));
        // Domain warp: gives dark and bright regions irregular, natural-looking edges.
        vec3 wv = vec3(fbm4(p*2.1+4.0), fbm4(p*2.1+11.0), fbm4(p*2.1+23.0)) - .5;
        float big  = fbm(p*1.5 + wv*.8 + 3.0);
        float mid  = fbm(p*3.6+10.0);
        float fine = fbm4(p*22.0);
        float grain = fbm4(p*70.0)*smoothstep(.02,.004,fw);

        // How much of the real NASA map is showing (fades in once the image has loaded).
        float real = uMix;
        float rg = 1.0 - abs(fbm4(p*16.0+2.0)*2.0-1.0);   // wrinkle ridges
        float hBig = craters(p,3.2,.2,fw)*.5 + craters(p,8.0,.26,fw)*.38 + craters(p,20.0,.34,fw)*.28 + (fbm4(p*9.0)-.5)*.9;
        float hFine = craters(p,46.0,.36,fw)*.15 + craters(p,100.0,.3,fw)*.06 + rg*rg*rg*.42*smoothstep(.012,.003,fw);
        // Large generated craters would clash with the real ones in the map, so they fade out; fine detail stays.
        float h = hBig*(1.0 - real*.9) + hFine*(1.0 - real*.8);

        // Generated Valles Marineris: wide main canyon, tributaries and fine cracks (replaced by the real one).
        float lon = atan(p.z,p.x);
        float wob = fbm4(p*3.0+5.0);
        float cy = p.y + .12 - (wob-.5)*.22 + sin(lon*3.0)*.025;
        float cmask = smoothstep(-.5,.25,sin(lon+.5));
        float wid = .018 + .075*smoothstep(.35,.7,fbm4(p*2.6+1.0)) + .02*fbm4(p*7.0);
        float canyon = smoothstep(wid,wid*.25,abs(cy))*cmask;
        float cy2 = p.y + .06 - (fbm4(p*4.5+9.0)-.5)*.34;
        float trib = smoothstep(.013,.0,abs(cy2))*smoothstep(.5,.66,fbm4(p*3.0+2.0))*cmask;
        float rid = abs(fbm4(p*5.5+7.0)-.5);
        float cracks = smoothstep(.015,.0,rid)*smoothstep(.45,.62,fbm4(p*2.2+4.0));
        h -= (canyon*4.0 + trib*1.8 + cracks*.7)*(1.0 - real);

        vec3 dark = vec3(.16,.075,.05), basalt = vec3(.34,.15,.09), rust = vec3(.90,.31,.11), sand = vec3(.88,.45,.21);
        vec3 dust = mix(rust, sand, smoothstep(.36,.72,mid));
        vec3 col = mix(basalt, dust, smoothstep(.30,.42,big));
        col = mix(col, dark, smoothstep(.30,.20,big)*.7);
        float blot = smoothstep(.52,.68,fbm(p*5.0 + wv*1.5 + 17.0));
        col *= 1.0 - .5*blot;
        col *= .70 + .6*fine + (grain-.25)*.3;
        col *= .78 + .45*smoothstep(-1.2,.3,h);
        col = mix(col, dark*.9, clamp(canyon*.55 + trib*.5 + cracks*.6,0.,1.)*(1.0 - real));
        float pole = smoothstep(.93,.985, abs(p.y) + (mid-.5)*.05);
        col = mix(col, vec3(.78,.66,.58), pole*.6*(1.0 - real));

        // Real surface colours from the NASA / JPL / USGS Viking mosaic, graded warmer and clamped.
        vec3 tx = texture2D(uMap, vUv).rgb;
        float tl = dot(tx, vec3(.299,.587,.114));
        vec3 tcol = mix(vec3(tl), tx, 1.3) * vec3(1.32,.96,.66);
        tcol *= min(1.0, .62/max(tl, .001));                   // tame the bright dust haze
        tcol = pow(max(tcol, vec3(0.)), vec3(1.5)) * 2.1;      // more contrast: dark basalt vs bright dust
        tcol *= .94 + .12*fine;                                 // a touch of variation on the real colours
        float tlSoft = dot(texture2D(uMap, vUv, 3.0).rgb, vec3(.299,.587,.114));   // blurred, so it gives broad relief, not pixel noise
        h += (tlSoft - .42)*1.0*real;
        col = mix(col, tcol*(.85 + .3*smoothstep(-1.2,.3,h)), real*.94);

        vec3 No = normalize(vPos);
        vec3 dpdx = dFdx(vPos), dpdy = dFdy(vPos);
        float K = mix(.026, .011, real);                          // gentler relief once the real map is showing
        float dhx = dFdx(h)*K, dhy = dFdy(h)*K;
        vec3 r1 = cross(dpdy,No), r2 = cross(No,dpdx);
        float det = dot(dpdx,r1);
        vec3 grad = sign(det)*(dhx*r1 + dhy*r2);
        vec3 Nb = normalize(abs(det)*No - grad);
        vec3 N = normalize(normalMatrix*Nb);
        vec3 Ns = normalize(normalMatrix*No);

        float d = dot(N, normalize(uLight));
        float diff = smoothstep(-.06,.85,d);
        float rim = pow(1.0-max(dot(Ns,normalize(vV)),0.0), 3.0);
        float lim = smoothstep(-.3,.8,dot(Ns,normalize(uLight)));
        vec3 lit = col*(.035 + diff*1.9);
        lit += vec3(1.0,.52,.26)*rim*(.25 + 1.5*lim);
        lit = 1.0 - exp(-lit*1.0);
        gl_FragColor = vec4(lit, uFade);
      }`,
    transparent: true
  });
  // Lightweight version used once the real map is showing. The generated craters and canyons are hidden by then
  // anyway, so skipping them makes the planet several times cheaper to draw (this was most of the frame time).
  const marsFast = new THREE.ShaderMaterial({
    uniforms:{ uLight:marsMat.uniforms.uLight, uFade:marsMat.uniforms.uFade, uMap:marsMat.uniforms.uMap },
    vertexShader: marsMat.vertexShader,
    fragmentShader:`
      precision highp float;
      varying vec3 vPos; varying vec3 vV; varying vec2 vUv;
      uniform vec3 uLight; uniform float uFade; uniform sampler2D uMap;
      uniform mat3 normalMatrix;
      float hash(vec3 p){p=fract(p*0.3183099+.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float noise(vec3 x){vec3 i=floor(x);vec3 f=fract(x);f=f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
      void main(){
        vec3 p = normalize(vPos);
        float fine = noise(p*22.0)*.67 + noise(p*44.0)*.33;
        vec3 tx = texture2D(uMap, vUv).rgb;
        float tl = dot(tx, vec3(.299,.587,.114));
        vec3 tcol = mix(vec3(tl), tx, 1.3) * vec3(1.32,.96,.66);
        tcol *= min(1.0, .62/max(tl, .001));
        tcol = pow(max(tcol, vec3(0.)), vec3(1.5)) * 2.1;
        tcol *= .94 + .12*fine;
        float tlSoft = dot(texture2D(uMap, vUv, 3.0).rgb, vec3(.299,.587,.114));
        float h = (tlSoft - .42);
        vec3 col = mix(vec3(.5,.2,.11), tcol*(.85 + .3*smoothstep(-1.2,.3,h)), .94);

        vec3 No = p;
        vec3 dpdx = dFdx(vPos), dpdy = dFdy(vPos);
        float dhx = dFdx(h)*.011, dhy = dFdy(h)*.011;
        vec3 r1 = cross(dpdy,No), r2 = cross(No,dpdx);
        float det = dot(dpdx,r1);
        vec3 grad = sign(det)*(dhx*r1 + dhy*r2);
        vec3 Nb = normalize(abs(det)*No - grad);
        vec3 N = normalize(normalMatrix*Nb);
        vec3 Ns = normalize(normalMatrix*No);

        float d = dot(N, normalize(uLight));
        float diff = smoothstep(-.06,.85,d);
        float rim = pow(1.0-max(dot(Ns,normalize(vV)),0.0), 3.0);
        float lim = smoothstep(-.3,.8,dot(Ns,normalize(uLight)));
        vec3 lit = col*(.035 + diff*1.9);
        lit += vec3(1.0,.52,.26)*rim*(.25 + 1.5*lim);
        lit = 1.0 - exp(-lit);
        gl_FragColor = vec4(lit, uFade);
      }`,
    transparent: true
  });
  const atmoMat = new THREE.ShaderMaterial({
    uniforms:{uLight:{value:LIGHT}, uFade:{value:0}},
    vertexShader:`varying vec3 vN; void main(){vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`
      varying vec3 vN; uniform vec3 uLight; uniform float uFade;
      void main(){
        float i = pow(max(.34 - dot(vN, vec3(0.,0.,1.)),0.), 2.2) * 1.7;
        vec2 n2 = normalize(vN.xy + 1e-4);
        vec2 l2 = normalize(uLight.xy + 1e-4);
        float lit = .25 + .75*smoothstep(-.7,.9,dot(n2,l2));
        gl_FragColor = vec4(vec3(1.0,.5,.22)*clamp(i,0.,1.2)*lit*uFade, 1.0);
      }`,
    side:THREE.BackSide, blending:THREE.AdditiveBlending, transparent:true, depthWrite:false
  });

  // Real Mars map (public domain: NASA / JPL / USGS Viking colour mosaic). Until it arrives, and if it fails,
  // the generated surface is shown.
  const mapState = { ready: false };
  let mapTexture: THREE.Texture | null = null;
  /** Starts downloading the map. The scene calls this once the first screen is up, so it never competes with it. */
  const loadMap = () => {
    new THREE.TextureLoader().load(
      `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/textures/mars-color.jpg`,
      (t) => {
        t.anisotropy = 8;
        t.needsUpdate = true;
        mapTexture = t;
        marsMat.uniforms.uMap.value = t;
        mapState.ready = true;
      },
      undefined,
      () => console.warn('Mars map could not be loaded; using the generated surface.'),
    );
  };
  const disposeMap = () => mapTexture?.dispose();

  const group = new THREE.Group(); scene.add(group);
  const tilt = new THREE.Group(); tilt.rotation.z = .44; group.add(tilt);
  const mars = new THREE.Mesh(new THREE.SphereGeometry(1,192,128), marsMat); tilt.add(mars);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.1,64,48), atmoMat); atmo.renderOrder = 1; group.add(atmo);

  const sun = new THREE.DirectionalLight(0xffe6d0, 2.6); scene.add(sun);
  scene.add(new THREE.AmbientLight(0x331a10, .5));
  const moon = new THREE.Mesh(new THREE.SphereGeometry(1,32,24), new THREE.MeshStandardMaterial({color:0x8a7566, roughness:1}));
  moon.scale.set(.075,.06,.065); group.add(moon);

  const N = 3600, pos = new Float32Array(N*3);
  for(let i=0;i<N;i++){
    const r = 90+Math.random()*120, th = Math.random()*Math.PI*2, ph = Math.acos(2*Math.random()-1);
    pos.set([r*Math.sin(ph)*Math.cos(th), r*Math.cos(ph), r*Math.sin(ph)*Math.sin(th)], i*3);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos,3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({color:0xffffff, size:.42, sizeAttenuation:true, transparent:true, opacity:.8}));
  scene.add(stars);

  return { group, tilt, mars, moon, stars, sun, marsMat, marsFast, atmoMat, mapState, loadMap, disposeMap };
}
