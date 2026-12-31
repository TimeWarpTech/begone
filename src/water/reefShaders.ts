// What stands, grows and swims in the sea, in the main scene: rock, sand, plants, fish and jellyfish, lit by the Sun and the sky of the game through the water.
// Seen from the air they lose their colour on the way down and up and are bent by the surface, seen from under water they stand in its haze. Both by the same numbers.
import { Effect } from '#core/babylon.ts';
import { DEPTH, HEAD, LOG_Z } from '#world/shaders.ts';
import { BEND_GLSL } from './bentView.ts';
import { NET_GLSL } from './causticNet.ts';
import { GLOW_GLSL } from './liquid.ts';
import { LAMP_GLSL } from './ocean.ts';

// Defines: none for rock and sand. COPY for all that is drawn in many copies, alone for plants, which sway, or with FISH or JELLY.
Effect.ShadersStore.reefVertexShader = `precision highp float;
attribute vec3 position, normal;
#ifdef COPY
attribute vec4 world0, world1, world2, world3, idata; attribute float flex, along;
#else
attribute vec4 color;
#endif
uniform mat4 world, viewProjection; uniform vec3 uCam; uniform float uTime;
varying vec3 vW, vN, vO; varying vec4 vC, vWay; varying float vFD;
${BEND_GLSL}
void main(){
  vec3 q = position, m = normal; float tip = 0.;
#ifdef COPY
  mat4 M = world * mat4(world0, world1, world2, world3); vC = idata; tip = along;
#else
  mat4 M = world; vC = color;
#endif
#ifdef FISH
  // A wave down the spine, growing to the tail. The tail bends into turns, fins flutter, the gill covers work.
  float effort = idata.x, ph = idata.w, s = clamp(along, 0., 1.), A = (.012 + .11 * s * s) * (.25 + effort);
  q.z += A * sin(s * 5.6 - ph) + idata.y * s * s * .16 + flex * .05 * sin(ph * 1.7 + s * 9. + q.y * 8.);
  q.z *= 1. + .09 * exp(-pow((s - .26) * 16., 2.)) * sin(ph * .55); m.x += A * 5.6 * cos(s * 5.6 - ph) * m.z;
#endif
#ifdef JELLY
  float beat = uTime * 2.2 + idata.w, bell = 1. - smoothstep(.15, .25, along);
  q.xz *= 1. + sin(beat) * .16 * bell + .25 * sin(beat - along * 4.) * step(.25, along); q.y *= 1. - sin(beat) * .1 * bell;
#endif
  vec4 w = M * vec4(q, 1.);
#ifdef COPY
  vO = q;
#if !defined(FISH) && !defined(JELLY)
  // Soft things give way to the swell, the far end later than the root.
  vec2 at = world3.xz; float size = length(world1.xyz), sway = uTime * .8 + dot(at, vec2(.21, .13)) - along * 1.1;
  vec2 push = (vec2(sin(sway), cos(sway * .83 + 1.)) + .3 * vec2(sin(uTime * 2.1 + at.x * 3. + along * 5.), cos(uTime * 1.8 + at.y * 3. + along * 5.))) * flex * size * .35;
  w.xyz += uPx * push.x + uPz * push.y - uUp * dot(push, push) / (2. * max(.3, position.y * size + .3));
#endif
#else
  vO = mod(q, 1024.);
#endif
  vW = w.xyz; vN = mat3(M[0].xyz, M[1].xyz, M[2].xyz) * m;
  float d, way; vec3 p = bendView(w.xyz, uCam, d, way); vWay = vec4(max(d, 0.), way, tip, 0.);
  gl_Position = viewProjection * vec4(p, 1.); vFD = 1. + gl_Position.w; ${LOG_Z}
}`;

