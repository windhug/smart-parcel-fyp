import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Field, StatusBadge, statusLabels } from "../src/ui/common.tsx"
import type { ParcelStatus } from "../src/phase2/api.ts"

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

function palette() {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  return (name: string) => {
    const value = css.match(new RegExp(`--${name}:\\s*(#[\\da-f]{6})`, "i"))?.[1]
    assert.ok(value, name)
    return value
  }
}

test("Parcel Guardian palette meets its intended contrast targets", () => {
  const token = palette()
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

test("parcel and notification tones have distinct, readable foreground and background pairs", () => {
  const token = palette()
  const tones = ["amber", "blue", "green", "plum", "red", "slate"]
  for (const suffix of ["ink", "bg"])
    assert.equal(new Set(tones.map((tone) => token(`status-${tone}-${suffix}`))).size, tones.length)
  for (const tone of tones)
    assert.ok(contrast(token(`status-${tone}-ink`), token(`status-${tone}-bg`)) >= 4.5, tone)

  const statusTones: Record<ParcelStatus, string> = {
    PENDING: "amber", VERIFIED: "blue", READY_FOR_COLLECTION: "green", COLLECTED: "plum",
  }
  for (const status of Object.keys(statusTones) as ParcelStatus[]) {
    const html = renderToStaticMarkup(<StatusBadge status={status} />)
    assert.match(html, new RegExp(`tone-${statusTones[status]}`))
    assert.ok(html.includes(`data-status="${status}"`))
    assert.ok(html.includes(statusLabels[status]))
  }
})
