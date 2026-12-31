// The reef in the main scene: rock, sand and plants, lit by the Sun and the sky of the game through the water over them.
// Seen from the air they lose their colour on the way down and up and are bent by the surface, seen from under water they stand in its haze.
import { Effect } from '#core/babylon.ts';
import { DEPTH, HEAD, LOG_Z } from '#world/shaders.ts';
import { SEA } from './ocean.ts';
import { CROSSING_GLSL, SHAKES } from './reefPlan.ts';

// Defines: PLANT for what grows (many copies, sways), else rock and sand.
Effect.ShadersStore.reefVertexShader = `precision highp float;
attribute vec3 position, normal;
#ifdef PLANT
attribute vec4 world0, world1, world2, world3, idata; attribute float flex, along;
#else
attribute vec4 color;
#endif
uniform mat4 world, viewProjection; uniform vec3 uCam, uUp, uTop, uPx, uPz; uniform float uTime, uWet; uniform vec4 uShake[${SHAKES}];
varying vec3 vW, vN, vO; varying vec4 vC, vWay; varying float vFD;
${CROSSING_GLSL}
vec2 shake(vec4 w, vec2 p){ return w.xy * inversesqrt(dot(w.xy, w.xy) + 1e-6) * w.w * cos(dot(w.xy, p) + w.z); }
void main(){
  vec3 q = position; float tip = 0.;
#ifdef PLANT
  mat4 M = world * mat4(world0, world1, world2, world3); vC = idata; vO = q; tip = along;
  vec4 w = M * vec4(q, 1.);
  // Soft things give way to the swell, the far end later than the root.
  vec2 at = world3.xz; float size = length(world1.xyz), beat = uTime * .8 + dot(at, vec2(.21, .13)) - along * 1.1;
  vec2 push = (vec2(sin(beat), cos(beat * .83 + 1.)) + .3 * vec2(sin(uTime * 2.1 + at.x * 3. + along * 5.), cos(uTime * 1.8 + at.y * 3. + along * 5.))) * flex * size * .35;
  w.xyz += uPx * push.x + uPz * push.y - uUp * dot(push, push) / (2. * max(.3, position.y * size + .3));
#else
  mat4 M = world; vC = color; vO = mod(q, 1024.); vec2 at = q.xz; vec4 w = M * vec4(q, 1.);
#endif
  vW = w.xyz; vN = mat3(M[0].xyz, M[1].xyz, M[2].xyz) * normal;
  float d = dot(uTop - w.xyz, uUp), way = distance(w.xyz, uCam); vec3 p = w.xyz;
  if (uWet < .5) {
    way = 0.;
    if (d > 0.) {
      // The picture of the thing lies where the bent ray comes out of the water, as far behind the surface as it really is.
      vec2 s = shake(uShake[0], at) + shake(uShake[1], at) + shake(uShake[2], at) + shake(uShake[3], at) + shake(uShake[4], at) + shake(uShake[5], at);
      vec3 seen = p + (uPx * s.x + uPz * s.y) * min(d, 12.) * .25, v = seen - uCam; float h = max(.05, dot(uCam - uTop, uUp)); vec3 flat_ = v - uUp * dot(v, uUp);
      float D = max(1e-3, length(flat_)), x = crossing(D, h, d); vec3 dir = flat_ / D * x - uUp * h; float l = length(dir);
      way = sqrt((D - x) * (D - x) + d * d); p = uCam + dir * (1. + way / l);
    }
  }
  vWay = vec4(max(d, 0.), way, tip, 0.);
  gl_Position = viewProjection * vec4(p, 1.); vFD = 1. + gl_Position.w; ${LOG_Z}
}`;

