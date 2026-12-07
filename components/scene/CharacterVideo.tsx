'use client'

import { extend } from '@pixi/react'
import { Container, Mesh, PlaneGeometry, Shader, VideoSource } from 'pixi.js'
import { useEffect, useRef } from 'react'

import type { ManifestCharacter } from '@/lib/scene-manifest'

extend({ Container })

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}
`

/**
 * Colour from the top half of the video, alpha from the grey bottom half.
 *
 * Each sample is clamped half a texel short of the seam between the halves, or the
 * bottom row of colour would read the top row of the mask through bilinear
 * filtering, and vice versa — a faint line along the crop's edges.
 *
 * The mask's floor is lifted slightly: H.264 brings black back as a value or two
 * above zero, and over the whole crop that is a visibly darker rectangle.
 *
 * Output is premultiplied, and so is `uColor` (the mesh's alpha), which is what lets
 * the reduced-motion crossfade dim the character with the rest of the room.
 */
const FRAGMENT = `
in vec2 vUV;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uColor;
uniform float uHalfTexel;

void main() {
  float y = vUV.y * 0.5;
  vec3 colour = texture(uTexture, vec2(vUV.x, min(y, 0.5 - uHalfTexel))).rgb;
  float alpha = texture(uTexture, vec2(vUV.x, max(y + 0.5, 0.5 + uHalfTexel))).r;
  alpha = clamp((alpha - 0.02) / 0.96, 0.0, 1.0);
  finalColor = vec4(colour * alpha, alpha) * uColor;
}
`

/**
 * The character: Henry's animation, looping in the room.
 *
 * A video rather than a texture per frame (docs/ANIMATION.md § How character
 * animation ships now). Placed at the manifest's `rect`, which is where the
 * animation's content sits on the canvas, inside the room band so it travels with
 * the floor as the camera pans.
 *
 * Imperative for the same reason as the billboard's projection: the mesh takes a
 * custom shader through its constructor, which the React bridge cannot set as a
 * property, and the mesh is one object for the life of the scene.
 *
 * Pauses whenever the scene is not being drawn, so a hidden tab decodes nothing. With
 * reduced motion it holds the first frame rather than disappearing: the character is
 * part of the room, and "less travel, never less site" (docs/DESIGN.md).
 */
export function CharacterVideo({
  spec,
  reducedMotion,
}: {
  spec: ManifestCharacter
  reducedMotion: boolean
}) {
  const hostRef = useRef<Container | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    video.src = spec.src
    videoRef.current = video

    let built: {
      mesh: Mesh<PlaneGeometry, Shader>
      geometry: PlaneGeometry
      shader: Shader
      source: VideoSource
    } | null = null

    // Handed to Pixi only once it has a frame. Given a video that is still loading,
    // `VideoSource` calls `load()` on it, which cancels a `play()` already in flight —
    // the character sat on its first frame. Waiting also means the first draw is
    // never an empty texture.
    const onData = () => {
      // Playback is the effect below's job, so Pixi never starts the video itself.
      const source = new VideoSource({ resource: video, autoPlay: false })
      const geometry = new PlaneGeometry({
        width: spec.rect.width,
        height: spec.rect.height,
        verticesX: 2,
        verticesY: 2,
      })
      const shader = Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: {
          uTexture: source,
          characterUniforms: { uHalfTexel: { value: 0.5 / video.videoHeight, type: 'f32' } },
        },
      })
      const mesh = new Mesh({ geometry, shader })
      mesh.label = 'character'
      mesh.position.set(spec.rect.x, spec.rect.y)
      host.addChild(mesh)
      built = { mesh, geometry, shader, source }
    }
    video.addEventListener('loadeddata', onData, { once: true })

    return () => {
      video.removeEventListener('loadeddata', onData)
      video.pause()
      if (built) {
        host.removeChild(built.mesh)
        built.mesh.destroy()
        built.geometry.destroy()
        built.shader.destroy()
        built.source.destroy()
      }
      // Releases the decoder and the download; a detached element alone keeps both.
      video.removeAttribute('src')
      video.load()
      videoRef.current = null
    }
  }, [spec])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    // A refused play is ignored on purpose. iOS in Low Power Mode refuses autoplay
    // even muted, and the room without the character moving is the right fallback.
    const ignore = () => {}

    const sync = () => {
      if (document.hidden) {
        video.pause()
      } else if (reducedMotion) {
        // Played and stopped rather than just left paused, because iOS will not load
        // a frame of a video that has never been asked to play.
        void video.play().then(() => {
          video.pause()
          video.currentTime = 0
        }, ignore)
      } else {
        void video.play().catch(ignore)
      }
    }

    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [spec, reducedMotion])

  return <pixiContainer ref={hostRef} label="character" />
}
