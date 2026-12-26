// Draws the app icons with Chrome. Only needed when the design changes: node scripts/icons.mjs
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const font = readFileSync('node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2').toString('base64')
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
for (const [name, size, scale] of [['192', 192, 1], ['512', 512, 1], ['apple', 180, 1], ['maskable', 512, 0.78]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>@font-face{font-family:B;src:url(data:font/woff2;base64,${font})}
    body{margin:0;background:#ffe11a;height:100vh;display:grid;place-items:center;overflow:hidden}
    div{position:relative;font:700 ${size * scale * 0.95}px/0.8 B;color:#14130d}
    i{position:absolute;left:-30%;right:-30%;top:46%;height:9%;background:#d9141b;transform:rotate(-24deg)}</style><div>£<i></i></div>`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `public/icons/${name}.png` })
}
await browser.close()
