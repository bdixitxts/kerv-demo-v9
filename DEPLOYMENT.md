# KERV Deployment Guide

## Architecture
- **Frontend**: Vercel (React/Vite)
- **Backend**: Render (Node/Express)
- **Detection**: TensorFlow.js COCO-SSD (runs in browser — no Python needed)

---

## Backend — Render Setup

### 1. Push to GitHub
```bash
git add .
git commit -m "KERV v8 deployment"
git push origin main
```

### 2. Create Render Web Service
- Go to https://render.com → New → Web Service
- Connect your GitHub repo
- Settings:
  - **Root Directory**: `backend`
  - **Build Command**: `npm install`
  - **Start Command**: `node server.js`
  - **Plan**: Free

### 3. Environment Variables (Render dashboard → Environment)
```
JWT_SECRET=your-random-secret-here-change-this
NODE_ENV=production
PORT=3001
```

### 4. Important: Free Tier Limitations
Render free tier has an **ephemeral filesystem** — uploaded files and metadata
are lost on every restart/redeploy. This is handled by:
- In-memory store (videos/users survive within a session)
- Browser-side TF.js detection (re-detects if metadata is lost)
- Upgrade to Render paid plan + add a Disk to persist uploads

---

## Frontend — Vercel Setup

### 1. Create Vercel Project
- Go to https://vercel.com → New Project
- Import your GitHub repo
- **Root Directory**: `frontend`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`

### 2. Environment Variables (Vercel dashboard → Settings → Environment Variables)
```
VITE_API_URL=https://your-render-service.onrender.com
```
Replace `your-render-service` with your actual Render service URL.

### 3. Deploy
Vercel auto-deploys on every push to main.

---

## How Detection Works (No Python Required)

When a video is uploaded:
1. Backend runs **mock detection** briefly (for SSE progress)
2. Frontend detects `isMock: true` in the SSE done event  
3. **BrowserDetectionWorker** modal opens automatically
4. TensorFlow.js COCO-SSD loads in the browser (~5MB, cached)
5. Real detection runs on video frames (10–30 seconds for a 1-min video)
6. Results POSTed to `/videos/:id/detections` and saved
7. Player opens with **real detected objects**

Detects: person, cup, bottle, cake, pizza, knife, fork, bowl, laptop,
cell phone, chair, dining table, wine glass, donut, and 70+ more COCO classes.

---

## Demo Credentials
```
Admin:  admin@kerv.demo / admin123
Viewer: viewer@kerv.demo / viewer123
```

---

## Local Development
```bash
# Install all dependencies
npm run install:all

# Start backend + frontend together
npm run dev

# Or separately:
npm run dev:backend   # http://localhost:3001
npm run dev:frontend  # http://localhost:5173
```