Effect.ShadersStore.reefFragmentShader = `${HEAD}${GLOW_GLSL}${NET_GLSL}${LAMP_GLSL}
varying vec3 vN, vO; varying vec4 vC, vWay; uniform vec3 uUp, uPx, uPz, uShift, uSunD, uSunC, uSkyC, uVeil, uVeilDeep; uniform float uWet;
void main(){
  vec3 to = uCam - vW; float dist = length(to); vec3 view = to / dist, n = normalize(vN + view * 1e-4); // Smoothed edges ask for values a little outside a triangle: far off for thin ones, so they are held.
  float d = max(0., vWay.x), way = max(0., vWay.y), near = smoothstep(26., 5., dist), sky, soft = 0., ao = 1.; vec3 alb;
#ifdef COPY
  if (dot(n, view) < 0.) n = -n; // thin things are lit from the side we see
#endif
#if defined(FISH)
  float s = vWay.z, back = smoothstep(-.05, .13, vO.y), kind = vC.z, eye = length(vec2(vO.x - .39, vO.y - .03)); sky = 1.; soft = .15;
  alb = mix(vec3(.5, .55, .58), kind < 1.5 ? (kind < .5 ? vec3(.04, .36, .52) : vec3(.8, .58, .04)) : (kind < 2.5 ? vec3(.03, .07, .4) : vec3(.24, .15, .09)), .45 + .55 * back);
  if (kind > 1.5 && kind < 2.5) alb = mix(alb, vec3(.75, .6, .05), smoothstep(.78, .86, s));
  if (kind > .5 && kind < 1.5) alb = mix(alb, vec3(.15, .3, .5), smoothstep(.55, .9, sin(vO.y * 75.)) * .7);
  if (kind > 2.5) alb *= .5 + vn(vO * 38.);
  alb = mix(alb, vec3(.01), smoothstep(.028, .02, eye)); alb = mix(alb, vec3(.7), smoothstep(.012, .0, abs(eye - .032)));
#elif defined(JELLY)
  float rim = pow(max(0., 1. - abs(dot(n, view))), 1.5); sky = 1.; soft = 1.; alb = vC.rgb * .5 + .3;
#elif defined(COPY)
  if (dist < 1.3 && fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) > smoothstep(.5, 1.3, dist)) discard; // no leaf over the whole lens
  float g = vn(vO * 9. + vC.rgb * 40.), speck = near > 0. ? vn(vO * 38.) : .5, look = vC.w + .002, health = fract(look); sky = floor(look) / 15.;
  alb = vC.rgb * (.65 + .7 * g) * (.8 + .4 * speck); alb = mix(alb, alb * 1.7 + .06, smoothstep(.55, 1., vWay.z) * .45);
  alb = mix(alb, vec3(.62, .6, .54), smoothstep(.62, .8, health) * smoothstep(.3, .6, g) * .8); // bleached
  soft = .3; ao = .45 + .55 * smoothstep(-.02, .28, vO.y);
#else
  float a = vn(vO * 2.1 + 3.), b = near > 0. ? vn(vO * 8.) : .5, c = near > 0. ? vn(vO * 29.) : .5, big = vn(vO * .4), sand = clamp(vC.r, 0., 1.); sky = clamp(vC.a, 0., 1.);
  vec3 rock = mix(vec3(.10, .085, .06), vec3(.23, .2, .14), a);
  rock = mix(rock, vec3(.30, .12, .15), smoothstep(.12, .45, vC.g + (b - .5) * .5) * .8);   // coralline crust
  rock = mix(rock, vec3(.10, .15, .045), smoothstep(.1, .4, vC.b + (a - .5) * .6) * max(0., n.y)); // turf
  alb = mix(rock * (.65 + .7 * b), vec3(.36, .30, .20) * (.8 + .22 * a + .25 * (c - .5) * near + .2 * big), sand);
  n = normalize(n + (vec3(a, b, c) - .5) * near * mix(.9, .2, sand)); ao = mix(.55 + .45 * smoothstep(.2, .75, a + .4 * b), 1., sand);
#endif
  // The waves overhead gather the light into a moving net, finest over a bed some metres deep, blurred further down by the width of the Sun.
  float net = 1.; if (d > .05 && d < 30.) net = mix(1., focusNet(vec2(dot(vW, uPx), dot(vW, uPz)) + uShift.xz, d), smoothstep(.05, .8, d) * exp(-d * .09) * smoothstep(90., 40., dist));
  float turn = max(0., dot(n, normalize(uSunD + uUp * .6))) + soft * max(0., .3 - dot(n, uSunD) * .7), low = .6 + .4 * dot(n, uUp);
  vec3 lit = uSunC * turn * net * mix(.35, 1., sky) + uSkyC * sky * ao * low, down = exp(-uSeaK * d * 1.1), up = exp(-(uWet < .5 ? uSeaK : uSeaC) * way), col = alb * .6 * (lit * down + lampAt(vW, n)) * up;
  // What the water itself sends back takes the place of what it swallows.
  if (uWet < .5) col += mix(uVeil, uVeilDeep, smoothstep(2., 25., d)) * (uSunC * max(0., dot(uSunD, uUp)) + uSkyC) * (1. - down * up); else col += glow(dist, -dot(view, uUp)) + haze(-view, dist);
#ifdef JELLY
  float a = clamp(.12 + .5 * rim, 0., .7) * up.g; col += vC.rgb * (rim * .5 + .12) * pow(.5 + .5 * sin(uTime * 2.2 + vC.w - vWay.z * 5.), 4.) * .06 * up; gl_FragColor = vec4(max(col, vec3(0.)) * a, a); ${DEPTH} return; // makes a little light of its own
#endif
  gl_FragColor = vec4(clamp(col, 0., 40.) + dith(), 1.); ${DEPTH}
}`;
