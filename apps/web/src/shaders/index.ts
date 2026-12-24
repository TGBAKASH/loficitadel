import * as beerLambertIce from './beerLambertIce.glsl';
import * as walrusSliverCrystal from './walrusSliverCrystal.glsl';
import * as subsurfaceFur from './subsurfaceFur.glsl';
import * as auroraRibbons from './auroraRibbons.glsl';
import * as rayleighAtmosphere from './rayleighAtmosphere.glsl';
import * as earthDayNight from './earthDayNight.glsl';
import * as waterCaustics from './waterCaustics.glsl';
import * as depthTerrain from './depthTerrain.glsl';
import * as curlSnowParticles from './curlSnowParticles.glsl';
import * as rippleDisplacement from './rippleDisplacement.glsl';
import * as pqcLatticeShield from './pqcLatticeShield.glsl';
import * as comicInkCel from './comicInkCel.glsl';
import * as yetiArchetypeFx from './yetiArchetypeFx.glsl';
import * as diamondGrillzSparkle from './diamondGrillzSparkle.glsl';
import * as handoffRibbon from './handoffRibbon.glsl';
import * as warTableRunes from './warTableRunes.glsl';

export {
  beerLambertIce,
  walrusSliverCrystal,
  subsurfaceFur,
  auroraRibbons,
  rayleighAtmosphere,
  earthDayNight,
  waterCaustics,
  depthTerrain,
  curlSnowParticles,
  rippleDisplacement,
  pqcLatticeShield,
  comicInkCel,
  yetiArchetypeFx,
  diamondGrillzSparkle,
  handoffRibbon,
  warTableRunes,
};

export interface RegisteredShaderEntry {
  readonly id: string;
  readonly vertexShader: string;
  readonly fragmentShader: string;
}

export const ALL_CITADEL_SHADERS: readonly RegisteredShaderEntry[] = [
  { id: 'beerLambertIce', vertexShader: beerLambertIce.VERTEX_SHADER, fragmentShader: beerLambertIce.FRAGMENT_SHADER },
  { id: 'walrusSliverCrystal', vertexShader: walrusSliverCrystal.VERTEX_SHADER, fragmentShader: walrusSliverCrystal.FRAGMENT_SHADER },
  { id: 'subsurfaceFur', vertexShader: subsurfaceFur.VERTEX_SHADER, fragmentShader: subsurfaceFur.FRAGMENT_SHADER },
  { id: 'auroraRibbons', vertexShader: auroraRibbons.VERTEX_SHADER, fragmentShader: auroraRibbons.FRAGMENT_SHADER },
  { id: 'rayleighAtmosphere', vertexShader: rayleighAtmosphere.VERTEX_SHADER, fragmentShader: rayleighAtmosphere.FRAGMENT_SHADER },
  { id: 'earthDayNight', vertexShader: earthDayNight.VERTEX_SHADER, fragmentShader: earthDayNight.FRAGMENT_SHADER },
  { id: 'waterCaustics', vertexShader: waterCaustics.VERTEX_SHADER, fragmentShader: waterCaustics.FRAGMENT_SHADER },
  { id: 'depthTerrain', vertexShader: depthTerrain.VERTEX_SHADER, fragmentShader: depthTerrain.FRAGMENT_SHADER },
  { id: 'curlSnowParticles', vertexShader: curlSnowParticles.VERTEX_SHADER, fragmentShader: curlSnowParticles.FRAGMENT_SHADER },
  { id: 'rippleDisplacement', vertexShader: rippleDisplacement.VERTEX_SHADER, fragmentShader: rippleDisplacement.FRAGMENT_SHADER },
  { id: 'pqcLatticeShield', vertexShader: pqcLatticeShield.VERTEX_SHADER, fragmentShader: pqcLatticeShield.FRAGMENT_SHADER },
  { id: 'comicInkCel', vertexShader: comicInkCel.VERTEX_SHADER, fragmentShader: comicInkCel.FRAGMENT_SHADER },
  { id: 'yetiArchetypeFx', vertexShader: yetiArchetypeFx.VERTEX_SHADER, fragmentShader: yetiArchetypeFx.FRAGMENT_SHADER },
  { id: 'diamondGrillzSparkle', vertexShader: diamondGrillzSparkle.VERTEX_SHADER, fragmentShader: diamondGrillzSparkle.FRAGMENT_SHADER },
  { id: 'handoffRibbon', vertexShader: handoffRibbon.VERTEX_SHADER, fragmentShader: handoffRibbon.FRAGMENT_SHADER },
  { id: 'warTableRunes', vertexShader: warTableRunes.VERTEX_SHADER, fragmentShader: warTableRunes.FRAGMENT_SHADER },
];
