import { sheet } from '../site.js'

// SVG documents let Chromium play the Unity animations embedded in these sheets.
// The demand sheet also needs a document for its interactive controls.
const embeddedHeights = {
  '01': 1100,
  '02': 936,
  '05': 1752,
  '06': 1343,
  '11': 816,
  '12': 1060,
  '13': 1220,
}

/** A short introduction followed by the full-width concept sheet. */
export default function Sheet({ art }) {
  const embeddedHeight = embeddedHeights[art.id]
  return (
    <section id={`sheet-${art.id}`} className="sheet" data-reveal style={{ '--accent': art.accent }}>
      <div className="sheet__intro">
        <p>{art.lead}</p>
      </div>
      {embeddedHeight ? (
        <div className="sheet__art">
          <object className="sheet__interactive" data={sheet(art.file)} type="image/svg+xml"
            style={{ aspectRatio: `1600 / ${embeddedHeight}` }} aria-label={art.alt}>
            <img src={sheet(art.file)} alt={art.alt} loading="lazy" />
          </object>
        </div>
      ) : (
        <div className="sheet__art">
          <img src={sheet(art.file)} alt={art.alt} loading="lazy" decoding="async" />
        </div>
      )}
    </section>
  )
}
