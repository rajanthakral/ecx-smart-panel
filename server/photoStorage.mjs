import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const CLOUD_FOLDER = process.env.ECX_CLOUDINARY_FOLDER || 'ecx_smartpanel_photos';

export function parseCloudinaryConfig() {
  const raw = (process.env.ECX_CLOUDINARY_URL || process.env.CLOUDINARY_URL || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');

  if (raw && raw.includes('cloudinary://')) {
    const clean = raw.slice(raw.indexOf('cloudinary://'));
    try {
      const u = new URL(clean);
      if (
        u.username &&
        u.password &&
        u.hostname &&
        !u.username.includes('<') &&
        !u.password.includes('<')
      ) {
        return {
          cloudName: u.hostname,
          apiKey: decodeURIComponent(u.username),
          apiSecret: decodeURIComponent(u.password),
          folder: CLOUD_FOLDER,
        };
      }
    } catch {
      // Fallback to split vars below
    }
  }

  const cloudName = (process.env.ECX_CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.ECX_CLOUDINARY_API_KEY || process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.ECX_CLOUDINARY_API_SECRET || process.env.CLOUDINARY_API_SECRET || '').trim();

  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret, folder: CLOUD_FOLDER };
  }
  return null;
}

export function getPhotoStorageStatus() {
  const cfg = parseCloudinaryConfig();
  return {
    provider: cfg ? 'cloudinary' : 'local',
    configured: Boolean(cfg),
    cloudName: cfg ? cfg.cloudName : null,
    folder: CLOUD_FOLDER,
  };
}

/**
 * Uploads a base64 data URL image to Cloudinary (if configured) or saves to local uploadsDir.
 * Returns a permanent URL (https://res.cloudinary.com/... or /uploads/...).
 */
export async function persistImageDataUrl(dataUrl, prefix = 'ecx_img', uploadsDir) {
  if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
  // Already an external URL or local /uploads path
  if (!dataUrl.startsWith('data:image/')) return dataUrl;

  const cfg = parseCloudinaryConfig();
  if (cfg) {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const safeId = `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const paramsToSign = `folder=${cfg.folder}&public_id=${safeId}&timestamp=${timestamp}${cfg.apiSecret}`;
      const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

      const form = new FormData();
      form.append('file', dataUrl);
      form.append('api_key', cfg.apiKey);
      form.append('timestamp', String(timestamp));
      form.append('folder', cfg.folder);
      form.append('public_id', safeId);
      form.append('signature', signature);

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`,
        { method: 'POST', body: form }
      );
      const json = await res.json();
      if (res.ok && json.secure_url) {
        return json.secure_url;
      }
      console.error('[ECX PhotoStorage] Cloudinary upload failed:', json.error?.message || res.status);
    } catch (err) {
      console.error('[ECX PhotoStorage] Cloudinary error:', err instanceof Error ? err.message : err);
    }
  }

  // Fallback: save cleanly to local uploadsDir and serve via /uploads/<file>
  if (uploadsDir) {
    try {
      const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (match) {
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace(/[^a-z0-9]/gi, '') || 'png';
        const buf = Buffer.from(match[2], 'base64');
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }
        const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(uploadsDir, filename), buf);
        return `/uploads/${filename}`;
      }
    } catch (err) {
      console.error('[ECX PhotoStorage] Local disk save error:', err instanceof Error ? err.message : err);
    }
  }

  return dataUrl;
}

/**
 * Processes all question and solution images inside a deck, offloading base64 images to cloud/uploads.
 */
export async function offloadDeckImages(questions, uploadsDir) {
  const out = [];
  for (let i = 0; i < questions.length; i++) {
    const q = { ...questions[i] };
    if (q.imageDataUrl && q.imageDataUrl.startsWith('data:image/')) {
      q.imageDataUrl = await persistImageDataUrl(q.imageDataUrl, `q_${q.id || i}`, uploadsDir);
    }
    if (q.solutionImageDataUrl && q.solutionImageDataUrl.startsWith('data:image/')) {
      q.solutionImageDataUrl = await persistImageDataUrl(
        q.solutionImageDataUrl,
        `sol_${q.id || i}`,
        uploadsDir
      );
    }
    out.push(q);
  }
  return out;
}
