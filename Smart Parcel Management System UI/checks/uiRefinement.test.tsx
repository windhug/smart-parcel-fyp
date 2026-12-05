import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Field } from "../src/ui/common.tsx"

test("field errors preserve existing descriptions and connect label, hint and error", () => {
  const html = renderToStaticMarkup(
    <Field label="Tracking number" hint="Use the registered identifier." error="This identifier is already used.">
      <input id="tracking" aria-describedby="external-note" />
    </Field>,
  )
  assert.match(html, /for="tracking"/)
  assert.match(html, /aria-describedby="external-note tracking-hint tracking-error"/)
  assert.match(html, /aria-invalid="true"/)
  assert.match(html, /id="tracking-hint"/)
  assert.match(html, /id="tracking-error"[^>]*role="alert"/)
})

test("optional labels stay accessible and clean controls do not claim an error", () => {
  const html = renderToStaticMarkup(<Field label="Category" optional><input /></Field>)
  assert.match(html, /\(optional\)/)
  assert.doesNotMatch(html, /aria-hidden|aria-invalid|role="alert"/)
  const id = html.match(/<input id="([^"]+)"/)?.[1]
  assert.ok(id)
  assert.ok(html.includes(`for="${id}"`))
})

function luminance(hex: string) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
}

function contrast(a: string, b: string) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + .05) / (dark + .05)
}

test("Parcel Guardian palette meets its intended contrast targets", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  function token(name: string) {
    const value = css.match(new RegExp(`--${name}:\\s*(#[\\da-f]{6})`, "i"))?.[1]
    assert.ok(value, name)
    return value
  }

  const paper = token("pg-paper")
  const canvas = token("pg-canvas")
  const tint = token("pg-tint")
  const secondary = token("color-text-secondary")
  for (const background of ["#ffffff", paper, canvas, tint])
    assert.ok(contrast(secondary, background) >= 4.5, `${secondary} on ${background}`)
  assert.ok(contrast(token("color-control-border"), paper) >= 3)
  assert.ok(contrast(token("pg-accent"), paper) >= 4.5)
  assert.ok(contrast(token("pg-accent-text"), canvas) >= 4.5)
  assert.ok(contrast(token("pg-ink"), "#ffffff") >= 7)
})
