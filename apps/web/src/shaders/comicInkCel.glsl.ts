/**
 * Comic-Ink Inverted-Hull Outline & Cel Shader (`comicInkCel.glsl.ts`).
 * Gives the canonical `@lofitheyeti` 3D model its unmistakable crisp graphic
 * ink silhouette (`#0A1019` default, `#F59E0B` glowing gold for Gold Outline Void #3545!).
 * Fully skinning-aware so outlines stay glued to every baked bone animation.
 */

export const VERTEX_SHADER = /* glsl */ `
precision highp float;
uniform float uOutlineWidth;
#ifdef USE_SKINNING
#include <skinning_pars_vertex>
#endif

varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
  vec3 objectNormal = normalize(normal);
  vec3 transformed = position + objectNormal * uOutlineWidth;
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
uniform vec3 uOutlineColor;
uniform float uGlowIntensity;
uniform float uTime;

varying vec3 vNormalWorld;
varying vec3 vViewDir;

void main() {
  float rim = pow(1.0 - max(dot(normalize(-vNormalWorld), normalize(vViewDir)), 0.0), 1.6);
  float pulse = 0.92 + 0.08 * sin(uTime * 2.4);
  vec3 col = uOutlineColor * (1.0 + rim * uGlowIntensity * pulse);
  gl_FragColor = vec4(col, 1.0);
}
`;
