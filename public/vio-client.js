import { Matrix4 } from "./lib/three.js";
export class Tracker {
  constructor(sensors) {
    this.sensors = sensors;
    this.seq = 0;
    this.map = 0;
    this.worker = new Worker(new URL("./vio-worker.js?v=118", import.meta.url));
    this.worker.onmessage = ({ data }) => {
      const p = this.pending;
      if (!p || p.id !== data.id || p.map !== data.map) return;
      clearTimeout(p.timer);
      if (data.ready)
        this.bitmap =
          !!data.bitmapSupport && typeof createImageBitmap === "function";
      this.pending = null;
      if (data.error) p.reject(Error(data.error));
      else p.resolve(data);
    };
    this.worker.onerror = (e) => this.clear(e.message || "定位线程不可用");
  }
  call(body, transfer = []) {
    if (this.pending) throw Error("定位帧未完成");
    const id = ++this.seq,
      map = this.map;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.clear("定位线程响应超时"),
        body.init ? 30000 : 5000,
      );
      this.pending = { id, map, resolve, reject, timer };
      try {
        this.worker.postMessage({ id, map, ...body }, transfer);
      } catch (e) {
        clearTimeout(timer);
        this.pending = null;
        reject(e);
      }
    });
  }
  async frame(
    ctx,
    stamp,
    lockPose,
    paper = false,
    learn = false,
    measured = null,
    gpu = false,
  ) {
    if (lockPose && !paper) this.map++;
    const { width: w, height: h } = ctx.canvas;

    const { orientation, ...timing } = stamp;
    const heading =
      orientation === undefined ? this.sensors.heading?.() : orientation;
    const body = {
      heading: heading && {
        kind: heading.kind,
        q: heading.q.toArray(),
        time: heading.time,
      },

      learn,
      measured: measured?.elements,
      ...timing,
      sensorAngle: this.sensors.sensorAngle,
      paper,
      seed: paper ? lockPose?.elements : null,
      lock: paper ? null : lockPose?.elements,
      samples: this.sensors.samples.slice(-64),
    };
    let r;
    if (gpu && this.bitmap) {
      let image;
      try {
        image = await createImageBitmap(ctx.canvas);
        r = await this.call({ ...body, image }, [image]);
        if (r.retry) {
          r = null;
          this.bitmap = false;
        }
      } catch (e) {
        image?.close();
        if (image && e.name !== "DataCloneError") throw e;
        this.bitmap = false;
      }
    }
    if (!r) {
      const rgba = ctx.getImageData(0, 0, w, h).data;
      r = await this.call({ ...body, rgba }, [rgba.buffer]);
    }
    if (r.pose) r.pose = new Matrix4().fromArray(r.pose);
    if (!paper) this.stats = r;
    return r;
  }
  clear(reason = "追踪已停止") {
    this.worker.terminate();
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(Error(reason));
      this.pending = null;
    }
  }
}
