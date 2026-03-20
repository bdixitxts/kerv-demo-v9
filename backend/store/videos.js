/**
 * videos store — in-memory with file-system persistence fallback.
 * On Render/ephemeral deployments the file will be lost on restart,
 * but in-memory keeps it alive for the current session.
 */
const fs   = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const VIDEOS_FILE = path.join(__dirname, '../data/videos.json');
let _cache = null; // in-memory cache

function ensureDir() {
  fs.mkdirSync(path.dirname(VIDEOS_FILE), { recursive: true });
}

function readVideos() {
  if (_cache) return _cache;
  try {
    ensureDir();
    if (fs.existsSync(VIDEOS_FILE)) {
      _cache = JSON.parse(fs.readFileSync(VIDEOS_FILE, 'utf8'));
    } else {
      _cache = [];
      fs.writeFileSync(VIDEOS_FILE, '[]');
    }
  } catch {
    _cache = [];
  }
  return _cache;
}

function writeVideos(videos) {
  _cache = videos;
  try {
    ensureDir();
    fs.writeFileSync(VIDEOS_FILE, JSON.stringify(videos, null, 2));
  } catch (e) {
    // On read-only or ephemeral FS — keep in memory only
    console.warn('[store/videos] Could not persist to disk:', e.message);
  }
}

function getAllVideos()          { return readVideos(); }
function getVideosByUser(userId) { return readVideos().filter(v => v.uploadedBy === userId); }
function getVideoById(id)        { return readVideos().find(v => v.id === id); }

function createVideo({ filename, originalName, uploadedBy, size }) {
  const videos = readVideos();
  const video = {
    id: uuidv4(), filename, originalName, uploadedBy, size,
    status: 'uploaded', progress: 0, detectionCount: 0,
    uploadedAt: new Date().toISOString(),
    processedAt: null, metadataFile: null, duration: null, error: null,
  };
  videos.push(video);
  writeVideos(videos);
  return video;
}

function updateVideo(id, updates) {
  const videos = readVideos();
  const idx = videos.findIndex(v => v.id === id);
  if (idx === -1) return null;
  videos[idx] = { ...videos[idx], ...updates };
  writeVideos(videos);
  return videos[idx];
}

function deleteVideo(id) {
  writeVideos(readVideos().filter(v => v.id !== id));
}

module.exports = { getAllVideos, getVideosByUser, getVideoById, createVideo, updateVideo, deleteVideo };
