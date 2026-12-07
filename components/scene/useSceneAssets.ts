'use client'

import { Assets, type Texture } from 'pixi.js'
import { useEffect, useState } from 'react'

import { isDrawnObject } from './hotspots'
import { decodeMask, type SceneManifest } from '@/lib/scene-manifest'

export type LoadedObject = {
  id: string
  /**
   * Null for an object that is measured but never drawn.
   *
   * The billboard is the only one: its screen is no longer painted into the city, so
   * the object exists to say where that screen is and the carousel fills it
   * (`components/scene/hotspots.ts` § `drawn`). Skipping the upload matters more than
   * it looks — an object's art is a full 2560 x 1440 frame, which is about 15 MB of
   * video memory each once decoded, however small the file is on disk.
   */
  texture: Texture | null
  /**
   * The pre-blurred copy that lights up on hover, at a quarter of the canvas.
   *
   * Drawn behind the object with additive blending, scaled back to full size. The
   * GPU's bilinear upscale costs nothing and is itself a blur, so a quarter-size
   * texture is indistinguishable from a full-size one once it has been blurred.
   *
   * Null alongside `texture`, and for the same reason.
   */
  glow: Texture | null
  /** Decoded alpha mask cells, one byte per cell. Always present: this is the hit area. */
  cells: Uint8Array
}

export type SceneAssets = {
  manifest: SceneManifest
  layerTextures: Map<string, Texture>
  objects: Map<string, LoadedObject>
}

export type SceneAssetsState =
  | { status: 'loading' }
  | { status: 'ready'; assets: SceneAssets }
  | { status: 'error'; error: string }

/**
 * Fetch the manifest and load every texture it names.
 *
 * Textures go through `Assets.load`, which resolves *after* GPU upload. That is the
 * difference that matters: the old site guarded on `img.complete`, which reports
 * whether a resource downloaded and stays true even after the browser has discarded
 * the decoded bitmap — so the guard passed and the draw stalled. See
 * docs/ANIMATION.md.
 *
 * WebP is used where the browser supports it, with the PNG fallback otherwise. The
 * manifest carries both.
 */
export function useSceneAssets(): SceneAssetsState {
  const [state, setState] = useState<SceneAssetsState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const response = await fetch('/scene/manifest.json')
        if (!response.ok) {
          throw new Error(
            `manifest.json is missing (${response.status}). Run \`npm run art\`.`,
          )
        }

        const manifest = (await response.json()) as SceneManifest
        const webp = await supportsWebP()
        const pick = (image: { src: string; fallback: string }) =>
          webp ? image.src : image.fallback

        const drawnObjects = manifest.objects.filter((object) => isDrawnObject(object.id))

        const sources = [
          ...manifest.layers.map(pick),
          ...drawnObjects.map(pick),
          ...drawnObjects.map((object) => pick(object.glow)),
        ]

        // One call, so Pixi batches the uploads rather than thrashing per texture.
        const loaded: Record<string, Texture> = sources.length
          ? await Assets.load(sources)
          : {}

        if (cancelled) return

        const layerTextures = new Map<string, Texture>()
        for (const layer of manifest.layers) {
          const texture = loaded[pick(layer)]
          if (texture) layerTextures.set(layer.id, texture)
        }

        // A measured-only object still gets an entry, because the entry is what makes
        // it clickable: hit testing reads `cells` and never the texture.
        const objects = new Map<string, LoadedObject>()
        for (const object of manifest.objects) {
          const drawn = isDrawnObject(object.id)
          const texture = drawn ? (loaded[pick(object)] ?? null) : null
          const glow = drawn ? (loaded[pick(object.glow)] ?? null) : null
          if (drawn && (!texture || !glow)) continue
          objects.set(object.id, {
            id: object.id,
            texture,
            glow,
            cells: decodeMask(object.mask),
          })
        }

        setState({
          status: 'ready',
          assets: { manifest, layerTextures, objects },
        })
      } catch (error) {
        if (cancelled) return
        setState({
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  return state
}

let webpSupport: Promise<boolean> | null = null

/**
 * Decode a 1x1 WebP once per session and cache the answer.
 *
 * Exported because the billboard loads its own textures — the post images are
 * content, not scene art, and arrive from a different manifest — and a second copy
 * of this test would be a second answer to the same question.
 */
export function supportsWebP(): Promise<boolean> {
  webpSupport ??= new Promise<boolean>((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image.width === 1)
    image.onerror = () => resolve(false)
    image.src =
      'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='
  })
  return webpSupport
}
