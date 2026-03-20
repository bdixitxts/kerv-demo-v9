/**
 * browserDetector.js
 *
 * Real object detection using TensorFlow.js COCO-SSD — runs entirely in the
 * browser, no Python or server-side ML needed. Works on Vercel + Render.
 *
 * Flow:
 *   1. Load COCO-SSD model (cached after first load)
 *   2. Seek video to N sample timestamps
 *   3. Draw each frame onto a canvas
 *   4. Run model.detect(canvas) → get bounding boxes + labels
 *   5. Merge detections by label across the timeline
 *   6. Return metadata in the same format as detect.py output
 *
 * COCO-SSD detects 80 classes: person, car, bottle, cup, laptop, cell phone,
 * chair, cake, pizza, knife, fork, bowl, dining table, book, clock, etc.
 * This covers food/kitchen videos very well.
 */

// ── Category taxonomy matching detect.py ────────────────────────────────────
const CATEGORY_MAP = {
  person: 'people', tie: 'fashion', backpack: 'accessories',
  umbrella: 'accessories', handbag: 'accessories', clock: 'accessories',
  suitcase: 'travel', bicycle: 'transport', car: 'transport',
  motorcycle: 'transport', airplane: 'transport', bus: 'transport',
  train: 'transport', truck: 'transport', boat: 'transport',
  laptop: 'technology', mouse: 'technology', keyboard: 'technology',
  'cell phone': 'technology', tv: 'technology', remote: 'technology',
  chair: 'home', couch: 'home', bed: 'home', 'dining table': 'home',
  toilet: 'home', bench: 'home', vase: 'home', 'potted plant': 'home',
  refrigerator: 'appliances', microwave: 'appliances', oven: 'appliances',
  toaster: 'appliances', sink: 'appliances',
  bottle: 'kitchen', 'wine glass': 'kitchen', cup: 'kitchen',
  fork: 'kitchen', knife: 'kitchen', spoon: 'kitchen', bowl: 'kitchen',
  banana: 'food', apple: 'food', sandwich: 'food', orange: 'food',
  broccoli: 'food', carrot: 'food', 'hot dog': 'food', pizza: 'food',
  donut: 'food', cake: 'food',
  'sports ball': 'sports', 'baseball bat': 'sports', skateboard: 'sports',
  surfboard: 'sports', 'tennis racket': 'sports', snowboard: 'sports',
  skis: 'sports', kite: 'sports', frisbee: 'sports',
  bird: 'animals', cat: 'animals', dog: 'animals', horse: 'animals',
  sheep: 'animals', cow: 'animals', elephant: 'animals', bear: 'animals',
  zebra: 'animals', giraffe: 'animals',
  book: 'media', scissors: 'tools',
  'traffic light': 'infrastructure', 'fire hydrant': 'infrastructure',
  'stop sign': 'infrastructure',
};

const CATEGORY_META = {
  people:        { icon: '👤', color: '#7c3aed', label: 'People' },
  fashion:       { icon: '👔', color: '#ec4899', label: 'Fashion' },
  technology:    { icon: '💻', color: '#3b82f6', label: 'Technology' },
  transport:     { icon: '🚗', color: '#6366f1', label: 'Transport' },
  accessories:   { icon: '👜', color: '#f59e0b', label: 'Accessories' },
  home:          { icon: '🛋', color: '#10b981', label: 'Home & Living' },
  appliances:    { icon: '🔌', color: '#06b6d4', label: 'Appliances' },
  kitchen:       { icon: '🍽', color: '#f97316', label: 'Kitchen' },
  food:          { icon: '🍕', color: '#84cc16', label: 'Food & Drink' },
  sports:        { icon: '⚽', color: '#ef4444', label: 'Sports & Fitness' },
  travel:        { icon: '✈', color: '#8b5cf6', label: 'Travel' },
  animals:       { icon: '🐾', color: '#a3e635', label: 'Animals' },
  media:         { icon: '📚', color: '#64748b', label: 'Media' },
  tools:         { icon: '✂', color: '#78716c', label: 'Tools' },
  infrastructure:{ icon: '🚦', color: '#94a3b8', label: 'Infrastructure' },
  general:       { icon: '📦', color: '#94a3b8', label: 'General' },
};

