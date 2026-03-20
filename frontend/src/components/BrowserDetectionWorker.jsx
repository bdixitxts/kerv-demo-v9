import React, { useEffect, useRef, useState } from 'react';
import styles from './BrowserDetectionWorker.module.css';

/**
 * BrowserDetectionWorker
 *
 * Shown as an overlay/modal after upload when the backend used mock detections
 * (i.e. Python not available). Loads TF.js COCO-SSD, runs real detection on the
 * video, then POSTs the results to /videos/:id/detections.
 *
 * Props:
 *   video       — video record from backend (has .id, .status)
 *   streamUrl   — authenticated stream URL for the video
 *   authFetch   — authenticated fetch function
 *   onComplete  — called when detection is saved and ready to view
 *   onSkip      — called if user wants to skip (use mock results)
 */
export default function BrowserDetectionWorker({ video, streamUrl, authFetch, onComplete, onSkip }) {
  const videoRef  = useRef(null);
  const [phase, setPhase]     = useState('loading');   // loading | detecting | saving | done | error
  const [message, setMessage] = useState('Preparing video analysis…');
  const [pct, setPct]         = useState(0);
  const [detCount, setDetCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const runningRef = useRef(false);

  const onProgress = (msg, p, count) => {
    setMessage(msg);
    setPct(p);
    if (count !== undefined) setDetCount(count);
  };

  useEffect(() => {
    if (runningRef.current) return;
    runningRef.current = true;
    run();
  }, []);

  async function run() {
    try {
      setPhase('loading');

      // Load video into hidden element
      const videoEl = videoRef.current;
      await loadVideo(videoEl, streamUrl);

      const duration = videoEl.duration;
      if (!duration || isNaN(duration) || duration < 0.5) {
        throw new Error('Could not read video duration');
      }

      setPhase('detecting');

      // Dynamically import the detector (lazy-loads TF.js)
      const { BrowserDetector } = await import('../services/browserDetector.js');
      const detector = new BrowserDetector();

      const metadata = await detector.detectVideo(videoEl, duration, (msg, p) => {
        onProgress(msg, p);
        setDetCount(d => Math.max(d, metadata?.detections?.length || 0));
      }, 'balanced');

      setDetCount(metadata.detections.length);
      setPhase('saving');
      onProgress('Saving detections to server…', 98);

      // POST results to backend
      const res = await authFetch(`/videos/${video.id}/detections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metadata),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Save failed: ${res.status}`);
      }

      const saved = await res.json();
      setPhase('done');
      onProgress(`Detected ${saved.detectionCount} objects`, 100);

      // Brief pause so user sees the success state
      setTimeout(() => onComplete(saved.video), 1200);

    } catch (err) {
      console.error('[BrowserDetectionWorker]', err);
      setErrorMsg(err.message);
      setPhase('error');
    }
  }

  return (
    <div className={styles.overlay}>
      <div className={styles.card}>

        {/* Hidden video element for frame extraction */}
        <video
          ref={videoRef}
          className={styles.hiddenVideo}
          src={streamUrl}
          muted
          playsInline
          crossOrigin="anonymous"
          preload="auto"
        />

        <div className={styles.iconRow}>
          {phase === 'error' ? (
            <span className={styles.iconError}>⚠</span>
          ) : phase === 'done' ? (
            <span className={styles.iconDone}>✓</span>
          ) : (
            <div className={styles.spinner} />
          )}
        </div>

        <div className={styles.title}>
          {phase === 'loading'    && 'Loading AI Model'}
          {phase === 'detecting'  && 'Detecting Objects'}
          {phase === 'saving'     && 'Saving Results'}
          {phase === 'done'       && 'Detection Complete'}
          {phase === 'error'      && 'Detection Failed'}
        </div>

        <div className={styles.message}>{message}</div>

        {/* Progress bar */}
        {phase !== 'error' && (
          <div className={styles.progressWrap}>
            <div className={styles.progressBar}>
              <div
                className={`${styles.progressFill} ${phase === 'done' ? styles.progressDone : ''}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className={styles.progressPct}>{pct}%</span>
          </div>
        )}

        {/* Live detection count */}
        {phase === 'detecting' && detCount > 0 && (
          <div className={styles.detCount}>
            {detCount} object{detCount !== 1 ? 's' : ''} found so far…
          </div>
        )}

        {/* Info note */}
        {(phase === 'loading' || phase === 'detecting') && (
          <div className={styles.note}>
            Running real-time detection in your browser using TensorFlow.js.
            This may take 10–30 seconds depending on video length.
          </div>
        )}

        {/* Error state */}
        {phase === 'error' && (
          <div className={styles.errorBox}>
            <div className={styles.errorMsg}>{errorMsg}</div>
            <div className={styles.errorActions}>
              <button className={styles.retryBtn} onClick={() => { runningRef.current = false; setPhase('loading'); setPct(0); run(); }}>
                Retry
              </button>
              <button className={styles.skipBtn} onClick={onSkip}>
                Use mock results instead
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Utility: load video and wait for metadata
function loadVideo(videoEl, src) {
  return new Promise((resolve, reject) => {
    const onLoaded = () => { cleanup(); resolve(); };
    const onError  = () => { cleanup(); reject(new Error('Video failed to load')); };
    const cleanup  = () => {
      videoEl.removeEventListener('loadedmetadata', onLoaded);
      videoEl.removeEventListener('error', onError);
    };
    videoEl.addEventListener('loadedmetadata', onLoaded);
    videoEl.addEventListener('error', onError);
    videoEl.src = src;
    videoEl.load();
    setTimeout(() => { cleanup(); reject(new Error('Video load timeout')); }, 20000);
  });
}
