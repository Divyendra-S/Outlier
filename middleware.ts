// Vercel runs this in front of the static site (Routing Middleware). A chat app's link preview reads the page's meta tags
// and never runs the game, so an invite link (/?room=ABCD) gets its own here: it says join, with the room's code.
export const config = { matcher: '/' }

const swap = (html: string, key: string, value: string) =>
  html.replace(new RegExp(`((?:name|property)="${key}" content=")[^"]*`), `$1${value}`)

export default async function middleware(req: Request) {
  const url = new URL(req.url)
  const code = url.searchParams.get('room')?.trim().toUpperCase()
  if (!code || !/^[A-Z]{4}$/.test(code)) return // anything else gets the plain page
  const page = await fetch(new URL('/index.html', url))
  if (!page.ok) return
  const title = `Join room ${code} on Outlier`
  const blurb = `You're invited to a round of Outlier. Join the crew, finish your tasks and vote out the saboteur. Free in your browser, no download.`
  let html = (await page.text()).replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
  for (const key of ['og:title', 'twitter:title']) html = swap(html, key, title)
  for (const key of ['description', 'og:description', 'twitter:description']) html = swap(html, key, blurb)
  html = swap(html, 'og:url', `https://play.outlier.site/?room=${code}`)
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' } })
}
