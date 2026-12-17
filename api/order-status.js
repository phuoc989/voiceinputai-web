import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();

export default async function handler(req, res) {
  const orderId = String(req.query?.orderId || '').trim().toUpperCase();
  if (!/^VIAI\d{6}$/.test(orderId)) {
    return res.status(400).json({ error: 'Invalid orderId' });
  }

  const order = await redis.get(`order:${orderId}`);
  if (!order) {
    return res.status(200).json({ status: 'pending' });
  }
  return res.status(200).json(order);
}
