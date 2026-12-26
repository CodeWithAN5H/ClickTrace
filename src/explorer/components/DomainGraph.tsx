import { useEffect, useMemo, useRef, useState } from 'react';
import {
  graphNodeLabel,
  graphNodeRadius,
  layoutGraph,
  type GraphModel,
  type GraphNode,
} from '../../lib/graph';
import { CATEGORY_COLORS } from '../../ui/format';
import { Icon } from '../../ui/Icons';

const W = 960;
const H = 600;

interface DomainGraphProps {
  model: GraphModel;
  selected: string | null;
  onSelect: (domain: string | null) => void;
}

interface DragState {
  type: 'node' | 'pan';
  domain?: string;
  pointerId: number;
  offsetX: number;
  offsetY: number;
  startClientX: number;
  startClientY: number;
  startViewX: number;
  startViewY: number;
  moved: boolean;
  captured: boolean;
}

export function DomainGraph({ model, selected, onSelect }: DomainGraphProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const movedRef = useRef(false);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hovered, setHovered] = useState<string | null>(null);

  const layoutKey = useMemo(
    () =>
      model.nodes.map((n) => `${n.domain}:${n.visits}:${n.journeys}`).join('|') +
      '##' +
      model.edges.map((e) => `${e.id}:${e.weight}`).join('|'),
    [model],
  );

  useEffect(() => {
    const nodes = model.nodes.map((n) => ({ ...n }));
    layoutGraph(nodes, model.edges, W, H);
    const map: Record<string, { x: number; y: number }> = {};
    for (const node of nodes) map[node.domain] = { x: node.x, y: node.y };
    setPositions(map);
    setView({ x: 0, y: 0, k: 1 });
    // Layout only changes when the graph content changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  const activeDomain = selected ?? hovered;
  const neighborSet = useMemo(() => {
    if (!activeDomain) return null;
    const set = new Set<string>();
    for (const edge of model.edges) {
      if (edge.source === activeDomain) set.add(edge.target);
      if (edge.target === activeDomain) set.add(edge.source);
    }
    return set;
  }, [activeDomain, model.edges]);

  const clientToScreenMatrix = () => {
    const ctm = svgRef.current?.getScreenCTM();
    return ctm ? ctm.inverse() : null;
  };

  const clientToWorld = (clientX: number, clientY: number) => {
    const g = gRef.current;
    const ctm = g?.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const inv = clientToScreenMatrix();
      if (!inv) return;
      const vb = new DOMPoint(event.clientX, event.clientY).matrixTransform(inv);
      setView((current) => {
        const world = { x: (vb.x - current.x) / current.k, y: (vb.y - current.y) / current.k };
        const k = Math.max(0.5, Math.min(2.8, current.k * Math.exp(-event.deltaY * 0.0012)));
        return { k, x: vb.x - world.x * k, y: vb.y - world.y * k };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginDrag = (
    event: React.PointerEvent,
    type: 'node' | 'pan',
    node?: GraphNode,
  ) => {
    if (event.button !== 0) return;
    movedRef.current = false;
    const base = {
      type,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startViewX: view.x,
      startViewY: view.y,
      moved: false,
      captured: false,
      offsetX: 0,
      offsetY: 0,
    } as DragState;
    if (type === 'node' && node) {
      const world = clientToWorld(event.clientX, event.clientY);
      const pos = positions[node.domain] ?? { x: 0, y: 0 };
      base.domain = node.domain;
      base.offsetX = pos.x - world.x;
      base.offsetY = pos.y - world.y;
    }
    dragRef.current = base;
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) <= 4) return;
      drag.moved = true;
      movedRef.current = true;
      if (!drag.captured) {
        try {
          svgRef.current?.setPointerCapture(event.pointerId);
          drag.captured = true;
        } catch {
          // ignore
        }
      }
    }
    if (drag.type === 'node' && drag.domain) {
      const world = clientToWorld(event.clientX, event.clientY);
      const domain = drag.domain;
      setPositions((prev) => ({
        ...prev,
        [domain]: { x: world.x + drag.offsetX, y: world.y + drag.offsetY },
      }));
    } else if (drag.type === 'pan') {
      const ctm = svgRef.current?.getScreenCTM();
      const sx = ctm ? ctm.a : 1;
      const sy = ctm ? ctm.d : 1;
      setView((current) => ({
        ...current,
        x: drag.startViewX + dx * sx,
        y: drag.startViewY + dy * sy,
      }));
    }
  };

  const endDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.captured) {
      try {
        svgRef.current?.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    }
    dragRef.current = null;
    if (drag.type === 'pan' && !drag.moved) {
      onSelect(null);
    }
  };

  const onNodeClick = (event: React.MouseEvent, node: GraphNode) => {
    event.stopPropagation();
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    onSelect(selected === node.domain ? null : node.domain);
  };

  return (
    <div className="graph-canvas">
      <svg
        ref={svgRef}
        className="graph-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerDown={(e) => {
          if (e.button === 0) beginDrag(e, 'pan');
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        <g ref={gRef} transform={`translate(${view.x}, ${view.y}) scale(${view.k})`}>
          {model.edges.map((edge) => {
            const a = positions[edge.source];
            const b = positions[edge.target];
            if (!a || !b) return null;
            const active =
              activeDomain !== null && (edge.source === activeDomain || edge.target === activeDomain);
            const dim = activeDomain !== null && !active;
            return (
              <line
                key={edge.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className={`graph-edge${active ? ' active' : ''}${dim ? ' dim' : ''}`}
                strokeWidth={1.1 + Math.min(3.2, Math.log2(edge.weight + 1))}
              />
            );
          })}

          {model.nodes.map((node) => {
            const pos = positions[node.domain];
            if (!pos) return null;
            const radius = graphNodeRadius(node);
            const color = CATEGORY_COLORS[node.category] ?? CATEGORY_COLORS.web;
            const isSelected = selected === node.domain;
            const isHovered = hovered === node.domain;
            const isNeighbor = neighborSet?.has(node.domain) ?? false;
            const dim = activeDomain !== null && !isSelected && !isHovered && !isNeighbor;
            const label = graphNodeLabel(node.domain);
            return (
              <g
                key={node.domain}
                transform={`translate(${pos.x}, ${pos.y})`}
                className={`graph-node${isSelected ? ' selected' : ''}${dim ? ' dim' : ''}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (e.button === 0) beginDrag(e, 'node', node);
                }}
                onPointerEnter={() => setHovered(node.domain)}
                onPointerLeave={() => setHovered((h) => (h === node.domain ? null : h))}
                onClick={(e) => onNodeClick(e, node)}
                role="button"
                tabIndex={0}
                aria-label={`${node.domain}, ${node.visits} visits, ${node.journeys} journeys`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(isSelected ? null : node.domain);
                  }
                }}
              >
                <circle r={radius + 7} className="node-halo" fill={color} />
                <circle r={radius} fill={color} className="node-core" />
                <circle r={radius} className="node-ring" />
                <text y={radius + 16} textAnchor="middle" className="node-label">
                  {label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <button
        type="button"
        className="graph-reset"
        onClick={() => setView({ x: 0, y: 0, k: 1 })}
        title="Reset zoom and pan"
      >
        <Icon name="refresh" size={13} /> Reset view
      </button>
    </div>
  );
}