function getCategory(label) {
  return CATEGORY_MAP[label.toLowerCase()] || 'general';
}

function getCategoryMeta(category) {
  return CATEGORY_META[category] || CATEGORY_META.general;
}

// ── Crop a canvas region to base64 JPEG ─────────────────────────────────────
function cropToBase64(sourceCanvas, x, y, w, h, pad = 12, maxSize = 200) {
  const cx = Math.max(0, x - pad);
  const cy = Math.max(0, y - pad);
  const cw = Math.min(sourceCanvas.width  - cx, w + pad * 2);
  const ch = Math.min(sourceCanvas.height - cy, h + pad * 2);

  const out = document.createElement('canvas');
  const scale = maxSize / Math.max(cw, ch);
  out.width  = scale < 1 ? Math.round(cw * scale) : cw;
  out.height = scale < 1 ? Math.round(ch * scale) : ch;

  out.getContext('2d').drawImage(sourceCanvas, cx, cy, cw, ch, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.82);
}

// ── Main detector class ──────────────────────────────────────────────────────
let _modelCache = null;

export class BrowserDetector {
  constructor() {
    this.model = null;
    this.canvas = document.createElement('canvas');
    this.ctx    = this.canvas.getContext('2d');
  }

  async loadModel(onProgress) {
    if (_modelCache) { this.model = _modelCache; return; }
    onProgress?.('Loading detection model…', 5);
    // Dynamic import so TF.js only loads when detection is needed
    const [tf, cocoSsd] = await Promise.all([
      import('@tensorflow/tfjs'),
      import('@tensorflow-models/coco-ssd'),
    ]);
    onProgress?.('Initialising neural network…', 15);
    this.model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    _modelCache = this.model;
    onProgress?.('Model ready', 20);
  }

  /**
   * Detect objects in a video element across multiple timestamps.
   *
   * @param {HTMLVideoElement} videoEl
   * @param {number}           duration  - video duration in seconds
   * @param {Function}         onProgress(message, pct)
   * @param {string}           mode      - 'fast'|'balanced'|'quality'
   * @returns {Object}  metadata in the same format as detect.py output
   */
  async detectVideo(videoEl, duration, onProgress, mode = 'balanced') {
    await this.loadModel(onProgress);

    // Sample rate by mode
    const everyN = mode === 'fast' ? 4 : mode === 'quality' ? 2 : 3; // seconds between samples
    const minConf = mode === 'quality' ? 0.30 : 0.38;

    // Build timestamp array
    const timestamps = [];
    for (let t = 0.5; t < duration - 0.5; t += everyN) {
      timestamps.push(parseFloat(t.toFixed(2)));
    }
    // Always include a few extra moments near start/end
    if (timestamps[0] > 1) timestamps.unshift(0.5);

    const rawDetections = []; // all per-frame hits
    const bestFrameByLabel = {}; // label → { conf, cropImage }

    this.canvas.width  = videoEl.videoWidth  || 640;
    this.canvas.height = videoEl.videoHeight || 360;

    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      const pct = 20 + Math.round((i / timestamps.length) * 75);
      onProgress?.(`Analysing frame at ${t.toFixed(1)}s…`, pct, rawDetections.length);

      // Seek to timestamp
      await seekVideo(videoEl, t);

      // Draw frame to canvas
      this.ctx.drawImage(videoEl, 0, 0, this.canvas.width, this.canvas.height);

      // Run detection
      let predictions = [];
      try {
        predictions = await this.model.detect(this.canvas, 20, minConf);
      } catch (e) {
        console.warn('[BrowserDetector] detection failed at', t, e);
        continue;
      }

      for (const pred of predictions) {
        const label = pred.class.toLowerCase();
        const conf  = parseFloat(pred.score.toFixed(4));
        const [bx, by, bw, bh] = pred.bbox.map(Math.round);
        const category = getCategory(label);

        // Normalised % coords
        const bbox_pct = [
          parseFloat((bx / this.canvas.width  * 100).toFixed(2)),
          parseFloat((by / this.canvas.height * 100).toFixed(2)),
          parseFloat((bw / this.canvas.width  * 100).toFixed(2)),
          parseFloat((bh / this.canvas.height * 100).toFixed(2)),
        ];

        rawDetections.push({ time: t, label, conf, bbox: [bx, by, bw, bh], bbox_pct, category });

        // Keep best crop per label
        if (!bestFrameByLabel[label] || conf > bestFrameByLabel[label].conf) {
          const cropImage = cropToBase64(this.canvas, bx, by, bw, bh);
          bestFrameByLabel[label] = { conf, cropImage };
        }
      }
    }

