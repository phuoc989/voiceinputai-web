import { Redis } from '@upstash/redis';
import crypto from 'crypto';

const redis = Redis.fromEnv();

function generateLicenseKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i++) raw += chars[bytes[i] % chars.length];
  return `VIAI-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function verifyPayOSSignature(data, signature, checksumKey) {
  if (!data || !signature || !checksumKey) return false;
  const sortedKeys = Object.keys(data).sort();
  const query = sortedKeys
    .map((k) => `${k}=${data[k] === null || data[k] === undefined ? '' : data[k]}`)
    .join('&');
  const expected = crypto.createHmac('sha256', checksumKey).update(query).digest('hex');
  return expected === signature;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'VoiceInputAI payOS Webhook' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};

    // Bấm "Lưu" trên payOS sẽ gửi dữ liệu test -> trả 200 OK ngay
    if (!body.data || body.data.orderCode === 123 || body.code !== '00') {
      return res.status(200).json({ success: true, message: 'Webhook verified' });
    }

    const checksumKey = process.env.PAYOS_CHECKSUM_KEY;
    if (checksumKey && body.signature) {
      const valid = verifyPayOSSignature(body.data, body.signature, checksumKey);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid payOS signature' });
      }
    }

    const description = String(body.data.description || '').toUpperCase();
    const amount = Number(body.data.amount || 0);
    const match = description.match(/VIAI\d{6}/);
    if (!match) {
      return res.status(200).json({ ignored: true, reason: 'Not a VoiceInputAI order' });
    }

    const orderId = match[0];
    const existingOrder = await redis.get(`order:${orderId}`);
    if (existingOrder && existingOrder.key) {
      return res.status(200).json({ status: 'already_processed', key: existingOrder.key });
    }

    const newKey = generateLicenseKey();
    const now = new Date().toISOString();

    await redis.set(`license:${newKey}`, {
      key: newKey,
      orderId,
      amount,
      devices: [],
      createdAt: now
    });

    await redis.set(`order:${orderId}`, {
      status: 'paid',
      key: newKey,
      amount,
      paidAt: now
    }, { ex: 86400 * 30 });

    return res.status(200).json({ success: true, orderId, key: newKey });
  } catch (err) {
    console.error('payOS webhook error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
}
