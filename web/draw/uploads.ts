// How decoded pictures get to the graphics side the quickest.

/** Whether pictures get to the graphics side sooner plane by plane, as where the processor plays its part. Tried with one picture. */
export const slowUploads = (gl: WebGL2RenderingContext, f: VideoFrame): boolean => {
  const t = gl.createTexture(), one = new Uint8Array(4), frame = gl.createFramebuffer(), done = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); gl.bindFramebuffer(gl.FRAMEBUFFER, null) }
  gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); let best = Infinity
  for (let i = 0; i < 2; i++) { const a = performance.now(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f); done(); best = Math.min(best, performance.now() - a) }
  gl.deleteFramebuffer(frame); gl.deleteTexture(t); return best > 4 * f.displayWidth * f.displayHeight / 2e6
}
