/**
 * Rainbow Diamond Grillz Specular Glint Shader (`diamondGrillzSparkle.glsl.ts`).
 * Renders high-index faceted chrome-diamond teeth with crisp animated chromatic
 * star sparkles — matching `@lofitheyeti`'s iconic X DP grin!
 */

export const VERTEX_SHADER = /* glsl */ `
precision highp float;
#ifdef USE_SKINNING
#include <skinning_pars_vertex>
#endif

varying vec3 vNormalWorld;
varying vec3 vViewDir;
varying vec3 vLocalPos;

void main() {
  vLocalPos = position;
  vec3 transformed = position;
  vec3 objectNormal = normalize(normal);
  #ifdef USE_SKINNING
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>
  #endif
  vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
  vNormalWorld = normalize(mat3(modelMatrix) * objectNormal);
  vViewDir = normalize(cameraPosition - worldPos.xyz);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform float uTime;

varying vec3 vNormalWorld;
varying vec3 vViewDir;
varying vec3 vLocalPos;

void main() {
  vec3 N = normalize(vNormalWorld);
  vec3 V = normalize(vViewDir);
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 1.8);

  // Subtle chromatic prism dispersion across teeth facets
  float phase = vLocalPos.x * 28.0 + vLocalPos.y * 14.0 + uTime * 2.1;
  vec3 prism = 0.55 + 0.45 * cos(phase + vec3(0.0, 2.094, 4.188));
  float facet = smoothstep(0.62, 0.96, sin(vLocalPos.x * 58.0 + uTime * 2.6) * cos(vLocalPos.y * 48.0 - uTime * 1.9));
  float glint = pow(max(0.0, sin(vLocalPos.x * 32.0 - uTime * 3.8 + ndv * 6.0)), 18.0);

  vec3 baseDiamond = mix(vec3(0.76, 0.88, 0.98), prism, 0.42 + 0.35 * fres);
  vec3 col = baseDiamond + vec3(1.0, 0.98, 0.92) * (facet * 0.55 + glint * 1.35);
  gl_FragColor = vec4(col, 1.0);
}
`;
