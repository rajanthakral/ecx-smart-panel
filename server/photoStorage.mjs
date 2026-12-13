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

export function extractCloudinaryPublicId(url) {
  if (!url || typeof url !== 'string') return null;
  const marker = '/image/upload/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  let rest = url.slice(idx + marker.length);
  // Strip optional version prefix e.g. v1797183998/
  rest = rest.replace(/^v\d+\//, '');
  // Strip file extension
  const dot = rest.lastIndexOf('.');
  if (dot > 0) rest = rest.slice(0, dot);
  return rest || null;
}

/**
 * Uploads a base64 data URL image to Cloudinary (if configured) or saves to local uploadsDir.
 * Returns a permanent URL (https://res.cloudinary.com/... or /uploads/...).
 */
export async function persistImageDataUrl(dataUrl, prefix = 'ecx_img', uploadsDir) {
  if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
  if (!dataUrl.startsWith('data:image/')) return dataUrl;

  const cfg = parseCloudinaryConfig();
  if (cfg) {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeId = `${safePrefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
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
        const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '_');
        const filename = `${safePrefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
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
 * Deletes an image from Cloudinary (by public_id or URL) or from local uploadsDir.
 */
export async function deleteCloudImage({ url, publicId }, uploadsDir) {
  const cfg = parseCloudinaryConfig();
  const targetPublicId = publicId || extractCloudinaryPublicId(url);

  if (cfg && targetPublicId) {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const paramsToSign = `invalidate=true&public_id=${targetPublicId}&timestamp=${timestamp}${cfg.apiSecret}`;
      const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

      const form = new FormData();
      form.append('public_id', targetPublicId);
      form.append('invalidate', 'true');
      form.append('api_key', cfg.apiKey);
      form.append('timestamp', String(timestamp));
      form.append('signature', signature);

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/destroy`,
        { method: 'POST', body: form }
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && (json.result === 'ok' || json.result === 'not found')) {
        return { ok: true, provider: 'cloudinary', result: json.result };
      }
      return { ok: false, error: json.error?.message || `Destroy HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  if (url && typeof url === 'string' && url.startsWith('/uploads/') && uploadsDir) {
    try {
      const safeName = path.basename(url.slice('/uploads/'.length));
      const filePath = path.join(uploadsDir, safeName);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      return { ok: true, provider: 'local' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { ok: true, provider: 'none' };
}

/**
 * Lists images stored in Cloudinary folder (ecx_smartpanel_photos) + local /uploads/.
 */
export async function listCloudImages(uploadsDir, referencedUrls = new Set()) {
  const items = [];
  const cfg = parseCloudinaryConfig();

  if (cfg) {
    try {
      const auth = Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString('base64');
      const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/resources/image?type=upload&prefix=${encodeURIComponent(cfg.folder + '/')}&max_results=100`;
      const res = await fetch(url, {
        headers: { Authorization: `Basic ${auth}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.resources)) {
        for (const r of json.resources) {
          const secureUrl = r.secure_url || r.url;
          items.push({
            id: r.public_id,
            publicId: r.public_id,
            url: secureUrl,
            bytes: Number(r.bytes) || 0,
            createdAt: r.created_at || '',
            provider: 'cloudinary',
            inUse: referencedUrls.has(secureUrl),
          });
        }
      }
    } catch (err) {
      console.error('[ECX PhotoStorage] Cloudinary list error:', err instanceof Error ? err.message : err);
    }
  }

  if (uploadsDir && fs.existsSync(uploadsDir)) {
    try {
      const files = fs.readdirSync(uploadsDir);
      for (const f of files) {
        const fp = path.join(uploadsDir, f);
        const st = fs.statSync(fp);
        if (!st.isFile()) continue;
        const localUrl = `/uploads/${f}`;
        items.push({
          id: f,
          publicId: null,
          url: localUrl,
          bytes: st.size,
          createdAt: st.mtime.toISOString(),
          provider: 'local',
          inUse: referencedUrls.has(localUrl),
        });
      }
    } catch {
      // Ignore local read error
    }
  }

  const totalBytes = items.reduce((sum, it) => sum + (it.bytes || 0), 0);
  return { items, totalBytes, storage: getPhotoStorageStatus() };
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
