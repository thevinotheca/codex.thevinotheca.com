import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// The icons a phone and a browser are told of, read out of the manifest and
// the page as they stand: each file named is there, is a PNG, and is the
// size it is said to be. Nothing here names a file of its own.

const at = (path: string) => new URL(`../${path}`, import.meta.url)

// A PNG's width and height, from its header.
function sizeOf(file: URL): [number, number] {
  const bytes = readFileSync(file)
  assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG', `${file.pathname} is not a PNG`)
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

interface Icon {
  src: string
  sizes: string
  type: string
  purpose: string
}

const manifest = JSON.parse(readFileSync(at('public/manifest.webmanifest'), 'utf8')) as {
  name: string
  short_name: string
  icons: Icon[]
}

test('the manifest names icons that are there, at the sizes it gives', () => {
  assert.ok(manifest.icons.length > 0)
  for (const icon of manifest.icons) {
    const [width, height] = icon.sizes.split('x').map(Number)
    assert.deepEqual(sizeOf(at(`public${icon.src}`)), [width, height], icon.src)
    assert.equal(icon.type, 'image/png')
  }
  // What a phone asks for before it will offer the application: one icon of
  // each of the two sizes, and one it may cut to its own shape.
  const sizes = manifest.icons.filter((i) => i.purpose === 'any').map((i) => i.sizes)
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'))
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'))
})

test('the page names icons that are there, and carries the name the manifest does', () => {
  const page = readFileSync(at('index.html'), 'utf8')
  const links = [...page.matchAll(/<link rel="(icon|apple-touch-icon)"[^>]*href="([^"]+)"[^>]*>/g)]
  assert.ok(links.some(([, rel]) => rel === 'icon') && links.some(([, rel]) => rel === 'apple-touch-icon'))
  for (const [tag, , href] of links) {
    const [width, height] = sizeOf(at(`public${href}`))
    assert.equal(width, height, href)
    const said = /sizes="(\d+)x(\d+)"/.exec(tag)
    if (said) assert.deepEqual([width, height], [Number(said[1]), Number(said[2])], href)
  }
  const title = /<meta name="apple-mobile-web-app-title" content="([^"]+)"/.exec(page)
  assert.equal(title?.[1], manifest.short_name)
  assert.equal(manifest.name, manifest.short_name)
})
