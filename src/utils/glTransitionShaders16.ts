export interface GlTransitionParamSpec {
  type: string;
  default?: number | boolean | number[];
}

export interface GlTransitionShaderDef {
  name: string;
  glsl: string;
  params?: Record<string, GlTransitionParamSpec>;
}

export const GL_TRANSITION_SHADERS_16: GlTransitionShaderDef[] = [
  {
    "name": "CrossZoom",
    "glsl": "// License: MIT\n// Author: rectalogic\n// Description: A crossfade through a strong zoom blur\n// Tags: zoom, blur, blend\n// ported by gre from https://gist.github.com/rectalogic/b86b90161503a0023231\n\n// Converted from https://github.com/rectalogic/rendermix-basic-effects/blob/master/assets/com/rendermix/CrossZoom/CrossZoom.frag\n// Which is based on https://github.com/evanw/glfx.js/blob/master/src/filters/blur/zoomblur.js\n// With additional easing functions from https://github.com/rectalogic/rendermix-basic-effects/blob/master/assets/com/rendermix/Easing/Easing.glsllib\n\n// @range(0, 1) Blur strength\nuniform float strength; // = 0.4\n\nconst float PI = 3.141592653589793;\n\nfloat Linear_ease(in float begin, in float change, in float duration, in float time) {\n    return change * time / duration + begin;\n}\n\nfloat Exponential_easeInOut(in float begin, in float change, in float duration, in float time) {\n    if (time == 0.0)\n        return begin;\n    else if (time == duration)\n        return begin + change;\n    time = time / (duration / 2.0);\n    if (time < 1.0)\n        return change / 2.0 * pow(2.0, 10.0 * (time - 1.0)) + begin;\n    return change / 2.0 * (-pow(2.0, -10.0 * (time - 1.0)) + 2.0) + begin;\n}\n\nfloat Sinusoidal_easeInOut(in float begin, in float change, in float duration, in float time) {\n    return -change / 2.0 * (cos(PI * time / duration) - 1.0) + begin;\n}\n\nfloat rand (vec2 co) {\n  return fract(sin(dot(co.xy ,vec2(12.9898,78.233))) * 43758.5453);\n}\n\nvec4 crossFade(in vec2 uv, in float dissolve) {\n    return mix(getFromColor(uv), getToColor(uv), dissolve);\n}\n\nvec4 transition(vec2 uv) {\n    vec2 texCoord = uv.xy / vec2(1.0).xy;\n\n    // Linear interpolate center across center half of the image\n    vec2 center = vec2(Linear_ease(0.25, 0.5, 1.0, progress), 0.5);\n    float dissolve = Exponential_easeInOut(0.0, 1.0, 1.0, progress);\n\n    // Mirrored sinusoidal loop. 0->strength then strength->0\n    float strength = Sinusoidal_easeInOut(0.0, strength, 0.5, progress);\n\n    vec4 color = vec4(0.0);\n    float total = 0.0;\n    vec2 toCenter = center - texCoord;\n\n    /* randomize the lookup values to hide the fixed number of samples */\n    float offset = rand(uv);\n\n    for (float t = 0.0; t <= 40.0; t++) {\n        float percent = (t + offset) / 40.0;\n        float weight = 4.0 * (percent - percent * percent);\n        color += crossFade(texCoord + toCenter * percent * strength, dissolve) * weight;\n        total += weight;\n    }\n    return color / total;\n}\n",
    "params": {
      "strength": {
        "type": "float",
        "default": 0.4
      }
    }
  },
  {
    "name": "Cube",
    "glsl": "// Author: gre\n// License: MIT\n// Description: The two images are faces of a box that turns a quarter turn in perspective, the outgoing face darkening as it turns away, above a reflective floor\n// Tags: 3d, cube, rotate, reflection\n// @range(0, 1) Amount of perspective\nuniform float persp; // = 0.7\n// @range(0, 1) How far the camera pulls back mid-turn, as a part of the frame\nuniform float unzoom; // = 0.3\n// @range(0, 1) Strength of the reflection\nuniform float reflection; // = 0.4\n// @range(0, 20) Gap between the box and its reflection, as a percentage of the frame height\nuniform float floating; // = 3.0\n// @range(0, 1) How much the faces darken as they turn away, and the shadow on the floor\nuniform float shading; // = 0.5\n\nconst float PI = 3.141592653589793;\n// width of the anti-aliased edges, as a part of the frame's height at the box's front\nconst float EDGE = 0.002;\n\n// the ray (eye, dir) in the box's frame, the box turned by (c, s) around its vertical axis:\n// returns (distance along the ray, horizontal position on the face, height, face) with face 0 for\n// the outgoing image's face, 1 for the incoming one's, and a negative distance where it misses\nvec4 hitBox(vec3 eye, vec3 dir, float w, float c, float s) {\n  vec2 pivot = vec2(0.5 * w);\n  vec2 e = eye.xz - pivot;\n  vec2 o = vec2(e.x * c + e.y * s, -e.x * s + e.y * c) + pivot;\n  vec2 d = vec2(dir.x * c + dir.z * s, -dir.x * s + dir.z * c);\n  // the side faces seen from outside: the box spans [0, w] on x and z\n  vec2 inv = 1.0 / vec2(d.x < 0.0 ? min(d.x, -1e-6) : max(d.x, 1e-6), d.y < 0.0 ? min(d.y, -1e-6) : max(d.y, 1e-6));\n  vec2 t0 = (vec2(0.0) - o) * inv;\n  vec2 t1 = (vec2(w) - o) * inv;\n  vec2 tn = min(t0, t1);\n  vec2 tf = max(t0, t1);\n  float tin = max(tn.x, tn.y);\n  if (tin <= 0.0 || tin > min(tf.x, tf.y)) return vec4(-1.0);\n  vec2 hit = o + tin * d;\n  float y = eye.y + tin * dir.y;\n  if (y < 0.0 || y > 1.0) return vec4(-1.0);\n  // the face first entered: z = 0 is the outgoing face, x = 0 the incoming one, the others are hidden\n  if (tn.y >= tn.x) {\n    if (d.y <= 0.0) return vec4(-1.0);\n    return vec4(tin, hit.x / w, y, 0.0);\n  }\n  if (d.x <= 0.0) return vec4(-1.0);\n  return vec4(tin, 1.0 - hit.y / w, y, 1.0);\n}\n\nvec4 transition(vec2 uv) {\n  float w = ratio;\n  // the turn starts and ends softly\n  float turn = progress * progress * (3.0 - 2.0 * progress);\n  float a = 0.5 * PI * turn;\n  float c = cos(a), s = sin(a);\n  if (progress >= 1.0) { c = 0.0; s = 1.0; }\n  // 0 at both ends, for exact images and hard edges there\n  float motion = sin(PI * clamp(progress, 0.0, 1.0));\n  float zoom = 1.0 + max(unzoom, 0.0) * motion;\n\n  // the front of the box is the screen: the camera keeps it framed, pulling back mid-turn\n  float dist = 0.8 * max(w, 1.0) / clamp(persp, 0.01, 1.0);\n  vec3 eye = vec3(0.5 * w, 0.5, -dist);\n  vec2 sp = (uv - 0.5) * zoom + 0.5;\n  vec3 dir = vec3(sp.x * w, sp.y, 0.0) - eye;\n\n  // pixel footprint on the screen plane, for the anti-aliased edges\n  float px = EDGE * zoom * min(10.0 * motion, 1.0);\n  float shade0 = 1.0 - shading * (1.0 - c);\n  float shade1 = 1.0 - shading * (1.0 - s);\n\n  // the box in front, premultiplied\n  vec4 front = vec4(0.0);\n  vec4 b = hitBox(eye, dir, w, c, s);\n  if (b.x > 0.0) {\n    vec4 img = b.w < 0.5 ? getFromColor(vec2(b.y, b.z)) : getToColor(vec2(b.y, b.z));\n    float m = 1.0;\n    if (px > 0.0) {\n      // the silhouette: top, bottom and the outer vertical edge of the face, seen foreshortened\n      float e = px * b.x;\n      vec3 n = b.w < 0.5 ? vec3(s, 0.0, -c) : vec3(-c, 0.0, -s);\n      float fore = max(abs(dot(n, normalize(dir))), 0.05);\n      float edge = b.w < 0.5 ? 1.0 - b.y : b.y;\n      m = clamp(min(b.z, 1.0 - b.z) / e, 0.0, 1.0)\n        * clamp(edge * w * fore / e, 0.0, 1.0);\n    }\n    // where the box covers the pixel, nothing behind it shows: the exact image at both ends\n    if (m >= 1.0 && img.a >= 1.0) {\n      return vec4(img.rgb * (b.w < 0.5 ? shade0 : shade1), img.a);\n    }\n    front = vec4(img.rgb * (b.w < 0.5 ? shade0 : shade1) * img.a, img.a) * m;\n  }\n\n  // the floor, h below the box, premultiplied; it fades in and out with the motion\n  vec4 ground = vec4(0.0);\n  float h = 0.005 * max(floating, 0.0);\n  if (dir.y < 0.0 && motion > 0.0) {\n    float tf = -(eye.y + h) / dir.y;\n    vec3 f = eye + tf * dir;\n    // the reflection: the same ray mirrored by the floor, fading with the height on the box\n    vec3 meye = vec3(eye.x, -2.0 * h - eye.y, eye.z);\n    vec3 mdir = vec3(dir.x, -dir.y, dir.z);\n    vec4 r = hitBox(meye, mdir, w, c, s);\n    if (r.x > 0.0) {\n      vec4 img = r.w < 0.5 ? getFromColor(vec2(r.y, r.z)) : getToColor(vec2(r.y, r.z));\n      float k = clamp(reflection, 0.0, 1.0) * (1.0 - r.z) * (1.0 - r.z);\n      ground = vec4(img.rgb * (r.w < 0.5 ? shade0 : shade1) * img.a, img.a) * k;\n    }\n    // the contact shadow around the box, softer as it floats higher\n    vec2 q = f.xz - vec2(0.5 * w);\n    vec2 l = vec2(q.x * c + q.y * s, -q.x * s + q.y * c);\n    float soft = 0.03 + 1.5 * h;\n    float sh = shading * 0.7 * exp(-length(max(abs(l) - vec2(0.5 * w), 0.0)) / soft);\n    // only as opaque as the bottom of the nearest face\n    vec2 bl = l + vec2(0.5 * w);\n    sh *= l.y < l.x\n      ? getFromColor(vec2(clamp(bl.x / w, 0.0, 1.0), 0.0)).a\n      : getToColor(vec2(clamp(1.0 - bl.y / w, 0.0, 1.0), 0.0)).a;\n    ground = ground * (1.0 - sh) + vec4(0.0, 0.0, 0.0, sh);\n    ground *= min(6.0 * motion, 1.0);\n  }\n\n  vec4 color = front + ground * (1.0 - front.a);\n  return color.a > 0.0 ? vec4(color.rgb / color.a, color.a) : vec4(0.0);\n}\n",
    "params": {
      "persp": {
        "type": "float",
        "default": 0.7
      },
      "unzoom": {
        "type": "float",
        "default": 0.3
      },
      "reflection": {
        "type": "float",
        "default": 0.4
      },
      "floating": {
        "type": "float",
        "default": 3
      },
      "shading": {
        "type": "float",
        "default": 0.5
      }
    }
  },
  {
    "name": "DirectionalWarp",
    "glsl": "// Author: pschroen\n// License: MIT\n// Description: A diagonal wipe with a warped, smeared edge\n// Tags: wipe, warp, directional\n\n// @param Softness of the edge\nuniform float smoothness; // = 0.1\n// @param Direction of the wipe\nuniform vec2 direction; // = vec2(-1.0, 1.0)\n\nconst vec2 center = vec2(0.5, 0.5);\n\nvec4 transition (vec2 uv) {\n  vec2 v = normalize(direction);\n  v /= abs(v.x) + abs(v.y);\n  float d = v.x * center.x + v.y * center.y;\n  float m = 1.0 - smoothstep(-smoothness, 0.0, v.x * uv.x + v.y * uv.y - (d - 0.5 + progress * (1.0 + smoothness)));\n  return mix(getFromColor((uv - 0.5) * (1.0 - m) + 0.5), getToColor((uv - 0.5) * m + 0.5), m);\n}\n",
    "params": {
      "smoothness": {
        "type": "float",
        "default": 0.1
      },
      "direction": {
        "type": "vec2",
        "default": [
          -1,
          1
        ]
      }
    }
  },
  {
    "name": "DirectionalWipe",
    "glsl": "// Author: gre\n// License: MIT\n// Description: A straight wipe in any direction, diagonal and soft-edged by default; a smoothness of 0 gives a hard edge\n// Tags: wipe, directional\n\n// @param Direction of the wipe\nuniform vec2 direction; // = vec2(1.0, -1.0)\n// @param Softness of the edge\nuniform float smoothness; // = 0.5\n \nconst vec2 center = vec2(0.5, 0.5);\n \nvec4 transition (vec2 uv) {\n  vec2 v = normalize(direction);\n  v /= abs(v.x)+abs(v.y);\n  float d = v.x * center.x + v.y * center.y;\n  float m =\n    (1.0-step(progress, 0.0)) * // there is something wrong with our formula that makes m not equals 0.0 with progress is 0.0\n    (1.0 - smoothstep(-smoothness, 0.0, v.x * uv.x + v.y * uv.y - (d-0.5+progress*(1.+smoothness))));\n  return mix(getFromColor(uv), getToColor(uv), m);\n}\n",
    "params": {
      "direction": {
        "type": "vec2",
        "default": [
          1,
          -1
        ]
      },
      "smoothness": {
        "type": "float",
        "default": 0.5
      }
    }
  },
  {
    "name": "Doorway",
    "glsl": "// Author: gre\n// License: MIT\n// Description: The outgoing image opens like double doors swinging toward the viewer, as the incoming one comes forward from the dark room behind, with a floor reflection\n// Tags: doors, 3d, reflection\n\n// @range(0, 1) Strength of the floor reflection under the incoming image\nuniform float reflection; // = 0.4\n// @range(0, 1) Amount of perspective on the swinging doors\nuniform float perspective; // = 0.4\n// @range(1, 10) How far back the incoming image starts (1: no distance)\nuniform float depth; // = 3\n\nconst float PI = 3.141592653589793;\n\n// cast the view ray of screen point x (aspect units, the frame is 0..w) onto a leaf of\n// width w/2 hinged on the left edge and turned toward the viewer by angle a.\n// The eye is at (w/2, 0.5, -eye) and the frame at z = 0; returns (t, distance along the leaf)\n// where t scales the ray so that t = 1 is the frame plane\nvec2 leafHit (float x, float w, float eye, float a) {\n  float c = cos(a), s = sin(a);\n  float t = (eye * c - 0.5 * w * s) / (s * (x - 0.5 * w) + eye * c);\n  vec2 hit = vec2(0.5 * w + t * (x - 0.5 * w), eye * (t - 1.0));\n  return vec2(t, hit.x * c - hit.y * s);\n}\n\n// screen x of a point (x, z) seen from the eye\nfloat project (vec2 p, float w, float eye) {\n  return 0.5 * w + (p.x - 0.5 * w) * eye / (eye + p.y);\n}\n\nfloat easeInOut (float t) {\n  return t < 0.5 ? 4.0 * t * t * t : 1.0 - 4.0 * (1.0 - t) * (1.0 - t) * (1.0 - t);\n}\n\n// the room behind: the incoming image coming forward, and its reflection on the floor\nvec4 room (vec2 uv, float x, float edgeL, float edgeR, float close, float dolly) {\n  float size = mix(max(depth, 1.0), 1.0, dolly);\n  vec2 p = (uv - 0.5) * size + 0.5;\n  // soft border while it is far, exactly sharp once it fills the frame\n  float soft = 0.004 * (size - 1.0) + 1e-6;\n  vec2 m = smoothstep(-soft, soft, p) * smoothstep(-soft, soft, 1.0 - p);\n  vec4 c = getToColor(clamp(p, 0.0, 1.0)) * (m.x * m.y);\n  if (p.y < 0.0) {\n    vec2 r = vec2(p.x, -1.2 * p.y - 0.02);\n    float f = reflection * (1.0 - r.y) * m.x * smoothstep(0.0, 0.01, r.y);\n    c += getToColor(clamp(r, 0.0, 1.0)) * f * (1.0 - m.y);\n  }\n  // the lit room spills its light through the opening, and the leaves cast soft shadows\n  // along their edges; both settle as the doors open\n  float wl = 0.03 + 0.12 * close;\n  float shadow = (1.0 - smoothstep(0.0, wl, x - edgeL)) + (1.0 - smoothstep(0.0, wl, edgeR - x));\n  float light = (1.0 + 0.6 * close * close) * (1.0 - 0.7 * close * min(shadow, 1.0));\n  return vec4(min(c.rgb * light, vec3(c.a)), c.a);\n}\n\nvec4 transition (vec2 uv) {\n  float w = ratio;\n  float x = uv.x * w;\n  // camera distance: the leaves always stay in front of it\n  float eye = max(w, 1.0) * (0.5 + 0.2 / max(perspective, 0.01));\n  // the leaves swing until their free edges have just left the frame\n  float swing = progress * progress * (3.0 - 2.0 * progress);\n  float a = min(atan(2.0 * eye / w) + 0.1, 0.5 * PI) * swing;\n  float dolly = mix(easeInOut(progress), progress, 0.3);\n  // the free edge of the left leaf, front and back of its thickness, as (x, z)\n  float hw = 0.5 * w;\n  vec2 front = hw * vec2(cos(a), -sin(a));\n  float thick = 0.02 * w * (1.0 - smoothstep(0.8, 1.0, swing));\n  float edgeL = project(front, w, eye);\n  float backL = project(front + thick * vec2(sin(a), cos(a)), w, eye);\n  float close = 1.0 - swing;\n  vec4 back = room(uv, x, backL, w - backL, close, dolly);\n  // the leaf on this side of the frame (each one stays in its own half)\n  bool left = x < hw;\n  float lx = left ? x : w - x;\n  vec2 hit = leafHit(lx, w, eye, a);\n  float s = clamp(hit.y, 0.0, hw);\n  // the ray meets the leaf nearer to the eye, where it looks bigger\n  float v = 0.5 + (uv.y - 0.5) * hit.x;\n  vec4 leaf = getFromColor(clamp(vec2(left ? s / w : 1.0 - s / w, v), 0.0, 1.0));\n  // turned away from the light, and darker toward the free edge as the opening deepens\n  leaf.rgb *= 1.0 - 0.5 * (1.0 - cos(a)) - 0.25 * sin(a) * (s / hw);\n  // the edge of the leaf catches the light coming from the room\n  vec4 side = getFromColor(clamp(vec2(left ? 0.499 : 0.501, v), 0.0, 1.0));\n  side.rgb = min(side.rgb * 1.5, vec3(side.a));\n  // sharp at both ends, so that nothing of the doors is left at the start and the end\n  float aa = 0.003 * min(1.0, 20.0 * min(a, close)) + 1e-6;\n  vec4 c = mix(back, side, smoothstep(-aa, aa, backL - lx));\n  return mix(c, leaf, smoothstep(-aa, aa, edgeL - lx));\n}\n",
    "params": {
      "reflection": {
        "type": "float",
        "default": 0.4
      },
      "perspective": {
        "type": "float",
        "default": 0.4
      },
      "depth": {
        "type": "float",
        "default": 3
      }
    }
  },
  {
    "name": "DreamyZoom",
    "glsl": "// Author: Zeh Fernando\n// License: MIT\n// Description: Zooms and rotates into a bright flash, then out to the incoming image\n// Tags: zoom, rotate, flash\n\n// Definitions --------\n#define DEG2RAD 0.03926990816987241548078304229099 // 1/180*PI\n\n\n// Transition parameters --------\n\n// In degrees\nuniform float rotation; // = 6\n\n// Multiplier\nuniform float scale; // = 1.2\n\n\n// The code proper --------\n\nvec4 transition(vec2 uv) {\n  // Massage parameters\n  float phase = progress < 0.5 ? progress * 2.0 : (progress - 0.5) * 2.0;\n  float angleOffset = progress < 0.5 ? mix(0.0, rotation * DEG2RAD, phase) : mix(-rotation * DEG2RAD, 0.0, phase);\n  float newScale = progress < 0.5 ? mix(1.0, scale, phase) : mix(scale, 1.0, phase);\n  \n  vec2 center = vec2(0, 0);\n\n  // Calculate the source point\n  vec2 assumedCenter = vec2(0.5, 0.5);\n  vec2 p = (uv.xy - vec2(0.5, 0.5)) / newScale * vec2(ratio, 1.0);\n\n  // This can probably be optimized (with distance())\n  float angle = atan(p.y, p.x) + angleOffset;\n  float dist = distance(center, p);\n  p.x = cos(angle) * dist / ratio + 0.5;\n  p.y = sin(angle) * dist + 0.5;\n  vec4 c = progress < 0.5 ? getFromColor(p) : getToColor(p);\n\n  // Finally, apply the color\n  // The flash lights up the image, not the transparent areas around it.\n  return vec4(c.rgb + (progress < 0.5 ? mix(0.0, 1.0, phase) : mix(1.0, 0.0, phase)), c.a);\n}\n",
    "params": {
      "rotation": {
        "type": "float",
        "default": 6
      },
      "scale": {
        "type": "float",
        "default": 1.2
      }
    }
  },
  {
    "name": "FadeColor",
    "glsl": "// Author: gre\n// License: MIT\n// Description: A fade through a solid color, black by default\n// Tags: fade, color\n// @color Color to fade through\nuniform vec4 color; // = vec4(0.0, 0.0, 0.0, 1.0)\n// @range(0, 1) How long the color shows in the middle\nuniform float colorPhase; // = 0.4 ; // if 0.0, there is no black phase, if 0.9, the black phase is very important\nvec4 transition (vec2 uv) {\n  return mix(\n    mix(color, getFromColor(uv), smoothstep(1.0-colorPhase, 0.0, progress)),\n    mix(color, getToColor(uv), smoothstep(    colorPhase, 1.0, progress)),\n    progress);\n}\n",
    "params": {
      "color": {
        "type": "vec4",
        "default": [
          0,
          0,
          0,
          1
        ]
      },
      "colorPhase": {
        "type": "float",
        "default": 0.4
      }
    }
  },
  {
    "name": "GlitchMemories",
    "glsl": "// Author: Gunnar Roth\n// based on work from natewave\n// License: MIT\n// Description: A crossfade with glitchy, color-shifted blocks\n// Tags: glitch, chromatic, blend\nvec4 transition(vec2 p) {\n  vec2 block = floor(p.xy / vec2(16));\n  vec2 uv_noise = block / vec2(64);\n  uv_noise += floor(vec2(progress) * vec2(1200.0, 3500.0)) / vec2(64);\n  vec2 dist = progress > 0.0 ? (fract(uv_noise) - 0.5) * 0.3 *(1.0 -progress) : vec2(0.0);\n  vec2 red = p + dist * 0.2;\n  vec2 green = p + dist * .3;\n  vec2 blue = p + dist * .5;\n\n  vec4 center = mix(getFromColor(green), getToColor(green), progress);\n  return vec4(mix(getFromColor(red), getToColor(red), progress).r, center.g, mix(getFromColor(blue), getToColor(blue), progress).b, center.a);\n}\n\n",
    "params": {}
  },
  {
    "name": "InvertedPageCurl",
    "glsl": "// Author: Hewlett-Packard\n// License: BSD 3 Clause\n// Description: The outgoing image curls away like a page, revealing the incoming one\n// Tags: page, curl, 3d\n// Adapted by Sergey Kosarevsky from:\n// http://rectalogic.github.io/webvfx/examples_2transition-shader-pagecurl_8html-example.html\n\n/*\nCopyright (c) 2010 Hewlett-Packard Development Company, L.P. All rights reserved.\n\nRedistribution and use in source and binary forms, with or without\nmodification, are permitted provided that the following conditions are\nmet:\n\n   * Redistributions of source code must retain the above copyright\n     notice, this list of conditions and the following disclaimer.\n   * Redistributions in binary form must reproduce the above\n     copyright notice, this list of conditions and the following disclaimer\n     in the documentation and/or other materials provided with the\n     distribution.\n   * Neither the name of Hewlett-Packard nor the names of its\n     contributors may be used to endorse or promote products derived from\n     this software without specific prior written permission.\n\nTHIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS\n\"AS IS\" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT\nLIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR\nA PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT\nOWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,\nSPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT\nLIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,\nDATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY\nTHEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT\n(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE\nOF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.\nin vec2 texCoord;\n*/\n\nconst float MIN_AMOUNT = -0.16;\nconst float MAX_AMOUNT = 1.5;\n\nconst float PI = 3.141592653589793;\n\nconst float scale = 512.0;\nconst float sharpness = 3.0;\n\nconst float cylinderRadius = 1.0 / PI / 2.0;\n\n// These depend on the progress uniform and must be computed per-fragment.\n// Global initializers with uniforms are invalid in GLSL ES and fail on Mesa.\nfloat amount;\nfloat cylinderCenter;\nfloat cylinderAngle;\n\nvec3 hitPoint(float hitAngle, float yc, vec3 point, mat3 rrotation)\n{\n        float hitPoint = hitAngle / (2.0 * PI);\n        point.y = hitPoint;\n        return rrotation * point;\n}\n\nvec4 antiAlias(vec4 color1, vec4 color2, float distanc)\n{\n        distanc *= scale;\n        if (distanc < 0.0) return color2;\n        if (distanc > 2.0) return color1;\n        float dd = pow(1.0 - distanc / 2.0, sharpness);\n        return ((color2 - color1) * dd) + color1;\n}\n\nfloat distanceToEdge(vec3 point)\n{\n        float dx = abs(point.x > 0.5 ? 1.0 - point.x : point.x);\n        float dy = abs(point.y > 0.5 ? 1.0 - point.y : point.y);\n        if (point.x < 0.0) dx = -point.x;\n        if (point.x > 1.0) dx = point.x - 1.0;\n        if (point.y < 0.0) dy = -point.y;\n        if (point.y > 1.0) dy = point.y - 1.0;\n        if ((point.x < 0.0 || point.x > 1.0) && (point.y < 0.0 || point.y > 1.0)) return sqrt(dx * dx + dy * dy);\n        return min(dx, dy);\n}\n\nvec4 seeThrough(float yc, vec2 p, mat3 rotation, mat3 rrotation)\n{\n        float hitAngle = PI - (acos(clamp(yc / cylinderRadius, -1.0, 1.0)) - cylinderAngle);\n        vec3 point = hitPoint(hitAngle, yc, rotation * vec3(p, 1.0), rrotation);\n        if (yc <= 0.0 && (point.x < 0.0 || point.y < 0.0 || point.x > 1.0 || point.y > 1.0))\n        {\n            return getToColor(p);\n        }\n\n        if (yc > 0.0) return getFromColor(p);\n\n        vec4 color = getFromColor(point.xy);\n        vec4 tcolor = vec4(0.0);\n\n        return antiAlias(color, tcolor, distanceToEdge(point));\n}\n\nvec4 seeThroughWithShadow(float yc, vec2 p, vec3 point, mat3 rotation, mat3 rrotation)\n{\n        float shadow = distanceToEdge(point) * 30.0;\n        shadow = (1.0 - shadow) / 3.0;\n\n        if (shadow < 0.0) shadow = 0.0; else shadow *= amount;\n\n        vec4 shadowColor = seeThrough(yc, p, rotation, rrotation);\n        shadowColor.r -= shadow;\n        shadowColor.g -= shadow;\n        shadowColor.b -= shadow;\n\n        return shadowColor;\n}\n\nvec4 backside(float yc, vec3 point)\n{\n        vec4 color = getFromColor(point.xy);\n        float gray = (color.r + color.b + color.g) / 15.0;\n        gray += (8.0 / 10.0) * (pow(max(0.0, 1.0 - abs(yc / cylinderRadius)), 2.0 / 10.0) / 2.0 + (5.0 / 10.0));\n        color.rgb = vec3(gray);\n        return color;\n}\n\nvec4 behindSurface(vec2 p, float yc, vec3 point, mat3 rrotation)\n{\n        float safeAmount = amount >= 0.0 ? max(amount, 1e-4) : min(amount, -1e-4);\n        float shado = (1.0 - ((-cylinderRadius - yc) / safeAmount * 7.0)) / 6.0;\n        shado *= 1.0 - abs(point.x - 0.5);\n\n        yc = (-cylinderRadius - cylinderRadius - yc);\n\n        float hitAngle = (acos(clamp(yc / cylinderRadius, -1.0, 1.0)) + cylinderAngle) - PI;\n        point = hitPoint(hitAngle, yc, point, rrotation);\n\n        if (yc < 0.0 && point.x >= 0.0 && point.y >= 0.0 && point.x <= 1.0 && point.y <= 1.0 && (hitAngle < PI || amount > 0.5))\n        {\n                float dx = point.x - 0.5;\n                float dy = point.y - 0.5;\n                shado = 1.0 - (sqrt(dx * dx + dy * dy) / (71.0 / 100.0));\n                float nyc = -yc / cylinderRadius;\n                shado *= nyc * nyc * nyc;\n                shado *= 0.5;\n        }\n        else\n        {\n                shado = 0.0;\n        }\n        vec4 to = getToColor(p);\n        return vec4(to.rgb - shado, to.a);\n}\n\nvec4 transition(vec2 p) {\n  amount = progress * (MAX_AMOUNT - MIN_AMOUNT) + MIN_AMOUNT;\n  cylinderCenter = amount;\n  cylinderAngle = 2.0 * PI * amount;\n\n  const float angle = 100.0 * PI / 180.0;\n        float c = cos(-angle);\n        float s = sin(-angle);\n\n        mat3 rotation = mat3( c, s, 0,\n                                                                -s, c, 0,\n                                                                -0.801, 0.8900, 1\n                                                                );\n        c = cos(angle);\n        s = sin(angle);\n\n        mat3 rrotation = mat3(\tc, s, 0,\n                                                                        -s, c, 0,\n                                                                        0.98500, 0.985, 1\n                                                                );\n\n        vec3 point = rotation * vec3(p, 1.0);\n\n        float yc = point.y - cylinderCenter;\n\n        if (yc < -cylinderRadius)\n        {\n                // Behind surface\n                return behindSurface(p,yc, point, rrotation);\n        }\n\n        if (yc > cylinderRadius)\n        {\n                // Flat surface\n                return getFromColor(p);\n        }\n\n        float hitAngle = (acos(clamp(yc / cylinderRadius, -1.0, 1.0)) + cylinderAngle) - PI;\n\n        float hitAngleMod = mod(hitAngle, 2.0 * PI);\n        if ((hitAngleMod > PI && amount < 0.5) || (hitAngleMod > PI/2.0 && amount < 0.0))\n        {\n                return seeThrough(yc, p, rotation, rrotation);\n        }\n\n        point = hitPoint(hitAngle, yc, point, rrotation);\n\n        if (point.x < 0.0 || point.y < 0.0 || point.x > 1.0 || point.y > 1.0)\n        {\n                return seeThroughWithShadow(yc, p, point, rotation, rrotation);\n        }\n\n        vec4 color = backside(yc, point);\n\n        vec4 otherColor;\n        if (yc < 0.0)\n        {\n                float dx2 = point.x - 0.5;\n                float dy2 = point.y - 0.5;\n                float shado = 1.0 - (sqrt(dx2 * dx2 + dy2 * dy2) / 0.71);\n                float nyc2 = -yc / cylinderRadius;\n                shado *= nyc2 * nyc2 * nyc2;\n                shado *= 0.5;\n                otherColor = vec4(0.0, 0.0, 0.0, shado * getToColor(p).a); // a shadow on the incoming image\n        }\n        else\n        {\n                otherColor = getFromColor(p);\n        }\n\n        color = antiAlias(color, otherColor, cylinderRadius - abs(yc));\n\n        vec4 cl = seeThroughWithShadow(yc, p, point, rotation, rrotation);\n        float dist = distanceToEdge(point);\n\n        return antiAlias(color, cl, dist);\n}\n",
    "params": {}
  },
  {
    "name": "Mosaic",
    "glsl": "// License: MIT\n// Author: Xaychru\n// Description: The view pans across a mosaic of rotated tiles from both images and settles on the incoming one\n// Tags: mosaic, tiles, zoom\n// ported by gre from https://gist.github.com/Xaychru/130bb7b7affedbda9df5\n\n#define PI 3.14159265358979323\n#define POW2(X) X*X\n#define POW3(X) X*X*X\nuniform int endx; // = 2\nuniform int endy; // = -1\n\nfloat Rand(vec2 v) {\n  return fract(sin(dot(v.xy ,vec2(12.9898,78.233))) * 43758.5453);\n}\nvec2 Rotate(vec2 v, float a) {\n  mat2 rm = mat2(cos(a), -sin(a),\n                 sin(a), cos(a));\n  return rm*v;\n}\nfloat CosInterpolation(float x) {\n  return -cos(x*PI)/2.+.5;\n}\nvec4 transition(vec2 uv) {\n  vec2 p = uv.xy / vec2(1.0).xy - .5;\n  vec2 rp = p;\n  float rpr = (progress*2.-1.);\n  float z = -(rpr*rpr*2.) + 3.;\n  float az = abs(z);\n  rp *= az;\n  rp += mix(vec2(.5, .5), vec2(float(endx) + .5, float(endy) + .5), POW2(CosInterpolation(progress)));\n  vec2 mrp = mod(rp, 1.);\n  vec2 crp = rp;\n  bool onEnd = int(floor(crp.x))==endx&&int(floor(crp.y))==endy;\n  if(!onEnd) {\n    float ang = float(int(Rand(floor(crp))*4.))*.5*PI;\n    mrp = vec2(.5) + Rotate(mrp-vec2(.5), ang);\n  }\n  if(onEnd || Rand(floor(crp))>.5) {\n    return getToColor(mrp);\n  } else {\n    return getFromColor(mrp);\n  }\n}\n",
    "params": {
      "endx": {
        "type": "int",
        "default": 2
      },
      "endy": {
        "type": "int",
        "default": -1
      }
    }
  },
  {
    "name": "PaperFold",
    "glsl": "// Author: gre\n// License: MIT\n// Description: The outgoing image is a sheet of paper that folds in half in 3D along a vertical crease, then in half again along a horizontal one, its lit and shaded faces turning to show the back of the paper, and the small folded packet flies off the frame, leaving its shadow on the incoming image underneath\n// Tags: paper, fold, 3d, shadow\n\n// @param Direction the folded packet flies off toward\nuniform vec2 direction; // = vec2(1.0, 0.5)\n// @range(0, 1) How much the sheet tilts and recedes while it folds, so that the folds are seen in 3D\nuniform float tilt; // = 0.6\n// @range(0, 1) How much the faces darken as they turn away from the light, and the shadows they cast\nuniform float shading; // = 0.6\n// @color Color of the back of the paper, through which the print faintly shows\nuniform vec4 paper; // = vec4(0.95, 0.94, 0.9, 1.0)\n\nconst float PI = 3.141592653589793;\n// width of the anti-aliased edges, as a part of the frame's height\nconst float EDGE = 0.0015;\n// how much the print shows through the back of the paper\nconst float SHOW = 0.1;\n// width of the shaded crease, in frame heights\nconst float CREASE = 0.02;\n// direction of the light, from the top left and the front\nconst vec3 LIGHT = vec3(-0.3995, 0.4494, 0.799);\n\nvec4 front(vec2 st) {\n  return getFromColor(st / vec2(ratio, 1.0));\n}\n\nvec4 back(vec2 st) {\n  vec4 c = front(st);\n  return vec4(mix(paper.rgb, c.rgb, SHOW), c.a * paper.a);\n}\n\n// the face of the packet's top layer: the image itself during the first fold, then the back\n// of the right half, laid mirrored over the left half\nvec4 topFace(vec2 st, bool second) {\n  return second ? back(vec2(ratio - st.x, st.y)) : front(st);\n}\n\n// distance inside the rectangle [0, h] x [0, k] (negative outside)\nfloat inside(vec2 p, float h, float k) {\n  return min(min(p.x, h - p.x), min(p.y, k - p.y));\n}\n\n// The sheet in its own frame: a flat part [0, h] x [0, k] lying at z = 0 and a flap of the same\n// size hinged on its edge x = h, turned toward the viewer so that it lies along `along`, with the\n// normal n. During the second fold, x and y are swapped so that the crease is always along y.\n// Where the ray o + t * v meets the flap's plane: (t, distance from the hinge, y), t < 0 if never.\nvec3 hitFlap(vec3 o, vec3 v, float h, vec3 n, vec3 along) {\n  float den = dot(n, v);\n  if (abs(den) < 1e-5) return vec3(-1.0, 0.0, 0.0);\n  vec3 hinge = vec3(h, 0.0, 0.0);\n  float t = dot(n, hinge - o) / den;\n  vec3 q = o + t * v;\n  return vec3(t, dot(q - hinge, along), q.y);\n}\n\n// how much the point q is shaded, lit by l: by the flap, and by the flat part once it lifts\n// above the incoming image\nfloat shadowAt(vec3 q, vec3 l, float h, float k, vec3 n, vec3 along) {\n  float sh = 0.0;\n  if (q.z < -1e-4) {\n    float soft = 0.004 - 0.4 * q.z;\n    sh = smoothstep(-soft, soft, inside(q.xy - q.z / l.z * l.xy, h, k));\n  }\n  vec3 hit = hitFlap(q, l, h, n, along);\n  if (hit.x > 0.0) {\n    float height = hit.x * l.z;\n    float soft = 0.004 + 0.3 * height;\n    // the flap's shadow appears as it lifts and vanishes as it lands\n    sh = max(sh, min(4.0 * n.x * n.x, 1.0) * smoothstep(-soft, soft, inside(hit.yz, h, k)) / (1.0 + 3.0 * height));\n  }\n  return sh;\n}\n\n// a vector of the frame into the frame of the sheet, turned by yaw (around y), pitch (around x)\n// and spin (around z), each given as (cos, sin)\nvec3 toSheet(vec3 v, vec2 yaw, vec2 pitch, vec2 spin) {\n  v = vec3(yaw.x * v.x + yaw.y * v.z, v.y, yaw.x * v.z - yaw.y * v.x);\n  v = vec3(v.x, pitch.x * v.y + pitch.y * v.z, pitch.x * v.z - pitch.y * v.y);\n  return vec3(spin.x * v.x + spin.y * v.y, spin.x * v.y - spin.y * v.x, v.z);\n}\n\nvec4 transition(vec2 uv) {\n  float w = ratio;\n  float shade = clamp(shading, 0.0, 1.0);\n  // the two folds, one right after the other, then the flight of the packet\n  float s = 2.0 * smoothstep(0.0, 0.62, progress);\n  bool second = s > 1.0;\n  float x = second ? s - 1.0 : s;\n  float a = PI * mix(x, x * x * (3.0 - 2.0 * x), 0.6);\n  float f = clamp((progress - 0.5) / 0.47, 0.0, 1.0);\n\n  // the sheet tilts and recedes while it folds, so that the folds are seen in 3D, and lies flat\n  // again as the packet flies off\n  float turn = clamp(tilt, 0.0, 1.0) * (smoothstep(0.0, 0.25, progress) - smoothstep(0.4, 0.8, progress));\n  vec2 yaw = vec2(cos(0.45 * turn), sin(0.45 * turn));\n  vec2 pitch = vec2(cos(0.55 * turn), -sin(0.55 * turn));\n  float dist = 2.5 * max(w, 1.0);\n  float recede = dist * 0.35 * turn;\n\n  vec2 dir = length(direction) > 0.0 ? normalize(direction) : vec2(1.0, 0.0);\n  // the point of the sheet held in the middle of the frame slides to the middle of the packet\n  vec2 c = vec2(0.5 * w - 0.25 * w * min(s, 1.0), 0.5 - 0.25 * max(s - 1.0, 0.0));\n  // far enough for the packet and its shadow to leave the frame\n  float reach = 0.5 * (abs(dir.x) * w + abs(dir.y)) + length(vec2(0.25 * w, 0.25)) + 0.4;\n  float lift = 0.3 * smoothstep(0.0, 0.5, f);\n  float turned = (dir.x < 0.0 ? 0.7 : -0.7) * f * f;\n  vec2 spin = vec2(cos(turned), sin(turned));\n\n  // the eye, the ray toward the point of the frame and the light, in the frame of the sheet,\n  // where the sheet lies on the plane z = 0 and the incoming image on z = -lift\n  vec3 center = vec3(vec2(0.5 * w, 0.5) + dir * reach * f * f, -recede);\n  vec3 eye = vec3(0.5 * w, 0.5, dist);\n  vec3 e = toSheet(eye - center, yaw, pitch, spin) + vec3(c, 0.0);\n  vec3 d = toSheet(vec3(uv.x * w, uv.y, 0.0) - eye, yaw, pitch, spin);\n  vec3 l = toSheet(LIGHT, yaw, pitch, spin);\n  if (second) {\n    e.xy = e.yx;\n    d.xy = d.yx;\n    l.xy = l.yx;\n  }\n  float h = second ? 0.5 : 0.5 * w;\n  float k = second ? 0.5 * w : 1.0;\n  float creased = sin(a);\n  vec3 n = vec3(-creased, 0.0, cos(a));\n  vec3 along = vec3(cos(a), 0.0, creased);\n\n  vec4 col = getToColor(uv);\n  if (d.z < 0.0) {\n    vec3 g = e + d * (e.z + lift) / -d.z;\n    // the shadow fades as the packet flies higher\n    col.rgb *= 1.0 - 0.7 * shade * (1.0 - f * f) * shadowAt(g, l, h, k, n, along);\n  }\n\n  // the flat part\n  float t = d.z < 0.0 ? e.z / -d.z : -1.0;\n  vec3 p = e + t * d;\n  float m = clamp(inside(p.xy, h, k) / (EDGE * t) + 1.0, 0.0, 1.0);\n  if (t > 0.0 && m > 0.0) {\n    vec4 img = topFace(second ? p.yx : p.xy, second);\n    float sh = shadowAt(p, l, h, k, n, along);\n    img.rgb *= (1.0 - 0.7 * shade * sh) * (1.0 - 0.5 * shade * creased * exp(-abs(h - p.x) / CREASE));\n    col = mix(col, img, m);\n  }\n\n  // the flap\n  vec3 hit = hitFlap(e, d, h, n, along);\n  if (hit.x > 0.0) {\n    float r = hit.y;\n    // edges seen at a grazing angle are narrower on screen\n    float dr = dot(along, normalize(d));\n    float fore = sqrt(max(1.0 - dr * dr, 0.0025));\n    float mf = clamp(min(min(r, h - r) * fore, min(hit.z, k - hit.z)) / (EDGE * hit.x) + 1.0, 0.0, 1.0);\n    if (mf > 0.0) {\n      bool up = dot(n, e - vec3(h, 0.0, 0.0)) > 0.0;\n      vec2 st = vec2(h + r, hit.z);\n      if (second) st = st.yx;\n      vec4 img = up ? topFace(st, second) : back(st);\n      // lit by the light, relative to the sheet lying flat\n      float lit = dot(up ? n : -n, l) - l.z;\n      img.rgb *= max(1.0 + 0.6 * shade * lit, 0.0) * (1.0 - 0.5 * shade * creased * exp(-abs(r) / CREASE));\n      col = mix(col, img, mf);\n    }\n  }\n  return col;\n}\n",
    "params": {
      "direction": {
        "type": "vec2",
        "default": [
          1,
          0.5
        ]
      },
      "tilt": {
        "type": "float",
        "default": 0.6
      },
      "shading": {
        "type": "float",
        "default": 0.6
      },
      "paper": {
        "type": "vec4",
        "default": [
          0.95,
          0.94,
          0.9,
          1
        ]
      }
    }
  },
  {
    "name": "RadialWipe",
    "glsl": "// License: MIT\n// Author: Xaychru\n// Description: A radial wipe that sweeps around the center like a clock hand\n// Tags: wipe, radial, clock\n// ported by gre from https://gist.github.com/Xaychru/ce1d48f0ce00bb379750\n\nuniform float smoothness; // = 1.0\n\nconst float PI = 3.141592653589;\n\nvec4 transition(vec2 p) {\n  vec2 rp = p*2.-1.;\n  return mix(\n    getToColor(p),\n    getFromColor(p),\n    smoothstep(0., smoothness, atan(rp.y,rp.x) - (progress-.5) * PI * 2.5)\n  );\n}\n",
    "params": {
      "smoothness": {
        "type": "float",
        "default": 1
      }
    }
  },
  {
    "name": "Swirl",
    "glsl": "// License: MIT\n// Author: Sergey Kosarevsky\n// Description: The image twists into a round swirl around the center that peaks mid-way, where the outgoing image dissolves into the incoming one, then untwists\n// Tags: swirl, rotate, blend\n// ( http://www.linderdaum.com )\n// ported by gre from https://gist.github.com/corporateshark/cacfedb8cca0f5ce3f7c\n\n// @range(-3, 3) Turns of the swirl at its center at the peak (negative turns clockwise)\nuniform float strength; // = 1.0\n// @range(0.1, 2) Radius of the swirl, in frame heights\nuniform float radius; // = 0.9\n// Center of the swirl\nuniform vec2 center; // = vec2(0.5, 0.5)\n\nconst float PI = 3.141592653589793;\nconst float TAU = 6.283185307179586;\n// how much the swirl pulls the image toward its center at the peak\nconst float ZOOM = 0.12;\n// spread of the motion blur, as a fraction of the swirl's speed\nconst float BLUR = 0.05;\nconst int TAPS = 12;\n\n// fold the coordinates back into the frame, so the image stays filled without smearing its border\nvec2 mirrored(vec2 v) {\n  vec2 m = mod(v, 2.0);\n  return mix(m, 2.0 - m, step(1.0, m));\n}\n\nvec4 transition(vec2 uv) {\n  // the swirl eases in and out, and is exactly 0 at both ends\n  float s = sin(PI * progress);\n  float amount = s * s;\n  // its speed, used for the motion blur, also 0 at both ends\n  float speed = PI * sin(TAU * progress);\n  // the switch from the outgoing to the incoming image happens around the peak\n  float reveal = smoothstep(0.3, 0.7, progress);\n\n  // measured in frame heights, so the swirl is round\n  vec2 aspect = vec2(ratio, 1.0);\n  vec2 d = (uv - center) * aspect;\n  float x = clamp(length(d) / max(radius, 1e-3), 0.0, 1.0);\n  // the twist fades out smoothly toward the edge of the swirl\n  float falloff = (1.0 - x) * (1.0 - x);\n  float twist = strength * TAU * falloff;\n  float angle = twist * amount;\n  // capped so the blur taps never spread apart into visible streaks\n  float spread = clamp(twist * speed * BLUR, -1.2, 1.2);\n  // the swirl also slightly pulls the image toward its center\n  d *= 1.0 - ZOOM * amount * falloff;\n\n  vec4 col = vec4(0.0);\n  float total = 0.0;\n  for (int i = 0; i < TAPS; i++) {\n    float k = float(i) / float(TAPS - 1) - 0.5;\n    float w = 1.0 - abs(k);\n    float a = angle + spread * k;\n    float c = cos(a);\n    float sn = sin(a);\n    vec2 q = mirrored(center + vec2(c * d.x - sn * d.y, sn * d.x + c * d.y) / aspect);\n    col += mix(getFromColor(q), getToColor(q), reveal) * w;\n    total += w;\n  }\n  return col / total;\n}\n",
    "params": {
      "strength": {
        "type": "float",
        "default": 1
      },
      "radius": {
        "type": "float",
        "default": 0.9
      },
      "center": {
        "type": "vec2",
        "default": [
          0.5,
          0.5
        ]
      }
    }
  },
  {
    "name": "TangentMotionBlur",
    "glsl": "\n// License: MIT\n// Author: chenkai\n// Description: The outgoing image is flung away along a curve with motion blur\n// Tags: motion-blur, rotate, slide\n// ported from https://codertw.com/%E7%A8%8B%E5%BC%8F%E8%AA%9E%E8%A8%80/671116/\n\nfloat rand (vec2 co) {\n  return fract(sin(dot(co.xy ,vec2(12.9898,78.233))) * 43758.5453);\n}\n \n// motion blur for texture from\nvec4 motionBlurFrom(vec2 _st, vec2 speed) {\n    vec2 texCoord = _st.xy / vec2(1.0).xy;\n    // Premultiplied sums, so that transparent samples do not darken the blur\n    vec3 color = vec3(0.0);\n    float alpha = 0.0;\n    float total = 0.0;\n    float offset = rand(_st);\n    for (float t = 0.0; t <= 20.0; t++) {\n        float percent = (t + offset) / 20.0;\n        float weight = 4.0 * (percent - percent * percent);\n        vec2 newuv = texCoord + speed * percent;\n        newuv = fract(newuv);\n        vec4 c = getFromColor(newuv);\n        color += c.rgb * c.a * weight;\n        alpha += c.a * weight;\n        total += weight;\n    }\n    return vec4(color / max(alpha, 1e-5), alpha / total);\n}\n\n// motion blur for texture to\nvec4 motionBlurTo(vec2 _st, vec2 speed) {\n    vec2 texCoord = _st.xy / vec2(1.0).xy;\n    vec3 color = vec3(0.0);\n    float alpha = 0.0;\n    float total = 0.0;\n    float offset = rand(_st);\n    for (float t = 0.0; t <= 20.0; t++) {\n        float percent = (t + offset) / 20.0;\n        float weight = 4.0 * (percent - percent * percent);\n        vec2 newuv = texCoord + speed * percent;\n        newuv = fract(newuv);\n        vec4 c = getToColor(newuv);\n        color += c.rgb * c.a * weight;\n        alpha += c.a * weight;\n        total += weight;\n    }\n    return vec4(color / max(alpha, 1e-5), alpha / total);\n}\n\n\n// bezier in gpu\nfloat A(float aA1, float aA2) {\n    return 1.0 - 3.0 * aA2 + 3.0 * aA1;\n}\nfloat B(float aA1, float aA2) {\n    return 3.0 * aA2 - 6.0 * aA1;\n}\nfloat C(float aA1) {\n    return 3.0 * aA1;\n}\nfloat GetSlope(float aT, float aA1, float aA2) {\n    return 3.0 * A(aA1, aA2)*aT*aT + 2.0 * B(aA1, aA2) * aT + C(aA1);\n}\nfloat CalcBezier(float aT, float aA1, float aA2) {\n    return ((A(aA1, aA2)*aT + B(aA1, aA2))*aT + C(aA1))*aT;\n}\nfloat GetTForX(float aX, float mX1, float mX2) {\n    // iteration to solve\n    float aGuessT = aX;\n    for (int i = 0; i < 4; ++i) {\n        float currentSlope = GetSlope(aGuessT, mX1, mX2);\n        if (currentSlope == 0.0) return aGuessT;\n        float currentX = CalcBezier(aGuessT, mX1, mX2) - aX;\n        aGuessT -= currentX / currentSlope;\n    }\n    return aGuessT;\n}\nfloat KeySpline(float aX, float mX1, float mY1, float mX2, float mY2) {\n    if (mX1 == mY1 && mX2 == mY2) return aX; // linear\n    return CalcBezier(GetTForX(aX, mX1, mX2), mY1, mY2); // x to t, t to y\n}\n\n// norm distribution\nfloat normpdf(float x) {\n    float d = x - .5;\n    return exp(-20.*d*d);\n}\n\nvec2 rotateUv(vec2 uv, float angle, vec2 anchor, float zDirection) {\n    uv = uv - anchor; // anchor to origin\n    float s = sin(angle);\n\tfloat c = cos(angle);\n\tmat2 m = mat2(c, -s, s, c);\n    uv = m * uv;\n    uv += anchor; // anchor back\n    return uv;\n}\n\n\n\nvec4 transition (vec2 uv) {\n    \n    vec2 myst = uv;\n    float animationTime = progress; //getAnimationTime();\n    float easingTime = KeySpline(animationTime, .68,.01,.17,.98);\n    float blur = normpdf(easingTime);\n    float r = 0.;\n    float rotation = 180./180.*3.14159;\n    if (easingTime <= .5) {\n        r = rotation * easingTime;\n    } else {\n        r = -rotation + rotation * easingTime;\n    }\n\n    // rotation for current frame\n    vec2 mystCurrent = myst;\n    mystCurrent.y *= 1./ratio;\n    mystCurrent = rotateUv(mystCurrent, r, vec2(1., 0.), -1.);\n    mystCurrent.y *= ratio;\n    \n    // frame timeInterval by fps=30\n    float timeInterval = 0.0167*2.0;\n    if (easingTime <= .5) {\n        r = rotation * (easingTime+timeInterval);\n    } else {\n        r = -rotation + rotation * (easingTime+timeInterval);\n    }\n    \n    // rotation for next frame\n    vec2 mystNext = myst;\n    mystNext.y *= 1./ratio;\n    mystNext = rotateUv(mystNext, r, vec2(1., 0.), -1.);\n    mystNext.y *= ratio;\n    \n    // get speed at tagent direction\n    vec2 speed  = (mystNext - mystCurrent) / timeInterval * blur * 0.5;\n    if (easingTime <= .5) {\n        return motionBlurFrom(mystCurrent, speed);\n    } else {\n        return motionBlurTo(mystCurrent, speed);\n    }\n}\n\n",
    "params": {}
  },
  {
    "name": "WindowSlices",
    "glsl": "// Author: gre\n// License: MIT\n// Description: The incoming image appears through vertical slices that widen\n// Tags: slices, stripes, wipe\n\n// @param Number of slices\nuniform float count; // = 10.0\n// @param Softness of the slices' edges\nuniform float smoothness; // = 0.5\n\nvec4 transition (vec2 p) {\n  float pr = smoothstep(-smoothness, 0.0, p.x - progress * (1.0 + smoothness));\n  float s = step(pr, fract(count * p.x));\n  return mix(getFromColor(p), getToColor(p), s);\n}\n",
    "params": {
      "count": {
        "type": "float",
        "default": 10
      },
      "smoothness": {
        "type": "float",
        "default": 0.5
      }
    }
  },
  {
    "name": "ZoomInCircles",
    "glsl": "// License: MIT\n// Author: dycm8009\n// Description: Concentric rings of the outgoing image zoom at different speeds before revealing the incoming one\n// Tags: zoom, circle\n// ported by gre from https://gist.github.com/dycm8009/948e99b1800e81ad909a\n\nvec2 zoom(vec2 uv, float amount) {\n  return 0.5 + ((uv - 0.5) * amount);\t\n}\n\nvec4 transition(vec2 uv) {\n  vec2 ratio2 = vec2(1.0, 1.0 / ratio);\n  // TODO: some timing are hardcoded but should be one or many parameters\n  // TODO: should also be able to configure how much circles\n  // TODO: if() branching should be avoided when possible, prefer use of step() & other functions\n  vec2 r = 2.0 * ((vec2(uv.xy) - 0.5) * ratio2);\n  float pro = progress / 0.8;\n  float z = pro * 0.2;\n  float t = 0.0;\n  if (pro > 1.0) {\n    z = 0.2 + (pro - 1.0) * 5.;\n    t = clamp((progress - 0.8) / 0.07, 0.0, 1.0);\n  }\n  if (length(r) < 0.5+z) {\n    // uv = zoom(uv, 0.9 - 0.1 * pro);\n  }\n  else if (length(r) < 0.8+z*1.5) {\n    uv = zoom(uv, 1.0 - 0.15 * pro);\n    t = t * 0.5;\n  }\n  else if (length(r) < 1.2+z*2.5) {\n    uv = zoom(uv, 1.0 - 0.2 * pro);\n    t = t * 0.2;\n  }\n  else {\n    uv = zoom(uv, 1.0 - 0.25 * pro);\n  }\n  return mix(getFromColor(uv), getToColor(uv), t);\n}\n",
    "params": {}
  }
];
