import { ImageResponse } from 'next/og'

export const runtime = 'edge'

export const alt = 'Bobbinry — Start with a blank page. Add only the tools you need.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const WRAPS = Array.from({ length: 11 }, (_, i) => 128 + i * 36)

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 96px',
          background: '#f5f7f5',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', width: '660px' }}>
          <div style={{ fontSize: '36px', color: '#1e716b', marginBottom: '28px' }}>Bobbinry</div>
          <div style={{ fontSize: '68px', lineHeight: 1.12, letterSpacing: '-2px', color: '#161e1d' }}>
            Start with a blank page. Add only the tools you need.
          </div>
          <div style={{ fontSize: '28px', color: '#4b5651', marginTop: '32px' }}>
            Write, plan and publish your stories.
          </div>
        </div>
        <svg width="290" height="560" viewBox="0 0 290 560">
          <rect x="45" y="70" width="200" height="420" fill="#14514c" />
          {WRAPS.map(y => (
            <path key={y} d={`M45 ${y}L245 ${y - 24}`} stroke="#3c9088" strokeWidth="22" />
          ))}
          <rect x="10" y="40" width="270" height="52" rx="10" fill="#8b7355" />
          <rect x="10" y="468" width="270" height="52" rx="10" fill="#8b7355" />
        </svg>
      </div>
    ),
    { ...size }
  )
}
