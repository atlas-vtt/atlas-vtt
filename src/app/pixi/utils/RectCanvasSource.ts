import { CanvasSource, ExtensionType, extensions, glUploadImageResource, type GLTextureUploader } from 'pixi.js';

/** A box of whole canvas pixels. */
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A canvas texture that can take only the part of its canvas that changed (`updateRect`). PIXI
 * uploads a canvas whole at every `update`, and has no partial upload for one.
 */
export class RectCanvasSource extends CanvasSource {
  private pending: PixelRect | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    super({ resource: canvas });
  }

  /** The part of the canvas the upload under way takes; null while none is under way, or for the whole canvas. */
  get changedRect(): PixelRect | null {
    return this.pending;
  }

  /**
   * Uploads `rect` of the canvas, where the texture holds the rest of it already. Where it cannot
   * (no texture on the GPU yet, one of another size, a context restored), the canvas goes whole.
   */
  updateRect(rect: PixelRect): void {
    this.pending = rect;
    try {
      this.update();
    } finally {
      this.pending = null;
    }
  }
}

/** Whether the texture on the GPU has the canvas' size, texel for pixel: only then can a part of it be replaced. */
function holdsCanvas(source: CanvasSource, texture: { readonly width: number; readonly height: number }): boolean {
  return texture.width === source.pixelWidth && texture.height === source.pixelHeight
    && source.pixelWidth === source.resourceWidth && source.pixelHeight === source.resourceHeight;
}

/**
 * PIXI's image uploader, which takes a `RectCanvasSource`'s changed part alone. WebGL 2 reads a part
 * of a canvas through its unpack skips; WebGL 1 cannot, and takes the whole canvas.
 */
const imageUploader: GLTextureUploader = {
  id: 'image',
  upload(source, glTexture, gl, webGLVersion, targetOverride, forceAllocation) {
    const partial = source instanceof RectCanvasSource && webGLVersion === 2 && targetOverride === undefined && !forceAllocation && holdsCanvas(source, glTexture);
    const rect = partial ? source.changedRect : null;
    if (!partial || !rect) {
      glUploadImageResource.upload(source, glTexture, gl, webGLVersion, targetOverride, forceAllocation);
      return;
    }
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, rect.x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, rect.y);
    try {
      gl.texSubImage2D(glTexture.target, 0, rect.x, rect.y, rect.width, rect.height, glTexture.format, glTexture.type, source.canvas);
    } finally {
      // Every other upload reads its source from the start
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    }
  },
};

// Under the name of PIXI's own image uploader, whose work it does for every other source: a renderer
// made before this registration, which has PIXI's alone, still uploads the canvas whole and never nothing.
extensions.add({ type: ExtensionType.TextureUploaderWebGL, name: 'image', ref: imageUploader });
