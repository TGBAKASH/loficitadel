/**
 * 3D Force-Directed Graph Solver with Barnes-Hut Octree Acceleration (`forceGraph3d.ts`).
 * Powers Yeti Shield Move bytecode capability X-Ray graphs and whale holder clusters.
 */

export interface ForceNodeInput {
  id: string;
  mass?: number;
  radius?: number;
  pinned?: boolean;
  x?: number;
  y?: number;
  z?: number;
}

export interface ForceEdgeInput {
  source: string;
  target: string;
  weight?: number;
  restLength?: number;
}

export interface ForceNodeState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fx: number;
  fy: number;
  fz: number;
  mass: number;
  radius: number;
  pinned: boolean;
}

export interface ForceGraphOptions {
  repulsion?: number;
  springStrength?: number;
  centeringGravity?: number;
  damping?: number;
  theta?: number;
  iterations?: number;
  dt?: number;
  seed?: number;
}

interface OctreeNode {
  cx: number;
  cy: number;
  cz: number;
  halfSize: number;
  mass: number;
  comX: number;
  comY: number;
  comZ: number;
  bodyIndex: number;
  children: Array<OctreeNode | null> | null;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createOctreeNode(cx: number, cy: number, cz: number, halfSize: number): OctreeNode {
  return {
    cx, cy, cz, halfSize,
    mass: 0,
    comX: 0, comY: 0, comZ: 0,
    bodyIndex: -1,
    children: null,
  };
}

function getOctant(node: OctreeNode, x: number, y: number, z: number): number {
  return (x >= node.cx ? 1 : 0) | (y >= node.cy ? 2 : 0) | (z >= node.cz ? 4 : 0);
}

function insertBody(
  node: OctreeNode,
  nodes: readonly ForceNodeState[],
  idx: number,
  depth = 0,
): void {
  const b = nodes[idx];
  if (!b) return;
  const totalMass = node.mass + b.mass;
  if (totalMass > 0) {
    node.comX = (node.comX * node.mass + b.x * b.mass) / totalMass;
    node.comY = (node.comY * node.mass + b.y * b.mass) / totalMass;
    node.comZ = (node.comZ * node.mass + b.z * b.mass) / totalMass;
    node.mass = totalMass;
  }

  if (depth >= 12) return;

  if (node.children === null) {
    if (node.bodyIndex === -1) {
      node.bodyIndex = idx;
      return;
    }
    const existing = node.bodyIndex;
    node.bodyIndex = -1;
    node.children = [null, null, null, null, null, null, null, null];
    const sub = node.halfSize * 0.5;
    const prev = nodes[existing];
    if (prev) {
      const oct = getOctant(node, prev.x, prev.y, prev.z);
      const child = createOctreeNode(
        node.cx + (oct & 1 ? sub : -sub),
        node.cy + (oct & 2 ? sub : -sub),
        node.cz + (oct & 4 ? sub : -sub),
        sub,
      );
      node.children[oct] = child;
      insertBody(child, nodes, existing, depth + 1);
    }
  }

  const sub = node.halfSize * 0.5;
  const oct = getOctant(node, b.x, b.y, b.z);
  let child = node.children[oct] ?? null;
  if (!child) {
    child = createOctreeNode(
      node.cx + (oct & 1 ? sub : -sub),
      node.cy + (oct & 2 ? sub : -sub),
      node.cz + (oct & 4 ? sub : -sub),
      sub,
    );
    node.children[oct] = child;
  }
  insertBody(child, nodes, idx, depth + 1);
}

function accumulateRepulsion(
  oct: OctreeNode,
  target: ForceNodeState,
  targetIdx: number,
  repulsion: number,
  theta: number,
): void {
  if (oct.mass === 0) return;
  if (oct.children === null && oct.bodyIndex === targetIdx) return;

  const dx = target.x - oct.comX;
  const dy = target.y - oct.comY;
  const dz = target.z - oct.comZ;
  const distSq = dx * dx + dy * dy + dz * dz + 0.08;
  const dist = Math.sqrt(distSq);

  if (oct.children === null || (oct.halfSize * 2) / dist < theta) {
    const force = (repulsion * oct.mass * target.mass) / distSq;
    target.fx += (dx / dist) * force;
    target.fy += (dy / dist) * force;
    target.fz += (dz / dist) * force;
    return;
  }

  for (const child of oct.children) {
    if (child) accumulateRepulsion(child, target, targetIdx, repulsion, theta);
  }
}

export class ForceGraph3DSolver {
  readonly nodes: ForceNodeState[];
  readonly edges: ReadonlyArray<{ a: number; b: number; weight: number; restLength: number }>;
  private readonly repulsion: number;
  private readonly springStrength: number;
  private readonly centeringGravity: number;
  private readonly damping: number;
  private readonly theta: number;
  private readonly dt: number;

