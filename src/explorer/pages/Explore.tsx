import { useMemo, useState } from 'react';
import type { JourneyRecord, VisitRecord } from '../../lib/types';
import { buildDomainGraph } from '../../lib/graph';
import { DomainGraph } from '../components/DomainGraph';
import { navigate } from '../router';
import { TracePath } from '../../ui/TracePath';
import { Icon } from '../../ui/Icons';
import {
  CATEGORY_COLORS,
  domainCategory,
  domainColor,
  formatNumber,
  monogramLetter,
  truncate,
} from '../../ui/format';

interface ExploreProps {
  journeys: JourneyRecord[];
  visits: VisitRecord[];
  loading: boolean;
}

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 0, label: 'All time' },
] as const;

export function Explore({ journeys, visits, loading }: ExploreProps) {
  const [rangeDays, setRangeDays] = useState<number>(0);
  const [selected, setSelected] = useState<string | null>(null);

  const from = rangeDays > 0 ? Date.now() - rangeDays * 86_400_000 : undefined;

  const model = useMemo(
    () => buildDomainGraph(journeys, visits, { from, maxNodes: 60 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [journeys, visits, rangeDays],
  );

  const journeysById = useMemo(() => {
    const map = new Map<number, JourneyRecord>();
    for (const j of journeys) if (j.id !== undefined) map.set(j.id, j);
    return map;
  }, [journeys]);

  const visitsById = useMemo(() => {
    const map = new Map<number, VisitRecord>();
    for (const v of visits) if (v.id !== undefined) map.set(v.id, v);
    return map;
  }, [visits]);

  const selectedNode = model.nodes.find((n) => n.domain === selected) ?? null;
  const selectedJourneys = useMemo(() => {
    if (!selected) return [];
    return journeys.filter((j) => j.domains.includes(selected)).slice(0, 8);
  }, [journeys, selected]);

  const topEdges = model.edges.slice(0, 8);

  return (
    <div className="page-inner explore-page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Explore</div>
          <h1>Connection map</h1>
          <p className="page-sub">
            Each edge is a step where a link, redirect or opener relationship moved you from one domain to the
            next. Node size shows how often a site appears.
          </p>
        </div>
        <div className="range-chips" role="group" aria-label="Time range">
          {RANGES.map((range) => (
            <button
              type="button"
              key={range.days}
              className={`chip${rangeDays === range.days ? ' active' : ''}`}
              onClick={() => {
                setRangeDays(range.days);
                setSelected(null);
              }}
            >
              {range.label}
            </button>
          ))}
        </div>
      </header>

      <div className="explore-grid">
        <section className="graph-panel glass">
          <div className="graph-head">
            <div>
              <h2>Domain graph</h2>
              <span className="graph-sub">
                {formatNumber(model.nodes.length)} domains · {formatNumber(model.edges.length)} connections
              </span>
            </div>
            <div className="legend">
              <span className="legend-item">
                <span className="legend-dot" style={{ background: CATEGORY_COLORS.search }} /> Search
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: CATEGORY_COLORS.code }} /> Code &amp; docs
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: CATEGORY_COLORS.forum }} /> Forums
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: CATEGORY_COLORS.web }} /> Other
              </span>
            </div>
          </div>

          <div className="graph-wrap">
            {loading ? (
              <div className="graph-empty">
                <div className="spinner" aria-hidden="true" />
                <span>Loading your trace…</span>
              </div>
            ) : model.edges.length === 0 ? (
              <div className="graph-empty">
                <div className="empty-orbit large" aria-hidden="true">
                  <span className="orbit-dot d1" />
                  <span className="orbit-dot d2" />
                  <span className="orbit-dot d3" />
                </div>
                <strong>No cross-domain links yet</strong>
                <span>
                  Follow a link from a search engine, discussion or any site to another domain. The connection
                  appears here.
                </span>
              </div>
            ) : (
              <DomainGraph model={model} selected={selected} onSelect={setSelected} />
            )}
          </div>
          <div className="graph-hint">Drag nodes to rearrange · scroll to zoom · click a node to inspect journeys</div>
        </section>

        <aside className="explore-side">
          {selectedNode ? (
            <div className="side-panel glass-strong">
              <div className="side-panel-head">
                <span
                  className="mono-badge lg"
                  style={{
                    color: domainColor(selectedNode.domain).fg,
                    background: domainColor(selectedNode.domain).bg,
                    borderColor: domainColor(selectedNode.domain).border,
                  }}
                >
                  {monogramLetter(selectedNode.domain)}
                </span>
                <div className="side-panel-title">
                  <h3>{selectedNode.domain}</h3>
                  <span className="pill" style={{ color: CATEGORY_COLORS[selectedNode.category] }}>
                    {domainCategory(selectedNode.domain) === 'web'
                      ? 'Website'
                      : selectedNode.category[0].toUpperCase() + selectedNode.category.slice(1)}
                  </span>
                </div>
                <button type="button" className="icon-btn" onClick={() => setSelected(null)} aria-label="Clear selection">
                  <Icon name="x" size={14} />
                </button>
              </div>

              <div className="side-stats">
                <div>
                  <strong>{formatNumber(selectedNode.visits)}</strong>
                  <span>visits</span>
                </div>
                <div>
                  <strong>{formatNumber(selectedNode.journeys)}</strong>
                  <span>journeys</span>
                </div>
              </div>

              <div className="side-list-head">Journeys through this domain</div>
              {selectedJourneys.length === 0 ? (
                <div className="side-empty">No journeys found for this domain in the selected range.</div>
              ) : (
                <div className="side-journey-list">
                  {selectedJourneys.map((journey) => (
                    <button
                      type="button"
                      key={journey.id}
                      className="side-journey"
                      onClick={() => navigate(`/journey/${journey.id}`)}
                    >
                      <span className="side-journey-title">{truncate(journey.title, 44)}</span>
                      <TracePath
                        visits={journey.visitIds
                          .map((id) => visitsById.get(id))
                          .filter((v): v is VisitRecord => !!v)}
                        maxSteps={3}
                        compact
                      />
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="btn sm full"
                onClick={() => navigate(`/search?domain=${encodeURIComponent(selectedNode.domain)}`)}
              >
                <Icon name="search" size={13} /> Search journeys in this domain
              </button>
            </div>
          ) : (
            <div className="side-panel glass-strong">
              <div className="side-list-head">Strongest connections</div>
              {topEdges.length === 0 ? (
                <div className="side-empty">
                  Connections will appear after you move between domains through links or new tabs.
                </div>
              ) : (
                <div className="edge-list">
                  {topEdges.map((edge) => (
                    <button
                      type="button"
                      key={edge.id}
                      className="edge-item"
                      onClick={() => setSelected(edge.source)}
                      title="Select source domain"
                    >
                      <span className="edge-pair">
                        <span
                          className="legend-dot"
                          style={{ background: CATEGORY_COLORS[domainCategory(edge.source)] }}
                        />
                        <span className="edge-domain">{truncate(edge.source, 20)}</span>
                        <Icon name="arrow" size={12} />
                        <span
                          className="legend-dot"
                          style={{ background: CATEGORY_COLORS[domainCategory(edge.target)] }}
                        />
                        <span className="edge-domain">{truncate(edge.target, 20)}</span>
                      </span>
                      <span className="edge-weight">×{edge.weight}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="side-tip">
                <Icon name="info" size={14} />
                <span>
                  Only journeys {from ? 'in the selected range' : 'stored locally'} are counted. Direct address-bar
                  visits have no incoming edge.
                </span>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
