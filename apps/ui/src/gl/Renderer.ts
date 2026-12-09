// Visor WebGL2: aplica el color (LUT 3D que calcula el motor, la misma fórmula que la exportación)
// y el enderezado en tiempo real, sobre un fotograma o sobre el video que se reproduce.
/* eslint-disable */
export class Renderer {
  c: HTMLCanvasElement; gl!: WebGL2RenderingContext; pr!: WebGLProgram; imgTex!: WebGLTexture | null; lutTex!: WebGLTexture | null;
  uSplit: any; uN: any; uRot: any; uZoom: any; uAspect: any; N = 0;
  split = 0; rot = 0; hasImg = false; hasLut = false;
  constructor(canvas: HTMLCanvasElement) {
    this.c = canvas;
    const gl = (this.gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true })!);
    if (!gl) { alert("Tu navegador no soporta WebGL2"); return; }
    const vs = `#version 300 es
      in vec2 p; out vec2 uv;
      void main(){ uv = vec2((p.x+1.)*.5, 1.-(p.y+1.)*.5); gl_Position = vec4(p,0.,1.); }`;
    const fs = `#version 300 es
      precision highp float; precision highp sampler3D;
      in vec2 uv; out vec4 o;
      uniform sampler2D img; uniform sampler3D lut; uniform float split; uniform float N;
      uniform float rot; uniform float zoom; uniform float aspect;
      void main(){
        // enderezar: gira alrededor del centro (positivo = horario) y amplía para no mostrar bordes
        vec2 p = (uv - .5) * vec2(aspect, 1.);
        float cs = cos(rot), sn = sin(rot);
        vec2 q = vec2(cs*p.x + sn*p.y, -sn*p.x + cs*p.y) / zoom;
        vec3 c = texture(img, q / vec2(aspect, 1.) + .5).rgb;
        if (uv.x >= split) c = texture(lut, c * ((N-1.)/N) + .5/N).rgb;
        o = vec4(c, 1.);
      }`;
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
    const pr = (this.pr = gl.createProgram()!);
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(pr); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.imgTex = gl.createTexture(); this.lutTex = gl.createTexture();
    gl.uniform1i(gl.getUniformLocation(pr, "img"), 0); gl.uniform1i(gl.getUniformLocation(pr, "lut"), 1);
    this.uSplit = gl.getUniformLocation(pr, "split"); this.uN = gl.getUniformLocation(pr, "N");
    this.uRot = gl.getUniformLocation(pr, "rot"); this.uZoom = gl.getUniformLocation(pr, "zoom"); this.uAspect = gl.getUniformLocation(pr, "aspect");
      }
  setImage(img: HTMLImageElement) {
    const gl = this.gl;
    this.c.width = img.naturalWidth; this.c.height = img.naturalHeight;
    gl.viewport(0, 0, this.c.width, this.c.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.hasImg = true; this.draw();
  }
  setVideo(v: HTMLVideoElement) {
    const gl = this.gl;
    if (this.c.width !== v.videoWidth || this.c.height !== v.videoHeight) {
      this.c.width = v.videoWidth; this.c.height = v.videoHeight; gl.viewport(0, 0, this.c.width, this.c.height);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, v);
    this.hasImg = true; this.draw();
  }
  setLut(bytes: Uint8Array, n: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, n, n, n, 0, gl.RGB, gl.UNSIGNED_BYTE, bytes);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_3D, k, v);
    this.N = n; this.hasLut = true; this.draw();
  }
  draw() {
    if (!this.hasImg || !this.hasLut) return;
    const gl = this.gl; gl.useProgram(this.pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1f(this.uSplit, this.split); gl.uniform1f(this.uN, this.N);
    const asp = this.c.width / this.c.height, a = Math.abs(this.rot) * Math.PI / 180;
    gl.uniform1f(this.uRot, this.rot * Math.PI / 180); gl.uniform1f(this.uAspect, asp);
    gl.uniform1f(this.uZoom, Math.cos(a) + Math.max(asp, 1 / asp) * Math.sin(a));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
