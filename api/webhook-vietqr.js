import { Redis } from '@upstash/redis';
import crypto from 'crypto';

const redis = Redis.fromEnv();

function generateLicenseKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Bỏ O, 0, I, 1 tránh nhầm lẫn
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i++) {
    raw += chars[bytes[i] % chars.length];
  }
  return `VIAI-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};

    // 1. Xác thực Webhook Secret (nếu dùng header Authorization / x-api-key từ SePay/Casso)
    // Hoặc kiểm tra checksum_key nếu dùng payOS
    const webhookSecret = process.env.WEBHOOK_SECRET;
    if (webhookSecret) {
      const authHeader = req.headers['authorization'] || req.headers['x-api-key'] || '';
      if (!authHeader.includes(webhookSecret) && body.secret !== webhookSecret) {
        return res.status(401).json({ error: 'Unauthorized webhook' });
      }
    }

    // 2. Trích xuất nội dung chuyển khoản & số tiền (tương thích cả payOS và SePay)
    const description = String(
      body?.data?.description || body?.content || body?.description || ''
    ).toUpperCase();
    const amount = Number(
      body?.data?.amount || body?.transferAmount || body?.amount || 0
    );

    // Tìm mã đơn hàng dạng VIAI + 6 chữ số (VD: VIAI839201)
    const match = description.match(/VIAI\d{6}/);
    if (!match) {
      return res.status(200).json({ ignored: true, reason: 'No matching order code' });
    }

    const orderId = match[0];

    // Kiểm tra đơn hàng này đã được cấp key chưa (chống webhook gọi trùng 2 lần)
    const existingOrder = await redis.get(`order:${orderId}`);
    if (existingOrder && existingOrder.key) {
      return res.status(200).json({ status: 'already_processed', key: existingOrder.key });
    }

    // Kiểm tra số tiền tối thiểu (VD: 59.000đ hoặc 99.000đ)
    const minPrice = Number(process.env.MIN_PRICE_VND || 59000);
    if (amount < minPrice) {
      return res.status(200).json({ ignored: true, reason: 'Amount below minimum price' });
    }

    // 3. Sinh mã kích hoạt mới & lưu vào Redis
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
    }, { ex: 86400 * 30 }); // Lưu tra cứu đơn hàng 30 ngày

    return res.status(200).json({ success: true, orderId, key: newKey });
  } catch (err) {
    console.error('Webhook error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
}
