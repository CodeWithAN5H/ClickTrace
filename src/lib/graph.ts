import type { JourneyRecord, VisitRecord } from './types';
import { domainCategory } from '../ui/format';

export type NodeCategory = 'search' | 'code' | 'forum' | 'web';

export interface GraphNode {
  domain: string;
  category: NodeCategory;
  visits: number;
  journeys: number;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  weight: number;
  journeyIds: number[];
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function buildDomainGraph(
  journeys: JourneyRecord[],
  visits: VisitRecord[],
  opts: { from?: number; to?: number; maxNodes?: number } = {},
): GraphModel {
  const visitsById = new Map<number, VisitRecord>();
  for (const v of visits) if (v.id !== undefined) visitsById.set(v.id, v);

  const nodeMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();
  const countedVisits = new Set<number>();

  const ensureNode = (domain: string): GraphNode => {
    let node = nodeMap.get(domain);
    if (!node) {
      node = {
        domain,
        category: domainCategory(domain),
        visits: 0,
        journeys: 0,
        x: 0,
        y: 0,
      };
      nodeMap.set(domain, node);
    }
    return node;
  };

  for (const journey of journeys) {
    if (opts.from !== undefined && journey.endTime < opts.from) continue;
    if (opts.to !== undefined && journey.startTime > opts.to) continue;
    const ordered = journey.visitIds
      .map((id) => visitsById.get(id))
      .filter((v): v is VisitRecord => !!v);
    if (ordered.length === 0) continue;

    const seenDomainsInJourney = new Set<string>();
    for (const visit of ordered) {
      const node = ensureNode(visit.domain);
      if (visit.id !== undefined && !countedVisits.has(visit.id)) {
        countedVisits.add(visit.id);
        node.visits += 1;
      }
      if (!seenDomainsInJourney.has(visit.domain)) {
        seenDomainsInJourney.add(visit.domain);
        node.journeys += 1;
      }
    }

    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1];
      const cur = ordered[i];
      if (cur.isRedirect) continue;
      if (prev.domain === cur.domain) continue;
      const linked =
        cur.referrerVisitId === prev.id || cur.previousVisitId === prev.id || cur.navigationType === 'spa';
      if (!linked) continue;
      const id = `${prev.domain}->${cur.domain}`;
      let edge = edgeMap.get(id);
      if (!edge) {
        edge = {
          id,
          source: prev.domain,
          target: cur.domain,
          weight: 0,
          journeyIds: [],
        };
        edgeMap.set(id, edge);
      }
      edge.weight += 1;
      if (journey.id !== undefined && !edge.journeyIds.includes(journey.id)) {
        edge.journeyIds.push(journey.id);
      }
    }
  }

  const maxNodes = opts.maxNodes ?? 60;
  let nodes = Array.from(nodeMap.values());
  nodes.sort((a, b) => b.visits + b.journeys * 2 - (a.visits + a.journeys * 2));
  if (nodes.length > maxNodes) nodes = nodes.slice(0, maxNodes);
  const keep = new Set(nodes.map((n) => n.domain));
  const edges = Array.from(edgeMap.values())
    .filter((e) => keep.has(e.source) && keep.has(e.target))
    .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
  return { nodes, edges };
}

/**
 * Deterministic force-directed layout. Runs synchronously so the graph appears
 * stable without frame-by-frame jumps.
 */
export function layoutGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  width: number,
  height: number,
): void {
  const n = nodes.length;
  if (n === 0) return;
  const cx = width / 2;
  const cy = height / 2;
  if (n === 1) {
    nodes[0].x = cx;
    nodes[0].y = cy;
    return;
  }

  let seed = 20240611;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const baseRadius = Math.min(width, height) * 0.27;
  nodes.forEach((node, i) => {
    const angle = (i / n) * Math.PI * 2;
    const wobble = 0.72 + rand() * 0.4;
    node.x = cx + Math.cos(angle) * baseRadius * wobble;
    node.y = cy + Math.sin(angle) * baseRadius * wobble;
  });

  const indexByDomain = new Map<string, number>();
  nodes.forEach((node, i) => indexByDomain.set(node.domain, i));

  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const iterations = 300;
  const padX = 112;
  const padY = 74;

  for (let iter = 0; iter < iterations; iter++) {
    const alpha = 1 - iter / iterations;
    fx.fill(0);
    fy.fill(0);

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = nodes[j].x - nodes[i].x;
        let dy = nodes[j].y - nodes[i].y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.5) {
          dx = rand() - 0.5;
          dy = rand() - 0.5;
          dist = Math.hypot(dx, dy) || 0.5;
        }
        const ux = dx / dist;
        const uy = dy / dist;
        const hubBoost =
          1 + 0.25 * Math.min(8, (degree.get(nodes[i].domain) ?? 0) + (degree.get(nodes[j].domain) ?? 0));
        let rep = (2100 * hubBoost) / Math.max(18, dist);
        if (dist < 46) rep += (46 - dist) * 2.2;
        rep = Math.min(rep, 90);
        fx[i] -= ux * rep;
        fy[i] -= uy * rep;
        fx[j] += ux * rep;
        fy[j] += uy * rep;
      }
    }

    for (const edge of edges) {
      const si = indexByDomain.get(edge.source);
      const ti = indexByDomain.get(edge.target);
      if (si === undefined || ti === undefined) continue;
      const dx = nodes[ti].x - nodes[si].x;
      const dy = nodes[ti].y - nodes[si].y;
      const dist = Math.hypot(dx, dy) || 0.5;
              const ideal = 140;
        const stiffness = 0.02 + Math.min(0.03, edge.weight * 0.006);
      const pull = (dist - ideal) * stiffness;
      const ux = dx / dist;
      const uy = dy / dist;
      fx[si] += ux * pull;
      fy[si] += uy * pull;
      fx[ti] -= ux * pull;
      fy[ti] -= uy * pull;
    }

    for (let i = 0; i < n; i++) {
      fx[i] += (cx - nodes[i].x) * 0.016;
      fy[i] += (cy - nodes[i].y) * 0.016;
      const dispX = Math.max(-26, Math.min(26, fx[i])) * alpha;
      const dispY = Math.max(-26, Math.min(26, fy[i])) * alpha;
      nodes[i].x = Math.max(padX, Math.min(width - padX, nodes[i].x + dispX));
      nodes[i].y = Math.max(padY, Math.min(height - padY, nodes[i].y + dispY));
    }
  }
}

export function graphNodeRadius(node: GraphNode): number {
  return Math.min(25, 8 + Math.sqrt(node.visits) * 2.1 + Math.min(4, node.journeys * 0.8));
}

export function graphNodeLabel(domain: string): string {
  return domain.length > 24 ? domain.slice(0, 23) + '…' : domain;
}
