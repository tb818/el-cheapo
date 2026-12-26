/**
 * The web app manifest. On a trip page it opens on that trip, because an iPhone gives the installed
 * app its own storage: without this, a freshly installed app would open knowing nothing.
 */
export function GET(request: Request): Response {
  const params = new URL(request.url).searchParams
  const trip = params.get('trip') ?? ''
  const me = params.get('me') ?? ''
  const valid = /^[A-Za-z0-9]{22}$/.test(trip)
  const start = valid ? `/t/${trip}${/^[A-Za-z0-9_-]{4,40}$/.test(me) ? `?me=${me}` : ''}` : '/'
  return new Response(JSON.stringify({
    id: '/', name: 'El Cheapo', short_name: 'El Cheapo', description: 'Split trip costs without the arguments',
    start_url: start, scope: '/', display: 'standalone', background_color: '#ffe11a', theme_color: '#ffe11a',
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }), { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-store' } })
}
