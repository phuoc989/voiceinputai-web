import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
const MAX_DEVICES = 2;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { key, hwid } = req.body || {};
    if (!key || !hwid) {
      return res.status(400).json({ error: 'Missing key or hwid' });
    }

    const cleanKey = String(key).trim().toUpperCase();
    const cleanHwid = String(hwid).trim().toUpperCase();

    // Kiểm tra key có tồn tại trong Redis không
    const record = await redis.get(`license:${cleanKey}`);
    if (!record) {
      return res.status(400).json({ error: 'Invalid license key' });
    }

    const devices = Array.isArray(record.devices) ? record.devices : [];

    // Nếu máy này đã kích hoạt trước đó -> cho phép cài lại Windows thoải mái (200 OK)
    if (devices.includes(cleanHwid)) {
      return res.status(200).json({ status: 'ok', message: 'Already activated on this device' });
    }

    // Nếu chưa đạt giới hạn 2 máy -> lưu thêm HWID mới
    if (devices.length < MAX_DEVICES) {
      devices.push(cleanHwid);
      await redis.set(`license:${cleanKey}`, {
        ...record,
        devices,
        updatedAt: new Date().toISOString()
      });
      return res.status(200).json({ status: 'ok', devicesCount: devices.length });
    }

    // Đã đủ 2 máy khác -> từ chối với mã 403 (App C++ sẽ báo lỗi giới hạn 2 thiết bị)
    return res.status(403).json({ error: 'Device limit reached (max 2 devices)' });
  } catch (err) {
    console.error('Activate error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