    onProgress?.('Building detection timeline…', 96);

    const detections = mergeDetections(rawDetections, bestFrameByLabel, duration);

    onProgress?.('Complete', 100);

    return {
      videoDuration: parseFloat(duration.toFixed(2)),
      videoFps:      parseFloat((videoEl.playbackRate || 30).toFixed(2)),
      videoSize:     [this.canvas.width, this.canvas.height],
      processedAt:   new Date().toISOString(),
      model:         'coco-ssd-lite (browser)',
      detections,
      categoryMeta:  CATEGORY_META,
    };
  }
}

// ── Helper: seek video and wait for it to be ready ──────────────────────────
function seekVideo(videoEl, time) {
  return new Promise((resolve) => {
    const onSeeked = () => { videoEl.removeEventListener('seeked', onSeeked); resolve(); };
    videoEl.addEventListener('seeked', onSeeked);
    videoEl.currentTime = time;
    // Safety timeout in case seeked never fires
    setTimeout(resolve, 1500);
  });
}

// ── Merge raw frame-level hits into timeline detections ─────────────────────
function mergeDetections(raw, bestFrames, videoDuration) {
  if (!raw.length) return [];

  const MERGE_WINDOW = 3.0; // seconds — hits within this window → one detection

  const byLabel = {};
  for (const d of raw) {
    (byLabel[d.label] = byLabel[d.label] || []).push(d);
  }

  const merged = [];
  let detId = 1;

  for (const [label, hits] of Object.entries(byLabel)) {
    hits.sort((a, b) => a.time - b.time);

    const groups = [];
    let current = [hits[0]];
    for (const h of hits.slice(1)) {
      if (h.time - current[current.length - 1].time <= MERGE_WINDOW) {
        current.push(h);
      } else {
        groups.push(current);
        current = [h];
      }
    }
    groups.push(current);

    const category = hits[0].category;
    const meta     = getCategoryMeta(category);
    const bf       = bestFrames[label];

    for (const group of groups) {
      const best = group.reduce((a, b) => a.conf > b.conf ? a : b);
      const startTime = group[0].time;
      const endTime   = Math.min(group[group.length - 1].time + MERGE_WINDOW, videoDuration - 0.1);

      merged.push({
        id:            `det_${String(detId).padStart(4, '0')}`,
        time:          parseFloat(startTime.toFixed(3)),
        endTime:       parseFloat(endTime.toFixed(3)),
        label,
        confidence:    best.conf,
        bbox:          best.bbox,
        bbox_pct:      best.bbox_pct,
        category,
        categoryIcon:  meta.icon,
        categoryColor: meta.color,
        categoryLabel: meta.label,
        occurrences:   group.length,
        cropImage:     bf?.cropImage || null,
      });
      detId++;
    }
  }

  return merged.sort((a, b) => a.time - b.time);
}