  constructor(
    nodeInputs: readonly ForceNodeInput[],
    edgeInputs: readonly ForceEdgeInput[],
    options: ForceGraphOptions = {},
  ) {
    this.repulsion = options.repulsion ?? 14;
    this.springStrength = options.springStrength ?? 0.42;
    this.centeringGravity = options.centeringGravity ?? 0.09;
    this.damping = options.damping ?? 0.84;
    this.theta = options.theta ?? 0.72;
    this.dt = options.dt ?? 0.08;

    const rng = mulberry32(options.seed ?? 0x10f1c17a);
    const indexMap = new Map<string, number>();

    this.nodes = nodeInputs.map((n, i) => {
      indexMap.set(n.id, i);
      const angle = rng() * Math.PI * 2;
      const elev = Math.acos(2 * rng() - 1);
      const rad = 2 + rng() * 5;
      return {
        id: n.id,
        x: n.x ?? rad * Math.sin(elev) * Math.cos(angle),
        y: n.y ?? rad * Math.cos(elev) * 0.75,
        z: n.z ?? rad * Math.sin(elev) * Math.sin(angle),
        vx: 0,
        vy: 0,
        vz: 0,
        fx: 0,
        fy: 0,
        fz: 0,
        mass: Math.max(0.2, n.mass ?? 1),
        radius: Math.max(0.2, n.radius ?? 0.65),
        pinned: Boolean(n.pinned),
      };
    });

    const resolvedEdges: Array<{ a: number; b: number; weight: number; restLength: number }> = [];
    for (const e of edgeInputs) {
      const a = indexMap.get(e.source);
      const b = indexMap.get(e.target);
      if (a === undefined || b === undefined || a === b) continue;
      resolvedEdges.push({
        a,
        b,
        weight: Math.max(0.1, e.weight ?? 1),
        restLength: Math.max(0.8, e.restLength ?? 2.8),
      });
    }
    this.edges = resolvedEdges;
  }

  step(alpha = 1): number {
    if (this.nodes.length === 0) return 0;

    let minX = Infinity; let maxX = -Infinity;
    let minY = Infinity; let maxY = -Infinity;
    let minZ = Infinity; let maxZ = -Infinity;

    for (const n of this.nodes) {
      n.fx = 0; n.fy = 0; n.fz = 0;
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }

    const halfSize =
      Math.max(maxX - minX, maxY - minY, maxZ - minZ, 2) * 0.55 + 1;
    const root = createOctreeNode(
      (minX + maxX) * 0.5,
      (minY + maxY) * 0.5,
      (minZ + maxZ) * 0.5,
      halfSize,
    );
    for (let i = 0; i < this.nodes.length; i += 1) {
      insertBody(root, this.nodes, i);
    }

    for (let i = 0; i < this.nodes.length; i += 1) {
      const n = this.nodes[i];
      if (!n || n.pinned) continue;
      accumulateRepulsion(root, n, i, this.repulsion, this.theta);
      n.fx -= n.x * this.centeringGravity * n.mass;
      n.fy -= n.y * this.centeringGravity * n.mass;
      n.fz -= n.z * this.centeringGravity * n.mass;
    }

    for (const edge of this.edges) {
      const na = this.nodes[edge.a];
      const nb = this.nodes[edge.b];
      if (!na || !nb) continue;
      const dx = nb.x - na.x;
      const dy = nb.y - na.y;
      const dz = nb.z - na.z;
      const dist = Math.hypot(dx, dy, dz) || 1e-4;
      const force = this.springStrength * edge.weight * (dist - edge.restLength);
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      const fz = (dz / dist) * force;
      if (!na.pinned) {
        na.fx += fx; na.fy += fy; na.fz += fz;
      }
      if (!nb.pinned) {
        nb.fx -= fx; nb.fy -= fy; nb.fz -= fz;
      }
    }

    // Soft collision separation
    for (let i = 0; i < this.nodes.length; i += 1) {
      const a = this.nodes[i];
      if (!a) continue;
      for (let j = i + 1; j < this.nodes.length; j += 1) {
        const b = this.nodes[j];
        if (!b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz) || 1e-4;
        const minDist = a.radius + b.radius + 0.55;
        if (dist < minDist) {
          const push = (minDist - dist) * 1.4;
          const px = (dx / dist) * push;
          const py = (dy / dist) * push;
          const pz = (dz / dist) * push;
          if (!a.pinned) { a.fx -= px; a.fy -= py; a.fz -= pz; }
          if (!b.pinned) { b.fx += px; b.fy += py; b.fz += pz; }
        }
      }
    }

    let kineticEnergy = 0;
    const stepDt = this.dt * Math.max(0.05, alpha);
    for (const n of this.nodes) {
      if (n.pinned) continue;
      n.vx = (n.vx + (n.fx / n.mass) * stepDt) * this.damping;
      n.vy = (n.vy + (n.fy / n.mass) * stepDt) * this.damping;
      n.vz = (n.vz + (n.fz / n.mass) * stepDt) * this.damping;

      const speed = Math.hypot(n.vx, n.vy, n.vz);
      const maxSpeed = 4.0;
      if (speed > maxSpeed) {
        const scale = maxSpeed / speed;
        n.vx *= scale; n.vy *= scale; n.vz *= scale;
      }

      n.x += n.vx * stepDt;
      n.y += n.vy * stepDt;
      n.z += n.vz * stepDt;
      kineticEnergy += speed * speed;
    }

    return kineticEnergy;
  }

  solve(iterations = 140): ForceNodeState[] {
    for (let i = 0; i < iterations; i += 1) {
      const alpha = 1 - (i / Math.max(1, iterations)) * 0.85;
      const energy = this.step(alpha);
      if (energy < 1e-4) break;
    }
    return this.nodes;
  }

  getPositionsMap(): Map<string, [number, number, number]> {
    const map = new Map<string, [number, number, number]>();
    for (const n of this.nodes) {
      map.set(n.id, [n.x, n.y, n.z]);
    }
    return map;
  }
}

export function layoutForceGraph3D(
  nodes: readonly ForceNodeInput[],
  edges: readonly ForceEdgeInput[],
  options: ForceGraphOptions = {},
): Map<string, [number, number, number]> {
  const solver = new ForceGraph3DSolver(nodes, edges, options);
  solver.solve(options.iterations ?? 140);
  return solver.getPositionsMap();
}
