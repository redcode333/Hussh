import type { Asset, CaseView } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { toolName } from '../words.ts';
import { Loaded, Panel } from './ui.tsx';

/** How far one asset has got: the furthest any one person is, or an open case if that is further. */
function progress(asset: Asset, cases: CaseView[]) {
  const raised = cases
    .filter((c) => c.kind === 'whispers' && c.status !== 'closed' && c.assets.includes(asset.name))
    .sort((a, b) => b.shared - a.shared)[0];
  const top = asset.furthest;
  return raised && raised.shared >= (top?.shared ?? 0)
    ? { shared: raised.shared, destination: raised.destination, raised: true }
    : { shared: top?.shared ?? 0, destination: top?.destination ?? '', raised: false };
}

export function WhispersMap({ detailed = false }: { detailed?: boolean }) {
  const load = useLoad(async (api) => {
    const [assets, cases, trust] = await Promise.all([api.assets(), api.cases(), api.trust()]);
    return { assets, cases, trust };
  });
  return (
    <Panel label="Whispers" className="whispers">
      <div>
        <h2>Whispers</h2>
        <p className="muted">Small pastes that add up to one system. One square per piece.</p>
      </div>
      <Loaded load={load} empty={[(d) => d.assets.length === 0, 'No assets are registered yet.']}>
        {({ assets, cases, trust }) =>
          assets.map((asset) => {
            const { shared, destination, raised } = progress(asset, cases);
            const ratio = shared / asset.pieces.length;
            const tone = ratio >= 0.75 ? 'red' : 'amber';
            return (
              <div key={asset.name} className="asset">
                <div className="asset-head">
                  <span>{asset.name}</span>
                  <span className={ratio >= 0.5 ? tone : 'muted'}>
                    {shared} of {asset.pieces.length}
                    {ratio >= 0.5 ? ` · ${toolName(destination, trust)}` : ''}
                  </span>
                </div>
                <div className="cells" aria-hidden="true">
                  {asset.pieces.map((piece, i) => (
                    <span key={piece.name} className={i < shared ? `cell-${tone}` : ''} />
                  ))}
                </div>
                {detailed && (
                  <p className="muted">
                    Criticality {asset.criticality} of 3. Pieces: {asset.pieces.map((p) => p.name).join(', ')}.
                    {raised ? ' A case is raised.' : ''}
                  </p>
                )}
              </div>
            );
          })
        }
      </Loaded>
    </Panel>
  );
}