Effect.ShadersStore.reefFragmentShader = `${HEAD}${SEA}
varying vec3 vN, vO; varying vec4 vC, vWay; uniform vec3 uPx, uPz, uShift, uSunC, uSkyC, uK, uVeil, uVeilDeep; uniform float uWet;
void main(){
  vec3 n = normalize(vN), to = uCam - vW; float dist = length(to); vec3 view = to / dist; float d = vWay.x, near = smoothstep(26., 5., dist), sky, soft = 0., ao = 1.; vec3 alb;
#ifdef PLANT
  if (dot(n, view) < 0.) n = -n; // thin things are lit from the side we see
  float g = vn(vO * 9. + vC.rgb * 40.), speck = near > 0. ? vn(vO * 38.) : .5, look = vC.w + .002, health = fract(look); sky = floor(look) / 15.;
  alb = vC.rgb * (.65 + .7 * g) * (.8 + .4 * speck); alb = mix(alb, alb * 1.7 + .06, smoothstep(.55, 1., vWay.z) * .45);
  alb = mix(alb, vec3(.62, .6, .54), smoothstep(.62, .8, health) * smoothstep(.3, .6, g) * .8); // bleached
  soft = .3; ao = .45 + .55 * smoothstep(-.02, .28, vO.y);
#else
  float a = vn(vO * 2.1 + 3.), b = near > 0. ? vn(vO * 8.) : .5, c = near > 0. ? vn(vO * 29.) : .5, big = vn(vO * .4), sand = vC.r; sky = vC.a;
  vec3 rock = mix(vec3(.10, .085, .06), vec3(.23, .2, .14), a);
  rock = mix(rock, vec3(.30, .12, .15), smoothstep(.12, .45, vC.g + (b - .5) * .5) * .8);   // coralline crust
  rock = mix(rock, vec3(.10, .15, .045), smoothstep(.1, .4, vC.b + (a - .5) * .6) * max(0., n.y)); // turf
  alb = mix(rock * (.65 + .7 * b), vec3(.36, .30, .20) * (.8 + .22 * a + .25 * (c - .5) * near + .2 * big), sand);
  n = normalize(n + (vec3(a, b, c) - .5) * near * mix(.9, .2, sand)); ao = mix(.55 + .45 * smoothstep(.2, .75, a + .4 * b), 1., sand);
#endif
  // The waves overhead gather the light into a moving net.
  float net = 1.; if (d > .05 && d < 28.) { vec2 q = vec2(dot(vW, uPx), dot(vW, uPz)) + uShift.xz; float w = vn(vec3(q * .75, uTime * .5)) + vn(vec3(q * 1.6 + 5., uTime * .75)) * .6; net = 1. + (pow(max(0., 1. - abs(w - .8) * 1.7), 5.) * 1.7 - .35) * smoothstep(.05, .8, d) * exp(-d * .07); }
  float turn = max(0., dot(n, normalize(uSunD + uUp * .6))) + soft * max(0., .3 - dot(n, uSunD) * .7), low = .6 + .4 * dot(n, uUp); vec3 col;
  if (uWet < .5) {
    vec3 down = exp(-uK * d * 1.1), up = exp(-uK * vWay.y), lit = uSunC * turn * net * mix(.35, 1., sky) + uSkyC * sky * ao * low;
    // What the water itself sends back takes the place of what it swallows.
    vec3 all = uSunC * max(0., dot(uSunD, uUp)) + uSkyC; col = alb * .6 * lit * down * up + mix(uVeil, uVeilDeep, smoothstep(2., 25., d)) * all * (1. - down * up);
  } else {
    vec3 dir = -view, L = uSunL * exp(-K * d), l = vW - uLampP; float r = length(l); l /= r;
    vec3 lamp = uLampOn * 70. * (.12 + smoothstep(.35, .92, dot(l, uLampD))) * max(.15, dot(n, -l)) * exp(-C * r) / (1. + r * r * .012) * vec3(1., .97, .9);
    col = alb * (L * (turn * net * mix(.35, 1., sky) * .85 + .3 * sky * ao * low) + lamp) * exp(-C * dist) + glow(dist, dot(dir, uUp)) + haze(dir, dist);
  }
  gl_FragColor = vec4(max(col, vec3(0.)) + dith(), 1.); ${DEPTH}
}`;
