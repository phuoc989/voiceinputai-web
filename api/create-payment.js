import crypto from 'crypto';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const clientId = process.env.PAYOS_CLIENT_ID;
    const apiKey = process.env.PAYOS_API_KEY;
    const checksumKey = process.env.PAYOS_CHECKSUM_KEY;

    if (!clientId || !apiKey || !checksumKey) {
      return res.status(500).json({ error: 'Missing payOS environment variables' });
    }

    const orderCode = Number(String(Date.now()).slice(-9));
    const amount = Number(process.env.MIN_PRICE_VND || 59000);
    const description = `VIAI${String(orderCode).slice(-6)}`;
    const domain = `https://${req.headers.host}`;
    const returnUrl = `${domain}/?orderId=${description}`;
    const cancelUrl = `${domain}/`;

    const rawSign = `amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`;
    const signature = crypto.createHmac('sha256', checksumKey).update(rawSign).digest('hex');

    const payosEndpoint = 'https://' + 'api-merchant.payos.vn/v2/payment-requests';
    const response = await fetch(payosEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': clientId,
        'x-api-key': apiKey
      },
      body: JSON.stringify({
        orderCode,
        amount,
        description,
        cancelUrl,
        returnUrl,
        signature
      })
    });

    const result = await response.json();
    if (result.code !== '00' || !result.data) {
      return res.status(400).json({ error: result.desc || 'payOS error', detail: result });
    }

    return res.status(200).json({
      orderId: description,
      qrCode: result.data.qrCode,
      checkoutUrl: result.data.checkoutUrl,
      amount
    });
  } catch (err) {
    console.error('Create payment error:', err);
    return res.status(500).json({ error: 'Failed to create payOS payment' });
  }
}
